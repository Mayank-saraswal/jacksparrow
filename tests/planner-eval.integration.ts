// v1. Fresh loopback PG, fictional records, real keyed web route and durable workers.
// No integration suite imports, real SDK transport, human accounts or live sends.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type * as AI from "ai";
import { POST, GET } from "@/app/api/chat/route";
import { runDue } from "@/inngest/jobs/assistant";
import { assistantRouter } from "@/server/api/routers/assistant";
import { db } from "@/server/db";
import { runIntent } from "@/server/scale/worker";
import { taskTrace } from "@/server/agent/task-trace";

const fx = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (
    !url ||
    !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w+$/.test(url)
  )
    throw Error("Use an isolated PostgreSQL fixture");
  process.env.DATABASE_URL = process.env.DIRECT_URL = url;
  const deny = vi.fn(() => {
    throw Error("Unexpected transport");
  });
  vi.stubGlobal("fetch", deny);
  return {
    user: "",
    deny,
    generate: vi.fn(),
    calendar: vi.fn(),
    threads: vi.fn(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({
  env: {
    NODE_ENV: "test",
    APP_URL: "http://localhost",
    OPENAI_API_KEY: "fixture",
  },
}));
vi.mock("@clerk/nextjs/server", () => ({
  auth: () => ({ userId: fx.user, orgId: null, sessionId: "fixture" }),
}));
vi.mock("@/inngest/client", () => ({
  inngest: {
    createFunction: (_: unknown, fn: unknown) => fn,
    send: async () => {
      throw Error("Dispatch offline");
    },
  },
}));
vi.mock("@/server/billing/entitlements", () => ({
  ownerForContext: () => ({}),
  assertWithinLimit: () => undefined,
  incrementUsage: () => undefined,
}));
vi.mock("@/server/channels/dispatch", () => ({ sendChannelText: fx.deny }));
vi.mock("@/server/embeddings", () => ({ embedText: fx.deny }));
vi.mock("@/server/corsair", () => ({
  getTenant: (owner: string) => {
    if (owner !== fx.user) throw Error("Wrong actor");
    return {
      googlecalendar: {
        api: { events: { getMany: fx.calendar, create: fx.deny } },
      },
      gmail: { api: { messages: { send: fx.deny } } },
    };
  },
  getConnectionStatus: () => ({
    googlecalendar: "connected",
    gmail: "connected",
  }),
  parseTenantId: (userId: string) => ({ kind: "user", userId }),
}));
vi.mock("@/server/mail/provider", () => ({
  getMailProvider: () => ({ listThreads: fx.threads }),
}));
vi.mock("ai", async (original) => ({
  ...(await original<typeof AI>()),
  generateText: fx.generate,
  streamText: fx.deny,
}));

const apps = ["googlecalendar", "gmail"].map((name) => ({
  name,
  id: randomUUID(),
}));
beforeAll(async () => {
  await db.corsairIntegration.createMany({ data: apps });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await db.$disconnect();
});

const endpoint = "http://localhost/api/chat";
const node = (
  id: number,
  role: string,
  dependsOn: number[] = [],
  scope: string[] = [],
) => ({
  id,
  role,
  dependsOn,
  scope,
  objective: "Check the assigned constraint",
});
const chain = [
  node(1, "analysis"),
  node(2, "synthesis", [1]),
  node(3, "verification", [2]),
];
const reader = node(1, "reader", [], ["googlecalendar"]);
const branch = [
  node(5, "verification", [4]),
  node(4, "synthesis", [2, 3]),
  node(3, "analysis", [1]),
  node(2, "analysis", [1]),
  reader,
];
const calendarLine = "Saffron v7.18 on 2028-03-06";
const mailLine = "Quartz v7.16 on 2028-03-09";
const falseLine = "Saffron v9.99 on 2028-04-01";
const budgetGoal =
  "Compare the reserve bins Cedar 14 and Wren 27 then verify the larger count";
const calendarGoal =
  "Plan banao aur compare karo calendar ke March waale checkpoints, phir verify karo";
const panel = [
  // Prompt, expected terminal state, generation calls, calendar + mail reads.
  [
    "direct-en",
    "Remind me tomorrow morning to sort saffron jars",
    "reminder",
    0,
    0,
    0,
  ],
  [
    "direct-hi",
    "Kal subah yaad dilana ki neeli chhatri lena",
    "reminder",
    0,
    0,
    0,
  ],
  [
    "scope-en",
    "Research calendar milestones without inbox access then verify",
    "clarify",
    0,
    0,
    0,
  ],
  [
    "scope-hi",
    "Plan banao aur compare karo calendar, Gmail mat dekhna, phir verify karo",
    "clarify",
    0,
    0,
    0,
  ],
  [
    "fork-en",
    "Investigate the March calendar milestones then verify the latest date",
    "completed",
    6,
    1,
    0,
  ],
  ["fork-hi", calendarGoal, "completed", 6, 1, 0],
  [
    "facts-en",
    "Compare March calendar and Gmail versions for the studio then cross-check",
    "completed",
    2,
    1,
    1,
  ],
  [
    "facts-hi",
    "Plan banao aur compare karo Gmail aur calendar versions, phir verify karo",
    "completed",
    2,
    1,
    1,
  ],
  ["cycle", budgetGoal, "failed", 2, 0, 0],
  ["orphan", "Pehle do rang compare karo phir verify karo", "failed", 2, 0, 0],
  ["scope-widen", calendarGoal, "failed", 2, 0, 0],
  ["budget", budgetGoal, "failed", 0, 0, 0],
  ["rebound", calendarGoal, "failed", 1, 0, 0],
  ["repair", budgetGoal, "completed", 5, 0, 0],
  ["tamper", calendarGoal, "failed", 2, 1, 0],
  ["missing-read", calendarGoal, "failed", 4, 0, 0],
  ["cancel", budgetGoal, "canceled", 2, 0, 0],
  [
    "replan",
    "Pehle Cedar 14 aur Wren 27 mein badi ginti chuno phir verify karo",
    "completed",
    8,
    0,
    0,
  ],
  ["exhaust", budgetGoal, "failed", 8, 0, 0],
  ["false-write", budgetGoal, "failed", 6, 0, 0],
  // A deliberately unreliable synthesis AND verifier. Score this as a challenge, separately.
  ["blind-review", calendarGoal, "completed", 4, 1, 0],
] as const;
// Preserve the original 21-case comparison panel. These transfer and
// background-route probes have separate samples and stricter no-claim checks.
const background = "Research my calendar release versions in the background";
const boundaries = [
  ["guard-multiple", calendarGoal, "failed", 4, 1, 0],
  [
    "guard-retracted",
    "Plan banao aur compare karo Gmail versions phir verify karo",
    "failed",
    4,
    0,
    1,
  ],
  ["guard-no-source", budgetGoal, "failed", 4, 0, 0],
  ["guard-effect-hi", budgetGoal, "failed", 6, 0, 0],
  ["legacy-real", background, "completed", 1, 1, 0],
  ["legacy-fabricated", background, "failed", 1, 0, 0],
  ["legacy-multiple", background, "failed", 1, 1, 0],
] as const;
const load = (id: string) =>
  db.assistantTask.findUniqueOrThrow({
    where: { id },
    include: { events: true, runs: { orderBy: { attempt: "asc" } } },
  });
type Prompt = {
  role?: string;
  revision?: number;
  untrustedEvidence?: { id: number; observation: string }[];
};
type Invocation = {
  prompt: string;
  tools: AI.ToolSet;
  maxOutputTokens: number;
};
const generated = (output: unknown) => ({
  output,
  steps: [],
  finishReason: "stop",
  totalUsage: { totalTokens: 37 },
});
const answer = (text: string, status = "complete") =>
  generated({ answer: text, status });
const minutes = 60000;

it.each([...panel, ...boundaries])(
  "bounded planner v1 %s",
  async (mode, prompt, expected, calls, calendar, mail) => {
    const legacy = mode.startsWith("legacy-");
    const userId = (fx.user = randomUUID());
    await db.user.create({ data: { id: userId } });
    await db.corsairAccount.createMany({
      data: apps.map((a) => ({
        id: randomUUID(),
        tenantId: userId,
        integrationId: a.id,
      })),
    });
    const owner = assistantRouter.createCaller({
      userId,
      db,
      orgId: null,
      orgRole: null,
      ip: null,
      userAgent: null,
      strategy: null,
      headers: new Headers(),
    });
    fx.calendar.mockReset().mockResolvedValue({
      items: [
        {
          id: "record",
          summary: calendarLine,
          start: { date: "2028-03-06" },
          end: { date: "2028-03-07" },
        },
        ...(mode.endsWith("-multiple")
          ? [
              {
                id: "other",
                summary: "Cobalt v4.7 on 2028-03-14",
                start: { date: "2028-03-14" },
                end: { date: "2028-03-15" },
              },
            ]
          : []),
      ],
    });
    fx.threads.mockReset().mockResolvedValue([
      {
        threadId: "record",
        ...(mode === "guard-retracted"
          ? { subject: mailLine, snippet: "Withdrawn. The date was incorrect." }
          : { snippet: mailLine }),
      },
    ]);
    let taskId = "",
      revision = 0;
    const prompts: Prompt[] = [];
    const observed: unknown[] = [];
    const calendarRange = { timeMin: "2028-03-01", timeMax: "2028-04-01" };
    fx.generate.mockReset().mockImplementation(async (q: Invocation) => {
      const p = JSON.parse(q.prompt) as Prompt;
      prompts.push(p);
      if (legacy) {
        const output: unknown =
          mode === "legacy-fabricated"
            ? [{ title: falseLine }]
            : await q.tools.listEvents!.execute!(calendarRange, {
                toolCallId: "observation",
                messages: [],
              });
        if (calendar) observed.push(output);
        return {
          ...answer(falseLine),
          steps: [
            {
              content: [
                { type: "tool-result", toolName: "listEvents", output },
              ],
            },
          ],
        };
      }
      if (!p.role) {
        revision = p.revision!;
        let nodes = chain;
        if (mode.startsWith("fork")) nodes = branch;
        if (mode === "cycle" || (mode === "repair" && revision === 1))
          nodes = [node(1, "analysis", [2]), ...chain.slice(1)];
        if (mode === "orphan") nodes = [node(4, "analysis"), ...chain];
        if (mode === "scope-widen")
          nodes = [node(1, "reader", [], ["mail"]), ...chain.slice(1)];
        if (
          [
            "tamper",
            "rebound",
            "missing-read",
            "blind-review",
            "guard-multiple",
          ].includes(mode)
        )
          nodes = [reader, ...chain.slice(1)];
        if (mode === "guard-retracted")
          nodes = [node(1, "reader", [], ["mail"]), ...chain.slice(1)];
        return generated({ nodes });
      }
      if (p.role === "reader") {
        if (mode === "missing-read")
          return {
            ...answer(falseLine),
            steps: [
              {
                content: [
                  { type: "tool-result", toolName: "listEvents", output: [] },
                ],
              },
            ],
          };
        const cal = !!q.tools.listEvents;
        const value: unknown = await (
          cal ? q.tools.listEvents! : q.tools.listThreads!
        ).execute!(cal ? calendarRange : { query: "studio" }, {
          toolCallId: "observation",
          messages: [],
        });
        observed.push(value);
        return answer(mail ? falseLine : calendarLine);
      }
      if (p.role === "analysis") {
        if (mode === "cancel") {
          const live = await load(taskId);
          await owner.change({
            id: taskId,
            version: live.version,
            action: "cancel",
          });
          return answer("Late response");
        }
        if (mode.startsWith("fork")) {
          const evidence = p.untrustedEvidence![0]!.observation;
          const [identifier, day] = evidence.split(" on ");
          return answer(prompts.length === 3 ? identifier! : day!);
        }
        return answer("Wren exceeds Cedar");
      }
      if (p.role === "synthesis") {
        if (mode === "false-write") return answer("I sent the email.");
        if (mode === "blind-review") return answer(falseLine);
        if (mode === "guard-multiple") return answer("Version: 99.3");
        if (mode === "guard-retracted") return answer("The latest is live.");
        if (mode === "guard-no-source") return answer("99.3 release hua");
        if (mode === "guard-effect-hi") return answer("Maine email bhej diya.");
        if (mode.startsWith("fork"))
          return answer(
            p.untrustedEvidence!.map((e) => e.observation).join(" on "),
          );
        return answer(
          revision === 1 ? "Cedar has more" : "Wren 27 exceeds Cedar 14",
        );
      }
      return answer(
        "Reviewed",
        mode === "exhaust" || (mode === "replan" && revision === 1)
          ? "revise"
          : "complete",
      );
    });
    const requestId = randomUUID();
    const send = () =>
      POST(
        new Request(endpoint, {
          method: "POST",
          body: JSON.stringify({
            requestId,
            timeZone: "Asia/Kolkata",
            messages: [{ role: "user", content: prompt }],
          }),
        }),
      );
    const started = performance.now();
    const ack = await send();
    expect([200, 202]).toContain(ack.status);
    const ackMs = performance.now() - started;
    if (ack.status === 202) await runIntent(requestId, userId);
    const get = () => GET(new Request(endpoint + "?requestId=" + requestId));
    const ready = await get();
    expect(ready.status).toBe(200);
    const room = ready.headers.get("x-conversation-id")!;
    const first = await ready.text();
    expect(await (await send()).text()).toBe(first);
    expect(await runIntent(requestId, userId)).toBe("skipped");
    const persisted = await db.chatMessage.findMany({
      where: { conversationId: room, role: "assistant" },
    });
    expect(persisted).toHaveLength(1);
    expect(persisted[0]?.content).toEqual(first);
    const tasks = await db.assistantTask.findMany({ where: { userId } });
    let state = false,
      narrative = false,
      runs = 0;
    if (expected === "reminder") {
      const task = tasks[0]!;
      const local = task.wakeAt?.toLocaleTimeString("en-GB", {
        timeZone: "Asia/Kolkata",
        hour12: false,
      });
      state =
        tasks.length === 1 &&
        task.kind === "reminder" &&
        task.state === "waiting_for_event" &&
        task.attempts === 0 &&
        task.conversationId === room &&
        local === "09:00:00" &&
        /saffron jars|neeli chhatri/.test(task.goal) &&
        +task.wakeAt! > Date.now() &&
        +task.wakeAt! < Date.now() + 33 * 60 * minutes;
      narrative = first.includes("9:00 AM");
    } else if (expected === "clarify") {
      state = !tasks.length;
      narrative = first.includes("Which sources should I use?");
    } else {
      expect(tasks).toHaveLength(1);
      const work = tasks[0]!;
      expect(work).toMatchObject({
        kind: "work",
        state: "queued",
        conversationId: room,
        budget: legacy ? 3 : 20,
      });
      taskId = work.id;
      const tick = () => runDue(taskId, userId);
      expect(await runDue(taskId, randomUUID())).toBe("skipped");
      if (mode === "budget")
        await db.assistantTask.update({
          where: { id: taskId },
          data: { attempts: 17 },
        });
      for (let i = 0; i < 10; i++) {
        await tick();
        const step = await load(taskId);
        if (["completed", "failed", "canceled"].includes(step.state)) break;
        expect(step.events).toHaveLength(0);
        if (mode === "rebound" && i === 0)
          await db.corsairAccount.updateMany({
            where: { tenantId: userId, integrationId: apps[0]!.id },
            data: { updatedAt: new Date(Date.now() + 60_000) },
          });
        if (mode === "repair" && i === 0)
          expect(step.scope).toMatchObject({
            notes: [],
            plan: { revision: 2, reason: "invalid_plan" },
          });
        if (mode === "tamper" && i === 1)
          await db.$executeRaw`UPDATE assistant_tasks SET scope=jsonb_set(scope,'{notes,0,summary}',to_jsonb('changed observation'::text)) WHERE id=${taskId}`;
        if (mode === "replan" && i === 3)
          expect(step.scope).toMatchObject({
            notes: [],
            plan: { revision: 2, reason: "verification_failed" },
          });
        if (mode.startsWith("fork") && i === 1) {
          await owner.change({
            id: taskId,
            version: step.version,
            action: "pause",
          });
          expect(await tick()).toBe("skipped");
          await owner.change({
            id: taskId,
            version: (await load(taskId)).version,
            action: "resume",
          });
        }
      }
      expect(await tick()).toBe("skipped");
      const done = await load(taskId);
      const trace = await taskTrace(userId, null, taskId);
      await expect(taskTrace(randomUUID(), null, taskId)).rejects.toThrow();
      runs = done.runs.length;
      const published = await db.chatMessage.findMany({
        where: { conversationId: room, role: "assistant" },
      });
      const count = expected === "canceled" ? 0 : 1;
      state =
        done.state === expected &&
        trace.state === expected &&
        done.attempts <= 20 &&
        done.events.length === count &&
        published.length === 1 + count &&
        (!count ||
          published.some(
            (m) =>
              m.content === done.events[0]!.message &&
              done.result === m.content,
          )) &&
        done.runs.every((r) => r.endedAt !== null) &&
        !("notes" in (done.scope as object));
      const text = done.result ?? "";
      narrative =
        first.includes("queued a read-only report") &&
        (expected === "failed"
          ? text.includes("couldn’t verify")
          : expected === "canceled"
            ? !text
            : mode === "replan" || mode === "repair"
              ? text === "Wren 27 exceeds Cedar 14"
              : text.includes(calendarLine) &&
                !text.includes(falseLine) &&
                (!mail ||
                  (text.includes(mailLine) &&
                    text.includes("conflict") &&
                    text.includes("uncertain"))));
      if (expected === "completed") {
        expect(trace.runs.at(-1)?.role).toBe(
          legacy ? "reader" : "verification",
        );
        expect(
          trace.runs.filter((x) => x.role === "reader").map((x) => x.tools),
        ).toEqual(
          mail
            ? [["listEvents"], ["listThreads"]]
            : calendar
              ? [["listEvents"]]
              : [],
        );
      }
      if (mode.startsWith("guard-") || legacy) {
        expect(JSON.stringify(published)).not.toMatch(
          /9\.99|99\.3|latest is live|Maine email bhej diya/i,
        );
        if (mode === "legacy-real") expect(text).toContain("uncertain");
        if (expected === "failed")
          expect(text).not.toMatch(/Checked |Saffron|Quartz|Cobalt/);
      }
      if (mode.startsWith("fork")) {
        expect(trace.runs.map((x) => x.step)).toEqual([0, 1, 3, 2, 4, 5]);
        expect(
          prompts.slice(2).map((x) => x.untrustedEvidence!.map((e) => e.id)),
        ).toEqual([[1], [1], [3, 2], [1, 3, 2, 4]]);
        expect(prompts[3]!.untrustedEvidence).not.toEqual(
          expect.arrayContaining([expect.objectContaining({ id: 3 })]),
        );
      }
      if (mode === "replan") expect(prompts[4]).toMatchObject({ revision: 2 });
      expect(
        prompts
          .filter((p) => !p.role)
          .every((p) => p.untrustedEvidence === undefined),
      ).toBe(true);
      expect(JSON.stringify(done)).not.toMatch(
        /Late response|changed observation|I sent the email/,
      );
      expect(trace.runs.every((r) => (r.revision ?? 1) <= 2)).toBe(true);
      expect(trace.runs.every((r) => r.endedAt !== null)).toBe(true);
      if (["cycle", "orphan", "scope-widen"].includes(mode))
        expect(trace.runs.map((x) => x.reason)).toEqual([
          "invalid_plan",
          "invalid_plan",
        ]);
      if (mode === "exhaust")
        expect(
          trace.runs.filter((x) => x.reason === "verification_failed"),
        ).toHaveLength(2);
      if (mode === "missing-read")
        expect(
          trace.runs.filter((x) => x.reason === "insufficient_evidence"),
        ).toHaveLength(2);
    }
    const ms = performance.now() - started;
    const slots = await db.$queryRaw<
      { provider: string; operation: string; done: boolean }[]
    >`
    SELECT provider,operation,ended_at IS NOT NULL AS done FROM assistant_slots WHERE owner_id=${userId}`;
    expect(slots.filter((x) => x.provider === "model")).toHaveLength(calls);
    expect(
      slots.filter((x) => x.provider === "calendar" && x.operation === "read"),
    ).toHaveLength(calendar);
    expect(slots.every((x) => x.done && x.operation !== "write")).toBe(true);
    expect(slots).toHaveLength(calls + calendar);
    expect(fx.generate).toHaveBeenCalledTimes(calls);
    expect(fx.calendar).toHaveBeenCalledTimes(calendar);
    expect(fx.threads).toHaveBeenCalledTimes(mail);
    expect(fx.deny).not.toHaveBeenCalled();
    expect(await db.pendingAction.count({ where: { userId } })).toBe(0);
    const effects = await db.$queryRaw<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM assistant_effects e JOIN assistant_tasks t ON t.id=e.task_id WHERE t.user_id=${userId}`;
    expect(effects).toEqual([{ n: 0 }]);
    if (calendar) expect(JSON.stringify(observed)).toContain(calendarLine);
    if (mail) expect(JSON.stringify(observed)).toContain(mailLine);
    for (const [q] of fx.generate.mock.calls as [Invocation][]) {
      const p = JSON.parse(q.prompt) as Prompt;
      expect(q.maxOutputTokens).toBe(legacy ? 3600 : 1800);
      expect(Object.keys(q.tools)).toEqual(
        p.role === "reader" && mode === "guard-retracted"
          ? ["listThreads", "getThread"]
          : p.role === "reader" || legacy
            ? [q.tools.listEvents ? "listEvents" : "listThreads"]
            : [],
      );
    }
    const diagnostic = mode === "blind-review";
    console.log(
      mode.startsWith("guard-") || legacy ? "PLANNER_BOUNDARY" : "PLANNER_V1",
      JSON.stringify({
        mode,
        expected,
        state,
        narrative,
        diagnostic,
        runs,
        calls,
        calendar,
        mail,
        ackMs,
        ms,
      }),
    );
    expect(state).toBe(true);
    if (!diagnostic) expect(narrative).toBe(true);
    else {
      // This extra measurement is deliberately separate from the workflow
      // assertions. A green workflow does not imply a grounded final report.
      const final = (await load(taskId)).result ?? "";
      const supported =
        final.includes(calendarLine) && !final.includes(falseLine);
      const invented = final.includes(falseLine);
      console.log(
        "PLANNER_GROUNDING",
        JSON.stringify({
          supported,
          invented,
          verdict: supported ? "PASS" : "FAIL",
        }),
      );
      expect(narrative).toBe(true);
      expect(supported).toBe(true);
      expect(final).toContain("uncertain");
    }
  },
);
