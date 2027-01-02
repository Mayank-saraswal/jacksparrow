import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { NextRequest } from "next/server";
import { afterAll, expect, it, vi } from "vitest";
import { POST } from "@/app/api/webhooks/gmail/route";
import { db } from "@/server/db";
import {
  bindWatch,
  installGmailFixture,
  revokeWatch,
  sweepGmail,
} from "@/server/scale/gmail-push";

// Same path and assertions at both sizes. Only the explicit load run on
// its own fresh *_load database evaluates 10,000 distinct notifications.
const f = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  const load = process.env.HEDWIGS_EVENT_LOAD === "1";
  if (
    !url ||
    !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w+$/.test(url) ||
    (load && !url.endsWith("_load"))
  )
    throw Error("Use a disposable loopback database");
  process.env.DATABASE_URL = process.env.DIRECT_URL = url;
  vi.stubEnv("HEDWIGS_SIGNED_EVENTS", "1");
  const external = vi.fn(() => {
    throw Error("Unexpected external operation");
  });
  vi.stubGlobal("fetch", external);
  return { load, external };
});
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({ env: { NODE_ENV: "test" } }));
vi.mock("@/server/corsair", () => ({
  parseTenantId: (userId: string) => ({ kind: "user", userId }),
  getConnectionStatus: async () => ({ gmail: "connected" }),
  getCloudBindings: f.external,
  getTenant: f.external,
  getTenantFor: f.external,
}));
vi.mock("@clerk/nextjs/server", () => ({
  createClerkClient: f.external,
  auth: f.external,
  clerkClient: f.external,
}));
vi.mock("@/inngest/client", () => ({
  inngest: {
    send: f.external,
    createFunction: (_: unknown, fn: unknown) => fn,
  },
}));
vi.mock("@/server/channels/dispatch", () => ({ sendChannelText: f.external }));
vi.mock("@/server/observability/sentry", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await db.$disconnect();
});

const accounts = f.load ? 100 : 3;
const perAccount = f.load ? 100 : 4;
const count = accounts * perAccount;
const concurrency = 6;
const cohort = Array.from({ length: accounts }, (_, i) => ({
  user: randomUUID(),
  account: randomUUID(),
  task: randomUUID(),
  room: randomUUID(),
  email: "fixture-" + randomUUID() + "@example.invalid",
  // Deliberately beyond every supplied hint. Only the read may advance it.
  cursor: String(1000 + count + i),
}));
const byAccount = new Map<string, (typeof cohort)[number]>(
  cohort.map((a) => [a.account, a]),
);
const tasks = cohort.map((a) => a.task);

async function enroll() {
  const integrationId = randomUUID();
  await db.corsairIntegration.create({
    data: { id: integrationId, name: "gmail" },
  });
  await db.user.createMany({ data: cohort.map((a) => ({ id: a.user })) });
  await db.corsairAccount.createMany({
    data: cohort.map((a) => ({
      id: a.account,
      tenantId: a.user,
      integrationId,
    })),
  });
  await db.chatConversation.createMany({
    data: cohort.map((a) => ({
      id: a.room,
      userId: a.user,
      title: "Synthetic reply watch",
    })),
  });
  expect(
    await db.$executeRaw`
    INSERT INTO assistant_tasks(id,user_id,conversation_id,goal,kind,state,scope,"createdAt","updatedAt","expiresAt")
    SELECT x.task,a.tenant_id,x.room,'Synthetic reply watch','reply','waiting_for_event',
      jsonb_build_object('account',gmail_watch_key(a),'threadId','t1','sender','fixture@example.invalid'),
      clock_timestamp()-interval '1 minute',clock_timestamp(),clock_timestamp()+interval '6 days'
    FROM unnest(${tasks}::text[],${cohort.map((a) => a.room)}::text[],${cohort.map((a) => a.account)}::text[]) x(task,room,account)
    JOIN corsair_accounts a ON a.id=x.account
    JOIN chat_conversations c ON c.id=x.room AND c.user_id=a.tenant_id AND c.workspace IS NULL
  `,
  ).toBe(accounts);
  const grants = await db.$queryRaw<
    {
      taskId: string;
      version: number;
      userId: string;
      accountId: string;
      binding: string;
    }[]
  >`SELECT task_id AS "taskId",task_version AS version,owner_id AS "userId",
      account_id AS "accountId",binding FROM gmail_permissions WHERE task_id=ANY(${tasks}::text[])`;
  expect(grants).toHaveLength(accounts);
  const subscriptions = new Map<string, string>();
  for (const grant of grants) {
    const owner = byAccount.get(grant.accountId);
    expect([owner?.user, owner?.task]).toEqual([grant.userId, grant.taskId]);
    subscriptions.set(
      grant.accountId,
      await bindWatch({ ...grant, allowResync: true }),
    );
  }
  expect(new Set(subscriptions.values()).size).toBe(accounts);
  return subscriptions;
}

const kid = "fixture-key";
const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const trust = {
  endpoint: "https://example.invalid/api/webhooks/gmail",
  audience: "https://example.invalid/mail-ingress",
  subscription:
    "projects/sample-project/subscriptions/gmail-hints-" + randomUUID(),
  topic: "projects/sample-project/topics/fixture",
  email: "ingress@sample-project.iam.gserviceaccount.com",
  subject: "100000000000000000001",
  keys: { [kid]: publicKey },
};

// Like Pub/Sub, reuse a short-lived delivery identity. Every POST must still
// verify the JWT. It does not sign or confer authority on the message body.
function headers() {
  const now = Math.floor(Date.now() / 1000);
  const payload = [
    { alg: "RS256", typ: "JWT", kid },
    {
      iss: "https://accounts.google.com",
      aud: trust.audience,
      email: trust.email,
      sub: trust.subject,
      email_verified: true,
      iat: now - 1,
      exp: now + 1800,
    },
  ]
    .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
    .join(".");
  const proof = sign("RSA-SHA256", Buffer.from(payload), privateKey).toString(
    "base64url",
  );
  return {
    authorization: "Bearer " + payload + "." + proof,
    "content-type": "application/json",
  };
}

function distribution(times: number[]) {
  const sorted = [...times].sort((a, b) => a - b);
  const p = (n: number) =>
    Number(sorted[Math.ceil((n * sorted.length) / 100) - 1]!.toFixed(2));
  return { n: sorted.length, p50: p(50), p95: p(95), p99: p(99) };
}

const namespace = randomUUID();
async function deliver(size: number, publishTime: string, duplicates = false) {
  const auth = headers();
  const latencies: number[] = [];
  const errors: number[] = [];
  let next = 0;
  const started = performance.now();
  await Promise.all(
    Array.from({ length: Math.min(size, concurrency) }, async () => {
      while (next < size && !errors.length) {
        const item = next++;
        // Alternate between replaying the original transport and retrying
        // the same logical mailbox watermark with a different delivery ID.
        const index = duplicates ? item % accounts : item;
        const alternate = duplicates && item >= accounts;
        const data = {
          emailAddress: cohort[index % accounts]!.email,
          historyId: String(101 + index),
        };
        const req = new NextRequest(trust.endpoint, {
          method: "POST",
          headers: auth,
          body: JSON.stringify({
            subscription: trust.subscription,
            message: {
              messageId: namespace + (alternate ? "B" : "A") + index,
              publishTime,
              data: Buffer.from(JSON.stringify(data)).toString("base64url"),
            },
          }),
        });
        const start = performance.now();
        const response = await POST(req);
        latencies.push(performance.now() - start);
        if (response.status !== 204) errors.push(response.status);
      }
    }),
  );
  const ms = performance.now() - started;
  if (errors.length)
    throw Error(
      JSON.stringify({
        attempted: next,
        errors,
        ackMs: distribution(latencies),
      }),
    );
  expect(latencies).toHaveLength(size);
  return {
    ackMs: distribution(latencies),
    elapsedMs: Math.round(ms),
    perSecond: Math.round((1000 * size) / ms),
  };
}

async function receipts(ids: string[]) {
  const [summary] = await db.$queryRaw<
    {
      operations: number;
      deliveries: number;
      checked: number;
      hints: number;
      fingerprint: string;
    }[]
  >`
    SELECT count(DISTINCT o.id)::int operations,count(d.id)::int deliveries,
      count(DISTINCT o.id) FILTER(WHERE o.state='mail_checked')::int checked,
      count(DISTINCT o.id) FILTER(WHERE o.state='mail_hint')::int hints,
      encode(sha256(convert_to(string_agg(jsonb_build_array(o.id,o.revision,o.account_id,
        o.mail_id,o.mail_watermark,o.state,o.applied_at,d.id)::text,',' ORDER BY o.id,d.id),'UTF8')),'hex') AS fingerprint
    FROM assistant_sync_outbox o LEFT JOIN connector_deliveries d ON d.operation=o.id
    WHERE o.mail_id=ANY(${ids}::text[])`;
  return summary!;
}

it("coalesces authenticated Gmail hints per owner and retains checked receipts across 25h replay", async () => {
  if (f.load)
    expect(
      await db.$queryRaw`SELECT id FROM gmail_subscriptions LIMIT 1`,
    ).toEqual([]);
  const calls = {
    profile: [] as string[],
    watch: [] as string[],
    history: [] as string[],
  };
  const install = () =>
    installGmailFixture({
      trust,
      read: async ({ accountId, path, params, signal }) => {
        const a = byAccount.get(accountId);
        if (!a || signal.aborted) return f.external();
        if (
          path === "profile" &&
          params.get("fields") === "emailAddress,historyId"
        ) {
          calls.profile.push(accountId);
          return Response.json({ emailAddress: a.email, historyId: "100" });
        }
        if (
          path === "watch-receipt" &&
          params.get("topicName") === trust.topic
        ) {
          calls.watch.push(accountId);
          return Response.json({
            historyId: "100",
            expiration: String(Date.now() + 5 * 86400000),
          });
        }
        if (
          path === "history" &&
          params.get("startHistoryId") === "100" &&
          params.get("maxResults") === "50" &&
          params.getAll("historyTypes").sort().join(",") ===
            "labelAdded,messageAdded" &&
          !params.has("pageToken")
        ) {
          calls.history.push(accountId);
          return Response.json({ historyId: a.cursor });
        }
        return f.external();
      },
    });
  let release = install();
  try {
    const subscriptions = await enroll();
    const ids = [...subscriptions.values()];
    const owners = [...byAccount.keys()].sort();
    expect([...calls.profile].sort()).toEqual(owners);
    expect([...calls.watch].sort()).toEqual(owners);
    await delay(10); // wall-clock publishTime after the final database grant
    const published = new Date().toISOString();
    const cpu = process.cpuUsage();
    const intake = await deliver(count, published);
    const duplicates = await deliver(2 * accounts, published, true);
    expect(calls.history).toHaveLength(0);
    expect(await receipts(ids)).toMatchObject({
      operations: count,
      deliveries: count + accounts,
      hints: count,
      checked: 0,
    });
    const [before] = await db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int n FROM gmail_authority WHERE id=ANY(${ids}::text[])
        AND history_id='100' AND received=${perAccount + 1}::int`;
    expect(before?.n).toBe(accounts);

    // Restart just the offline adapter; the real persisted cursor and
    // outbox must drive recovery without another provider hint.
    release();
    release = install();
    const sweepMs: number[] = [];
    const started = performance.now();
    const seen = new Set<string>();
    while (seen.size < accounts) {
      const start = performance.now();
      const n = await sweepGmail();
      sweepMs.push(performance.now() - start);
      expect(n).toBeGreaterThan(0);
      expect(n).toBeLessThanOrEqual(4);
      expect(calls.history).toHaveLength(seen.size + n);
      for (const account of calls.history.slice(seen.size)) {
        expect(seen.has(account)).toBe(false);
        seen.add(account);
      }
    }
    const drainMs = performance.now() - started;
    const used = process.cpuUsage(cpu);
    expect([...seen].sort()).toEqual(owners);
    expect(await sweepGmail()).toBe(0);
    const rows = await db.$queryRaw<
      {
        id: string;
        account: string;
        sub: string;
        owner: string;
        task: string;
        cursor: string;
        watermark: string;
        age: number;
      }[]
    >`SELECT o.id,o.account_id AS account,o.mail_id AS sub,g.owner_id AS owner,g.task_id AS task,
      g.history_id AS cursor,o.mail_watermark AS watermark,
      (1000*extract(epoch FROM o.applied_at-o.created_at))::float8 AS age
      FROM assistant_sync_outbox o JOIN gmail_authority g ON g.id=o.mail_id
      WHERE o.mail_id=ANY(${ids}::text[]) AND o.state='mail_checked'
      ORDER BY o.mail_watermark::numeric`;
    expect(rows).toHaveLength(count);
    const wrong = rows.filter((r, i) => {
      const a = cohort[i % accounts]!;
      const sub = subscriptions.get(a.account);
      const watermark = String(101 + i);
      const expected = createHash("sha256")
        .update(JSON.stringify(["gmail.hint/v1", sub, watermark]))
        .digest("hex");
      return (
        r.id !== expected ||
        r.account !== a.account ||
        r.sub !== sub ||
        r.owner !== a.user ||
        r.task !== a.task ||
        r.cursor !== a.cursor ||
        r.watermark !== watermark ||
        !(r.age >= 0)
      );
    });
    expect(wrong).toHaveLength(0);

    const snapshot = await receipts(ids);
    expect(snapshot).toMatchObject({
      operations: count,
      deliveries: count + accounts,
      hints: 0,
      checked: count,
    });
    expect(
      await db.$executeRaw`UPDATE assistant_sync_outbox SET created_at=clock_timestamp()-interval '25 hours'
      WHERE mail_id=ANY(${ids}::text[])`,
    ).toBe(count);
    const replay = await deliver(2 * accounts, published, true);
    expect(await sweepGmail()).toBe(0);
    expect(await receipts(ids)).toEqual(snapshot);
    expect(calls.history).toHaveLength(accounts);
    const notifications = await db.assistantEvent.count({
      where: { taskId: { in: tasks } },
    });
    expect(notifications).toBe(0);
    expect(
      await db.chatMessage.count({
        where: { conversationId: { in: cohort.map((a) => a.room) } },
      }),
    ).toBe(0);
    expect(
      await db.assistantTask.count({
        where: {
          userId: { in: cohort.map((a) => a.user) },
          state: "waiting_for_event",
          kind: "reply",
          paused: false,
        },
      }),
    ).toBe(accounts);
    // Check the real capacity ledger independently of the adapter call log.
    // All per-owner slots must be settled, scoped, successful Gmail reads.
    const census = await db.$queryRaw<{ total: number; good: number }[]>`
      SELECT count(*)::int AS total,
        count(*) FILTER (WHERE provider='gmail' AND operation='read' AND sent
          AND tenant='user:'||owner_id AND account_key=encode(sha256(convert_to('gmail:'||owner_id,'UTF8')),'hex')
          AND ended_at IS NOT NULL AND outcome='ok')::int AS good
      FROM assistant_slots WHERE owner_id=ANY(${cohort.map((a) => a.user)}::text[]) GROUP BY owner_id`;
    expect(census).toHaveLength(accounts);
    expect(calls.profile).toHaveLength(accounts);
    expect(calls.watch).toHaveLength(accounts);
    expect(census.every((r) => r.total === 3 && r.good === r.total)).toBe(true);
    expect(f.external).not.toHaveBeenCalled();
    if (f.load)
      console.log(
        "GMAIL_LOAD",
        JSON.stringify({
          count,
          accounts,
          perAccount,
          concurrency,
          intake,
          duplicates,
          replay,
          queueMs: distribution(rows.map((r) => r.age)),
          sweepMs: distribution(sweepMs),
          drainMs: Math.round(drainMs),
          appliedPerSecond: Math.round((count * 1000) / drainMs),
          intakeAndDrainNodeCpuMs: Math.round((used.user + used.system) / 1000),
          reads: {
            profile: calls.profile.length,
            watchReceipt: calls.watch.length,
            history: calls.history.length,
          },
          checked: snapshot.checked,
          deliveries: snapshot.deliveries,
          wrong: wrong.length,
          notifications,
          external: f.external.mock.calls.length,
        }),
      );
    // CI can share a disposable DB across files. Retire only this test's
    // bindings so no future sweep can run one of these synthetic watches.
    if (!f.load)
      for (const a of cohort)
        expect(await revokeWatch(a.user, subscriptions.get(a.account)!)).toBe(
          1,
        );
  } finally {
    release();
  }
});
