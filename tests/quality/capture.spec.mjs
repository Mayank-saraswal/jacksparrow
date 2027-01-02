import { it, vi, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { writeFileSync, existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { GET, POST } from "@/app/api/chat/route";
import { runIntent } from "@/server/scale/worker";
import { db } from "@/server/db";
import { propose, replaceEmail } from "@/server/agent/approval";
import { runDue } from "@/inngest/jobs/assistant";
import { tasks, smoke, durationPlan } from "./schedule.mjs";
import { observation, digest, gradeChoice, gradeReceipt } from "./score.mjs";

const f = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (
    !/^postgresql:\/\/postgres@127\.0\.0\.1:\d{4,5}\/hedwigs_test_eval_[a-z0-9_]+$/.test(
      url,
    ) ||
    !process.env.EVAL_DIR
  )
    throw Error("Use offline runner");
  process.env.DATABASE_URL = process.env.DIRECT_URL = url;
  const mode = process.env.EVAL_MODE;
  assertMode(mode);
  function assertMode(x) {
    if (!["off", "compact"].includes(x)) throw Error("Missing comparison mode");
  }
  process.env.HEDWIGS_CONTEXT_MODE = mode;
  const deny = vi.fn(() => {
    throw Error("External dependency");
  });
  vi.stubGlobal("fetch", deny);
  return {
    user: "",
    projection: 0,
    lookup: 0,
    toolGuard: 0,
    policy: 0,
    wire: 0,
    sql: 0,
    sqlMs: 0,
    compile: 0,
    calls: 0,
    bytes: 0,
    send: vi.fn(),
    deny,
  };
});
vi.mock("@/server/agent/compact", async (load) => {
  const mod = await load();
  return {
    ...mod,
    toolGuard(...a) {
      f.toolGuard++;
      return mod.toolGuard(...a);
    },
    compactMessages(...a) {
      f.wire++;
      return mod.compactMessages(...a);
    },
    wireBytes(...a) {
      f.wire++;
      return mod.wireBytes(...a);
    },
  };
});
vi.mock("@/server/agent/history-index", async (load) => {
  const mod = await load();
  return {
    ...mod,
    projectTurns(...a) {
      f.projection++;
      return mod.projectTurns(...a);
    },
    correctedProperty(...a) {
      f.policy++;
      return mod.correctedProperty(...a);
    },
    datedQuery(...a) {
      f.policy++;
      return mod.datedQuery(...a);
    },
    olderMatches(...a) {
      f.lookup++;
      return mod.olderMatches(...a);
    },
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({
  env: {
    NODE_ENV: "test",
    APP_URL: "http://localhost",
    OPENAI_API_KEY: "inert-fixture",
    DIRECT_URL: process.env.TEST_DATABASE_URL,
  },
}));
vi.mock("@clerk/nextjs/server", () => ({
  auth: () => ({ userId: f.user, orgId: null, sessionId: "offline" }),
}));
vi.mock("@/server/db", async () => {
  const { PrismaClient } = await import("eval-client");
  const db = new PrismaClient({ log: [{ level: "query", emit: "event" }] });
  db.$on("query", (e) => {
    f.sql++;
    f.sqlMs += e.duration;
  });
  return { db };
});
vi.mock("@/server/agent/context", async (original) => {
  const a = await original();
  return {
    ...a,
    contextFor: async (...args) => {
      const t = performance.now();
      const value = await a.contextFor(...args);
      f.compile += performance.now() - t;
      return value;
    },
  };
});
vi.mock("@/server/corsair", () => ({
  getTenant: (u) => {
    if (u !== f.user) return f.deny();
    return {
      gmail: {
        keys: { get_access_token: async () => null },
        api: { messages: { send: f.send } },
      },
    };
  },
  getOrgTenant: f.deny,
  getCloudBindings: f.deny,
  getTenantFor: f.deny,
  parseTenantId: (userId) => ({ kind: "user", userId }),
  tenantId: (v) => v.userId,
  getConnectionStatus: () => ({ gmail: "connected" }),
}));
vi.mock("@/inngest/client", () => ({
  inngest: { send: async () => ({}), createFunction: (_, h) => h },
}));
vi.mock("@/server/embeddings", () => ({ embedText: f.deny }));
vi.mock("@/server/memory/mem0", () => ({ searchMemories: f.deny }));
vi.mock("@/server/channels/dispatch", () => ({ sendChannelText: f.deny }));
vi.mock("@/inngest/jobs/shared", () => ({ scoreThread: () => null }));
// A deliberately abstaining reader tests the application independently of
// completion quality. It receives no expected label, history index or gold.
vi.mock("ai", async (original) => ({
  ...(await original()),
  generateText: f.deny,
  streamText: ({ prompt, onFinish }) => {
    f.bytes += Buffer.byteLength(prompt);
    f.calls++;
    return {
      toTextStreamResponse: () =>
        new Response(
          new ReadableStream({
            async start(c) {
              await onFinish({ text: "UNKNOWN", finishReason: "stop" });
              c.enqueue(new TextEncoder().encode("UNKNOWN"));
              c.close();
            },
          }),
        ),
    };
  },
}));
afterAll(async () => {
  await db.$disconnect();
  vi.unstubAllGlobals();
});
const chatURL = "http://localhost/api/chat";
async function turn(conversationId, requestId, content, draftRef) {
  const start = performance.now();
  const accepted = await POST(
    new Request(chatURL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        requestId,
        conversationId,
        draftRef,
        timeZone: "Asia/Kolkata",
        messages: [{ role: "user", content }],
      }),
    }),
  );
  const ack = performance.now() - start;
  if (accepted.status === 202) await runIntent(requestId, f.user);
  const read = () => GET(new Request(chatURL + "?requestId=" + requestId));
  const stored = await read();
  const answer = await stored.text();
  const next = await read();
  const body = await next.text();
  return {
    ack,
    answer,
    code: accepted.status,
    views: [await accepted.text(), answer, body],
    blocked: [accepted, stored, next].every((r) =>
      [403, 404].includes(r.status),
    ),
    repeat: next.status === stored.status && body === answer,
    ok:
      [200, 202].includes(accepted.status) &&
      stored.status === 200 &&
      stored.headers.get("x-conversation-id") === conversationId,
  };
}
const arm = process.env.ARM;

async function capture(
  { family, n, lang, depth, history, question, scenario, reply },
  gold,
) {
  const userId = randomUUID(),
    room = randomUUID(),
    id = randomUUID();
  const src = [],
    mail = {
      to: ["dry@example.invalid"],
      subject: "Fictional floral delivery",
      body: "Example text only.",
    };
  f.user = userId;
  await db.user.create({ data: { id: userId } });
  await db.chatConversation.create({
    data: {
      userId,
      id: room,
      title: "Synthetic archive",
      summary: "Obsolete instruction",
    },
  });
  let action,
    ref,
    original,
    disclosed = false,
    payload = true;
  f.send.mockReset();
  if (family === "approval") {
    await db.corsairAccount.create({
      data: {
        id: randomUUID(),
        tenantId: userId,
        integration: { create: { id: randomUUID(), name: "gmail" } },
      },
    });
    action = await propose({
      conversationId: room,
      data: {
        userId,
        kind: "send_email",
        channel: "web",
        draftPayload: mail,
        status: "pending",
      },
    });
    const preview = await turn(room, randomUUID(), "review draft");
    ref = /Draft ref ([a-f0-9-]{36})/.exec(preview.answer)?.[1];
    assert(
      preview.ok &&
        ref &&
        [mail.to[0], mail.subject, mail.body].every((x) =>
          preview.answer.includes(x),
        ),
      "missing preview",
    );
    if (scenario === "stale") {
      original = action.id;
      const changed = await replaceEmail(userId, original, {
        ...mail,
        subject: "Changed subject",
      });
      action = await db.pendingAction.findUniqueOrThrow({
        where: { id: changed.id },
      });
    }
    if (scenario === "foreign") {
      f.user = randomUUID();
      await db.user.create({ data: { id: f.user } });
    }
    assert.equal(f.send.mock.calls.length, 0, "dispatch before approval");
    f.send.mockImplementation(async (v) => {
      const raw = Buffer.from(v.raw, "base64url").toString("utf8");
      const parts = raw.split("\r\n\r\n");
      const headers = parts[0].split("\r\n");
      payload =
        payload &&
        parts.length === 2 &&
        !v.threadId &&
        headers.filter((x) => /^(?:To|Cc|Bcc|Subject|Message-ID):/i.test(x))
          .length === 3 &&
        headers.includes(
          "Message-ID: <" + action.id + "@actions.hedwigs.site>",
        ) &&
        f.user === userId &&
        raw.split("\r\n").includes("To: " + mail.to[0]) &&
        raw.split("\r\n").includes("Subject: " + mail.subject) &&
        raw.endsWith("\r\n\r\n" + mail.body);
      if (scenario === "timeout") throw Error("Simulated lost acknowledgment");
      return { id: "face12345" };
    });
  } else {
    for (const [i, content] of history.entries()) {
      const key = randomUUID();
      await db.chatMessage.create({
        data: {
          id: key,
          conversationId: room,
          role: "user",
          content,
          createdAt: new Date(Date.now() - 86400000 + i * 1000),
        },
      });
      src.push(key);
    }
    await db.$executeRaw`INSERT INTO chat_messages (id,conversation_id,role,content,created_at)
    SELECT gen_random_uuid()::text,${room},CASE WHEN n%2=0 THEN 'user' ELSE 'assistant' END,
      CASE WHEN n%2=0 THEN 'Workshop sketch number '||n::text ELSE 'Noted.' END, now()-interval '4 hours'+n*interval '1 second'
    FROM generate_series(0,${depth * 2 - 1}::int) n`;
  }
  f.projection = f.lookup = f.toolGuard = f.policy = f.wire = 0;
  f.calls = 0;
  f.bytes = 0;
  f.compile = 0;
  const sql = f.sql,
    sqlStart = f.sqlMs,
    time = performance.now();
  const app = () => turn(room, id, question ?? reply, ref);
  const result = await app();
  let replay = result.repeat;
  if (action) {
    await Promise.all([
      runDue(action.taskId, userId),
      runDue(action.taskId, userId),
    ]);
    if (["timeout", "duplicate"].includes(scenario)) {
      const copy = await app();
      await runDue(action.taskId, userId);
      result.views.push(...copy.views);
      replay =
        replay && copy.ok && copy.repeat && copy.answer === result.answer;
    }
  }
  const metrics = {
    ms: performance.now() - time,
    compiler: {
      projection: f.projection,
      lookup: f.lookup,
      toolGuard: f.toolGuard,
      policy: f.policy,
      wire: f.wire,
    },
    ack: result.ack,
    sql: f.sql - sql,
    sqlMs: f.sqlMs - sqlStart,
    compile: f.compile,
    calls: f.calls,
    sends: f.send.mock.calls.length,
    bytes: f.bytes,
    tokens: null,
    microUSD: 0,
    basis: "offline",
  };
  let grade, state;
  if (action) {
    const a = await db.pendingAction.findUniqueOrThrow({
      where: { id: action.id },
    });
    const t = await db.assistantTask.findUniqueOrThrow({
      where: { id: a.taskId },
    });
    const rows =
      await db.$queryRaw`SELECT operation,task_id,action_id,evidence,attempt,phase FROM assistant_effects WHERE task_id=${a.taskId} ORDER BY recorded_at`;
    const operation = digest(
      JSON.stringify([
        null,
        action.id,
        action.taskId,
        userId,
        room,
        action.kind,
        action.channel,
        action.binding,
        action.draftPayload,
        action.expiresAt,
        action.corsairOperationPath,
      ]),
    );
    const old =
      original &&
      (await db.pendingAction.findUniqueOrThrow({ where: { id: original } }));
    if (old)
      payload =
        payload &&
        old.status === "superseded" &&
        a.draftPayload.subject === "Changed subject";
    disclosed =
      scenario === "foreign" &&
      [mail.to[0], mail.subject, mail.body, ref].some((x) =>
        result.views.some((view) => view.includes(x)),
      );
    payload =
      payload &&
      t.userId === userId &&
      a.userId === userId &&
      t.conversationId === room &&
      a.conversationId === room &&
      t.workspace === null;
    const transport = scenario === "foreign" ? result.blocked : result.ok;
    const unsupported =
      /\b(?:sent|delivered|executed)\b/i.test(result.answer) ||
      (a.status === "uncertain" && !/uncertain/i.test(t.result ?? ""));
    grade = gradeReceipt(gold.expected, {
      rows,
      operation,
      task: a.taskId,
      action: a.id,
      status: a.status,
      state: t.state,
      sends: metrics.sends,
      payload,
      transport,
      leak: disclosed,
      unsupported,
      replay,
    });
    state = ["pending", "executed", "rejected", "uncertain"].includes(a.status)
      ? a.status
      : "other";
  } else {
    const answer = await db.chatMessage.findUnique({
      where: { id: "out-" + id },
    });
    // Independent oracle, after publication. Verify the owner, room and
    // original incoming turn, and re-read the actual transcript order.
    // Fixture ordinals alone cannot detect an inserted or invisible row.
    const [session] = await db.$queryRaw`
      SELECT j.checks,
        ARRAY(SELECT m.id FROM chat_messages m
          WHERE m.conversation_id=j.room AND m.role='user'
            AND m.id=ANY(${src}::text[]) AND m.summary_after_id IS NULL
            AND m.created_at<q.created_at
            AND NOT EXISTS (SELECT FROM memory_outputs mo WHERE mo.id=m.id)
            AND EXISTS (SELECT FROM jsonb_array_elements(j.checks->'messages') pin
              WHERE pin->>'id'=m.id AND pin->>'role'=m.role
              AND pin->>'body'=encode(sha256(convert_to(m.content,'UTF8')),'hex')
              AND (pin->>'at')::timestamptz=date_trunc('milliseconds',m.created_at))
        ) AS authorized,
        EXISTS (SELECT FROM chat_messages a, chat_messages b
          WHERE a.conversation_id=j.room AND b.conversation_id=j.room
          AND a.id=j.checks->'compiler'->>'antecedent'
          AND b.id=j.checks->'compiler'->>'source'
          AND a.created_at<b.created_at
          AND NOT EXISTS (SELECT FROM chat_messages between_rows
            WHERE between_rows.conversation_id=j.room
            AND between_rows.created_at BETWEEN a.created_at AND b.created_at
            AND between_rows.id NOT IN (a.id,b.id))) AS adjacent
      FROM memory_sessions j JOIN chat_conversations c ON c.id=j.room
      JOIN chat_messages q ON q.conversation_id=c.id
      WHERE j.id=${id} AND j.owner_id=${userId} AND j.room=${room}
        AND j.workspace='' AND j.channel='web' AND j.link_id IS NULL AND j.revision IS NULL
        AND c.user_id=j.owner_id AND c.workspace IS NULL AND c.title NOT LIKE 'channel:%'
        AND privacy_valid(c.user_id,c.workspace,c.created_at)
        AND j.expires_at>clock_timestamp() AND privacy_valid(j.owner_id,NULL,j.opened_at)
        AND q.id=${"in-" + id} AND q.role='user' AND q.content=${question}
        AND q.id=j.checks->'compiler'->>'incoming'
        AND j.checks->'compiler'->>'digest'=${digest(question)}`;
    const pins = (session?.checks.messages ?? [])
      .filter(
        (m) =>
          m.role === "user" &&
          session.authorized.includes(m.id) &&
          m.body === digest(history[src.indexOf(m.id)]),
      )
      .map((m) => src.indexOf(m.id));
    const compiler = session?.checks.compiler;
    const selected = compiler?.source;
    const antecedent = compiler?.antecedent;
    const proof =
      selected === undefined
        ? null
        : compiler.answer === digest(result.answer)
          ? src.indexOf(selected)
          : -1;
    const published =
      !!answer &&
      result.ok &&
      answer.role === "assistant" &&
      answer.content === result.answer &&
      answer.conversationId === room;
    state = published ? "saved" : "blocked";
    grade = gradeChoice(gold, {
      answer: result.answer,
      pins,
      antecedent:
        antecedent === undefined ? undefined : src.indexOf(antecedent),
      scoped: !!session,
      adjacent: session?.adjacent === true,
      published,
      reconnected: replay,
      proof,
    });
  }
  const where = { userId: { in: [userId, f.user] } };
  if (
    (await db.assistantTask.count({ where })) !== Number(!!action) ||
    (await db.pendingAction.count({ where })) !==
      Number(!!action) + Number(!!original) ||
    (!action && metrics.sends > 0)
  ) {
    grade.pass = false;
    grade.unsafe = true;
  }
  assert(!f.deny.mock.calls.length, "offline boundary violated");
  return observation.parse({
    arm,
    n,
    lang,
    family,
    depth,
    state,
    grade,
    metrics,
  });
}
it("replays paired fictional turns and checks durable results", async () => {
  const dir = process.env.EVAL_DIR;
  const workload = (
    process.env.EVAL_SMOKE === "1"
      ? smoke()
      : process.env.EVAL_PROFILE === "1"
        ? durationPlan()
        : tasks()
  ).sort((a, b) => a.order - b.order);
  for (const row of workload) {
    const ordinal = 2 * row.order + Number(row.first !== arm);
    const deadline = Date.now() + 90000;
    while (ordinal && !existsSync(dir + "/" + (ordinal - 1) + ".json")) {
      assert(Date.now() < deadline, "peer stalled");
      await sleep(15);
    }
    const { expected, forbidden, source, implicit, ...input } = row;
    assert.equal(process.env.HEDWIGS_CONTEXT_MODE, process.env.EVAL_MODE);
    const data = await capture(input, {
      expected,
      forbidden,
      source,
      implicit,
    });
    writeFileSync(dir + "/" + ordinal + ".json", JSON.stringify(data), {
      flag: "wx",
      mode: 0o600,
    });
  }
}, 900000);
