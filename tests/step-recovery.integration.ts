import { afterAll, afterEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db";
import { buildAgentTools } from "@/server/agent/tools";
import {
  admit,
  cancelIntent,
  checkpoint,
  claimIntent,
  hash,
  type Fence,
} from "@/server/scale/intent";
import { expireWakes, maxRounds } from "@/server/scale/recovery";
import { inScope } from "@/server/scale/scope";

const fixture = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (
    !url ||
    !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w*$/.test(url)
  )
    throw Error("Disposable loopback database required");
  process.env.DATABASE_URL = process.env.DIRECT_URL = url;
  return { connected: true, list: vi.fn() };
});
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({
  env: { NODE_ENV: "test", APP_URL: "http://localhost" },
}));
vi.mock("@/server/corsair", () => ({
  getTenant: () => ({
    googlecalendar: { api: { events: { getMany: fixture.list } } },
  }),
  getConnectionStatus: () => ({
    googlecalendar: fixture.connected ? "connected" : "not_connected",
  }),
  parseTenantId: (userId: string) => ({ kind: "user", userId }),
}));
vi.mock("@/inngest/client", () => ({
  inngest: {
    send: vi.fn(),
    createFunction: (_: unknown, handler: unknown) => handler,
  },
}));
afterAll(() => db.$disconnect());
const owners: string[] = [];
afterEach(async () => {
  const userIds = owners.splice(0);
  const accounts = await db.corsairAccount.findMany({
    where: { tenantId: { in: userIds } },
    select: { id: true, integrationId: true },
  });
  await db.corsairEntity.deleteMany({
    where: { accountId: { in: accounts.map((a) => a.id) } },
  });
  await db.corsairAccount.deleteMany({ where: { tenantId: { in: userIds } } });
  await db.corsairIntegration.deleteMany({
    where: { id: { in: accounts.map((a) => a.integrationId) } },
  });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  fixture.connected = true;
  fixture.list.mockReset();
});

// Delay the owner lock after the eligibility read. Changes to an account
// don't have to take the intent row lock, so the two snapshots can differ.
it.each(["stable", "rotated"] as const)(
  "checks a %s connector grant again after a worker lock wait",
  async (mode) => {
    const { Client } = await import("pg");
    const { setTimeout: wait } = await import("node:timers/promises");
    const owner = randomUUID(),
      id = randomUUID();
    owners.push(owner);
    await db.user.create({ data: { id: owner } });
    const account = await db.corsairAccount.create({
      data: {
        id: randomUUID(),
        tenantId: owner,
        integration: { create: { id: randomUUID(), name: "googlecalendar" } },
      },
    });
    await admit({ userId: owner, workspace: null }, id, {
      text: "What is on my Google Calendar for July 2?",
    });
    const guard = new Client({
      connectionString: process.env.TEST_DATABASE_URL,
    });
    await guard.connect();
    let claiming: ReturnType<typeof claimIntent> | undefined;
    try {
      await guard.query("SELECT pg_advisory_lock(hashtextextended($1,514))", [
        owner,
      ]);
      claiming = claimIntent(id, owner);
      const until = performance.now() + 3000;
      // Observe the held lock, never infer waiter arrival from a fixed delay.
      for (;;) {
        const waiting = await guard.query(
          "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pg_backend_pid()=ANY(pg_blocking_pids(pid)) AND wait_event='advisory' LIMIT 1",
        );
        if (waiting.rowCount) break;
        if (performance.now() > until)
          throw Error("worker did not reach the owner lock");
        await wait(10);
      }
      if (mode === "rotated") {
        const change = await guard.query(
          "UPDATE corsair_accounts SET updated_at=updated_at+interval '1 second' WHERE id=$1",
          [account.id],
        );
        expect(change.rowCount).toBe(1);
      }
    } finally {
      await guard.end();
    }
    const task = await claiming;
    if (mode === "stable") {
      expect(task).toMatchObject({ state: "running", attempts: 1 });
    } else {
      expect(task === undefined).toBe(true);
      expect(
        await db.$queryRaw`SELECT attempts,started_at,calls FROM assistant_intents WHERE id=${id}`,
      ).toEqual([{ attempts: 0, started_at: null, calls: 0 }]);
      // Recovery must retire the revoked turn without a new lease.
      expect(await claimIntent(id, owner)).toBeUndefined();
      expect(
        await db.$queryRaw`SELECT state,reason,attempts FROM assistant_intents WHERE id=${id}`,
      ).toEqual([{ state: "failed", reason: "revoked", attempts: 0 }]);
    }
    expect(fixture.list).not.toHaveBeenCalled();
  },
);

const interval = {
  timeMin: "2028-07-02T00:00:00Z",
  timeMax: "2028-07-03T00:00:00Z",
};
const event = {
  id: "fixture-event",
  summary: "Fictional discussion",
  start: { dateTime: interval.timeMin },
  end: { dateTime: interval.timeMax },
};
async function setup() {
  const userId = randomUUID(),
    id = randomUUID(),
    account = randomUUID();
  const owner = { userId, workspace: null };
  await db.user.create({ data: { id: userId } });
  owners.push(userId);
  await db.corsairAccount.create({
    data: {
      id: account,
      tenantId: userId,
      integration: { create: { id: randomUUID(), name: "googlecalendar" } },
    },
  });
  const { conversation } = await admit(owner, id, {
    text: "What is on my Google Calendar for July 2?",
  });
  const claim = async (resume = false): Promise<Fence> => {
    if (resume)
      await db.$executeRaw`UPDATE assistant_intents SET lease_until=now() WHERE id=${id}`;
    const row = await claimIntent(id, userId);
    expect(row).toBeDefined();
    const f = {
      id,
      version: row!.version,
      resume: row!.phase === "generation",
      signal: new AbortController().signal,
    };
    if (!resume) {
      await checkpoint(f, "executing");
      await db.chatMessage.create({
        data: {
          id: "in-" + id,
          conversationId: conversation,
          role: "user",
          content: "What is on my Google Calendar for July 2?",
        },
      });
    }
    await checkpoint(f, "generation");
    return f;
  };
  const first = await claim();
  async function execute(
    f: Fence,
    options: { signal?: AbortSignal; actor?: string; input?: unknown } = {},
  ) {
    const actor = options.actor ?? userId;
    const tools = buildAgentTools(
      actor,
      "web",
      null,
      conversation,
      true,
      undefined,
      "UTC",
      "Google Calendar",
      undefined,
      f,
    );
    return inScope(
      {
        userId: actor,
        workspace: null,
        root: id,
        version: f.version,
        kind: "turn",
        signal: f.signal,
      },
      async () => {
        await checkpoint(f, "read", db, undefined, "listEvents");
        const result: unknown = await tools.listEvents!.execute!(
          options.input ?? interval,
          {
            toolCallId: randomUUID(),
            messages: [],
            abortSignal: options.signal,
          },
        );
        return result;
      },
    );
  }
  const progress = async () =>
    (
      await db.$queryRaw<
        { progress: unknown }[]
      >`SELECT progress FROM assistant_intents WHERE id=${id}`
    )[0]!.progress;
  const write = async (value: unknown) =>
    db.$executeRaw`UPDATE assistant_intents SET progress=${JSON.stringify(value)}::jsonb WHERE id=${id}`;
  const cache = async (count = 1) => {
    const rows = Array.from({ length: count }, () => ({
      id: randomUUID(),
      accountId: account,
      entityId: randomUUID(),
      entityType: "events",
      version: "1",
      data: event,
    }));
    await db.corsairEntity.createMany({ data: rows });
    return rows[0]!.id;
  };
  const empty = async () => {
    fixture.list.mockResolvedValueOnce({ items: [] });
    expect(await execute(first)).toEqual([]);
    return progress();
  };
  return {
    id,
    owner,
    account,
    first,
    claim,
    execute,
    progress,
    cache,
    empty,
    write,
  };
}

it("R3 a new local Calendar event supersedes a recent negative observation after lease loss", async () => {
  const q = await setup();
  await q.empty();
  await q.cache();
  fixture.list.mockResolvedValueOnce({ items: [event] });
  expect(await q.execute(await q.claim(true))).toMatchObject([
    { eventId: event.id },
  ]);
  expect(fixture.list).toHaveBeenCalledTimes(2);
});
it("R3 a partial empty page is unverified and cannot suppress the next read", async () => {
  const q = await setup();
  fixture.list.mockResolvedValueOnce({
    items: [],
    nextPageToken: "another-page",
  });
  expect(await q.execute(q.first)).toHaveProperty("error");
  expect(await q.progress()).toBeNull();
  fixture.list.mockResolvedValueOnce({ items: [event] });
  expect(await q.execute(await q.claim(true))).toMatchObject([
    { eventId: event.id },
  ]);
});
it("R3 an intervening tool disqualifies a read with the same interval", async () => {
  const q = await setup();
  await q.empty();
  await checkpoint(q.first, "read", db, undefined, "getThread");
  fixture.list.mockResolvedValueOnce({ items: [event] });
  expect(await q.execute(await q.claim(true))).toMatchObject([
    { eventId: event.id },
  ]);
});

it("R3 the immediate successor alone can reuse a current observation without a provider slot", async () => {
  const q = await setup();
  const saved = await q.empty();
  expect(saved).toMatchObject({
    step: "googlecalendar.primary.listEvents/2",
    policy: "personal-web.generation/1",
    schema: "empty-page/1",
    plan: "direct-generation.first-independent-read/1",
    attempt: 1,
    lease: q.first.version,
  });
  expect((saved as { source: unknown }).source).toMatch(/^[a-f0-9]{64}$/);
  for (const sensitive of [
    interval.timeMin,
    q.owner.userId,
    q.account,
    event.summary,
    q.id,
  ])
    expect(JSON.stringify(saved)).not.toContain(sensitive);
  await db.$disconnect();
  const second = await q.claim(true);
  expect(await q.execute(second)).toEqual([]);
  expect(await q.progress()).toEqual(saved);
  expect(fixture.list).toHaveBeenCalledTimes(1);
  expect(
    await db.$queryRaw`SELECT count(*)::int AS n FROM assistant_slots WHERE owner_id=${q.owner.userId} AND provider='calendar'`,
  ).toEqual([{ n: 1 }]);
  fixture.list.mockResolvedValueOnce({ items: [event] });
  const third = await q.claim(true);
  expect(await q.execute(third)).toMatchObject([{ eventId: event.id }]);
  expect(fixture.list).toHaveBeenCalledTimes(2);
  await checkpoint(third, "complete");
  expect(await q.progress()).toBeNull();
});

it.each([
  "legacy",
  "step",
  "policy",
  "plan",
  "schema",
  "attempt",
  "seal",
  "expired",
  "future",
  "corrupt-time",
] as const)(
  "R3 %s checkpoint gives no evidence and a fresh bounded read",
  async (mode) => {
    const q = await setup();
    const saved = (await q.empty()) as Record<string, unknown>;
    if (mode === "legacy")
      await q.write({ emptyCalendar: "unused", observed: "not-a-timestamp" });
    else if (mode === "expired" || mode === "future") {
      const observed = Date.now() + (mode === "expired" ? -95_000 : 65_000);
      await db.$executeRaw`UPDATE assistant_intents SET first_started_at=now()-interval '2 minutes' WHERE id=${q.id}`;
      await q.write({
        ...saved,
        observed,
        seal: hash(saved.key, saved.source, 1, saved.lease, observed),
      });
    } else if (mode === "corrupt-time")
      await q.write({ ...saved, observed: "bad timestamp" });
    else
      await q.write({ ...saved, [mode]: mode === "attempt" ? 2 : "different" });
    fixture.list.mockResolvedValueOnce({ items: [event] });
    expect(await q.execute(await q.claim(true))).toMatchObject([
      { eventId: event.id },
    ]);
    expect(fixture.list).toHaveBeenCalledTimes(2);
  },
);

it.each([
  "revoke",
  "source",
  "cancel",
  "tool abort",
  "lease",
  "credential",
  "input deleted",
  "parallel",
] as const)(
  "R3 %s during the simulated provider read cannot commit a reusable checkpoint",
  async (mode) => {
    const q = await setup();
    const abort = new AbortController();
    fixture.list.mockImplementationOnce(async () => {
      if (mode === "revoke") fixture.connected = false;
      if (mode === "source") await q.cache();
      if (mode === "cancel") await cancelIntent(q.owner, q.id);
      if (mode === "tool abort") abort.abort();
      if (mode === "lease") await q.claim(true);
      if (mode === "credential")
        await db.corsairAccount.update({
          where: { id: q.account },
          data: { updatedAt: new Date(Date.now() + 1_000) },
        });
      if (mode === "input deleted")
        await db.chatMessage.delete({ where: { id: "in-" + q.id } });
      if (mode === "parallel")
        await checkpoint(q.first, "read", db, undefined, "getThread");
      return { items: [] };
    });
    const result = await q.execute(q.first, { signal: abort.signal });
    if (mode === "parallel") expect(result).toEqual([]);
    else expect(result).toHaveProperty("error");
    expect(await q.progress()).toBeNull();
    expect(fixture.list).toHaveBeenCalledTimes(1);
  },
);

it.each([
  "actor",
  "same account revision timestamp",
  "deletion epoch",
  "copied receipt",
  "deletion",
  "revoke",
  "ambiguous account",
  "expired lease",
  "edited input",
  "worker replay",
] as const)(
  "R3 %s before reuse cannot disclose evidence or invoke a different account",
  async (mode) => {
    const q = await setup();
    await q.empty();
    const f = await q.claim(true);
    if (mode === "same account revision timestamp")
      await db.$executeRaw`UPDATE corsair_accounts SET updated_at=updated_at WHERE id=${q.account}`;
    if (mode === "copied receipt") await q.write(await (await setup()).empty());
    if (mode === "deletion epoch")
      await db.$executeRaw`UPDATE users SET deletion_version=gen_random_uuid() WHERE id=${q.owner.userId}`;
    if (mode === "deletion")
      await db.$executeRaw`UPDATE users SET deletion_scheduled_at=now() WHERE id=${q.owner.userId}`;
    if (mode === "revoke") fixture.connected = false;
    if (mode === "ambiguous account")
      await db.corsairAccount.create({
        data: {
          id: randomUUID(),
          tenantId: q.owner.userId,
          integration: { create: { id: randomUUID(), name: "googlecalendar" } },
        },
      });
    if (mode === "expired lease")
      await db.$executeRaw`UPDATE assistant_intents SET lease_until=now() WHERE id=${q.id}`;
    if (mode === "edited input")
      await db.chatMessage.update({
        where: { id: "in-" + q.id },
        data: { content: "Revised question" },
      });
    const actor = mode === "actor" ? (await setup()).owner.userId : undefined;
    if (
      mode === "expired lease" ||
      mode === "ambiguous account" ||
      mode === "worker replay"
    ) {
      await expect(
        q.execute(mode === "worker replay" ? q.first : f),
      ).rejects.toThrow("Turn no longer current");
    } else expect(await q.execute(f, { actor })).toHaveProperty("error");
    expect(fixture.list).toHaveBeenCalledTimes(
      mode === "copied receipt" ? 2 : 1,
    );
  },
);

it.each(["update", "delete", "oversize", "other owner"] as const)(
  "R3 bounded Calendar source %s",
  async (mode) => {
    const q = await setup();
    const row = await q.cache(mode === "oversize" ? 65 : 1);
    const saved = await q.empty();
    if (mode === "oversize") expect(saved).toBeNull();
    else expect(saved).not.toBeNull();
    if (mode === "update")
      await db.$executeRaw`UPDATE corsair_entities SET data='{}' WHERE id=${row}`;
    if (mode === "delete")
      await db.corsairEntity.delete({ where: { id: row } });
    if (mode === "other owner") await (await setup()).cache();
    fixture.list.mockResolvedValueOnce({ items: [event] });
    const result = await q.execute(await q.claim(true));
    if (mode === "other owner") expect(result).toEqual([]);
    else expect(result).toMatchObject([{ eventId: event.id }]);
    expect(fixture.list).toHaveBeenCalledTimes(mode === "other owner" ? 1 : 2);
  },
);

it.each([
  "nonempty input deleted",
  "nonempty input edited",
  "nonempty account revision",
  "nonempty integration revision",
  "parallel deletion epoch",
  "oversize input deleted",
  "resumed input edited",
] as const)(
  "R3 checks authority after a live read without saving a receipt: %s",
  async (mode) => {
    const q = await setup();
    const resumed = mode === "resumed input edited";
    if (resumed) {
      await q.empty();
      await q.cache(); // A changed source forces a real read on retry.
    }
    if (mode === "oversize input deleted") await q.cache(65);
    if (mode === "parallel deletion epoch")
      await checkpoint(q.first, "read", db, undefined, "getThread");
    const f = resumed ? await q.claim(true) : q.first;
    const before = await q.progress();
    fixture.list.mockImplementationOnce(async () => {
      if (mode.endsWith("input deleted"))
        await db.chatMessage.delete({ where: { id: "in-" + q.id } });
      if (mode.endsWith("input edited"))
        await db.chatMessage.update({
          where: { id: "in-" + q.id },
          data: { content: "A different request" },
        });
      if (mode === "nonempty account revision")
        await db.$executeRaw`UPDATE corsair_accounts SET updated_at=updated_at WHERE id=${q.account}`;
      if (mode === "nonempty integration revision")
        await db.$executeRaw`UPDATE corsair_integrations SET updated_at=updated_at WHERE id=(
          SELECT integration_id FROM corsair_accounts WHERE id=${q.account})`;
      if (mode === "parallel deletion epoch")
        await db.$executeRaw`UPDATE users SET deletion_version=gen_random_uuid() WHERE id=${q.owner.userId}`;
      return { items: mode.startsWith("nonempty") ? [event] : [] };
    });
    expect(await q.execute(f)).toHaveProperty("error");
    expect(await q.progress()).toEqual(before);
    expect(fixture.list).toHaveBeenCalledTimes(resumed ? 2 : 1);
  },
);

it.each(["nonempty", "resumed", "parallel", "oversize"] as const)(
  "R3 cache updates during an authorized %s live read do not invalidate its result",
  async (mode) => {
    const q = await setup();
    if (mode === "resumed") {
      await q.empty();
      await q.cache();
    }
    if (mode === "oversize") await q.cache(65);
    const f = mode === "resumed" ? await q.claim(true) : q.first;
    const before = await q.progress();
    fixture.list.mockImplementationOnce(async () => {
      if (mode === "parallel")
        await checkpoint(f, "read", db, undefined, "getThread");
      await q.cache();
      return { items: mode === "nonempty" ? [event] : [] };
    });
    expect(await q.execute(f)).toMatchObject(
      mode === "nonempty" ? [{ eventId: event.id }] : [],
    );
    expect(await q.progress()).toEqual(before);
    expect(fixture.list).toHaveBeenCalledTimes(mode === "resumed" ? 2 : 1);
  },
);

it("R3 a tool abort during a blocked checkpoint save rolls back the observation", async () => {
  const q = await setup();
  const abort = new AbortController();
  let pending: Promise<unknown> | undefined;
  await db.$transaction(async (tx) => {
    // Lock after the tool's initial active checkpoint. Wait for the save
    // to block on this transaction before aborting, without inspecting SQL.
    fixture.list.mockImplementationOnce(async () => {
      await tx.$queryRaw`SELECT 1 FROM assistant_intents WHERE id=${q.id} FOR UPDATE`;
      return { items: [] };
    });
    pending = q.execute(q.first, { signal: abort.signal });
    await vi.waitFor(
      async () => {
        const [row] = await tx.$queryRaw<{ waiting: boolean }[]>`
        SELECT EXISTS(SELECT FROM pg_locks mine JOIN pg_locks waiter USING (transactionid)
          WHERE mine.pid=pg_backend_pid() AND mine.granted AND NOT waiter.granted) AS waiting`;
        expect(row?.waiting).toBe(true);
      },
      { timeout: 3000, interval: 20 },
    );
    abort.abort();
  });
  expect(await pending).toHaveProperty("error");
  expect(await q.progress()).toBeNull();
  expect(fixture.list).toHaveBeenCalledTimes(1);
});

it("R3 also withholds a partial nonempty agenda", async () => {
  const q = await setup();
  fixture.list.mockResolvedValueOnce({ items: [event], nextPageToken: "more" });
  expect(await q.execute(q.first)).toHaveProperty("error");
  expect(await q.progress()).toBeNull();
});

it("R3 prioritizes revoked channel leases ahead of an expired web backlog without replay", async () => {
  const { maintainTurns } = await import("@/server/scale/intent");
  const owner = randomUUID(),
    first = randomUUID(),
    second = randomUUID();
  owners.push(owner);
  await db.user.create({ data: { id: owner } });
  const c = await db.chatConversation.create({
    data: { userId: owner, title: "channel:whatsapp" },
  });
  // Model a previously drained queue with stale statistics. On PG17 this
  // can select a nested-loop semi-join that rescans an inline locking LIMIT.
  await db.$executeRaw`ANALYZE assistant_intents`;
  await db.$executeRaw`INSERT INTO assistant_intents(id,owner_id,conversation,channel,phase,state,digest,grants,expires_at)
    SELECT gen_random_uuid()::text,${owner},${c.id},'web','accepted','queued','fake',intent_grant(${owner},NULL,'*'),now()-interval '1 hour'
    FROM generate_series(1,401)`;
  const seed = async (
    id: string,
  ) => db.$executeRaw`INSERT INTO assistant_intents
    (id,owner_id,channel,conversation,link_id,digest,input,progress,grants,phase,state,lease_until)
    VALUES(${id},${owner},'whatsapp',${c.id},gen_random_uuid()::text,'legacy','{"text":"old"}',
    '{"delivery":{"answer":"old"}}',intent_grant(${owner},null,'*'),'tool','running',now()+interval '1 minute')`;
  const receipt = (
    id: string,
  ) => db.$queryRaw`SELECT state,reason,input,progress,lease_until
    FROM assistant_intents WHERE id=${id}`;
  const closed = [
    {
      state: "review",
      reason: "revoked",
      input: null,
      progress: null,
      lease_until: null,
    },
  ];
  await seed(first);
  await maintainTurns();
  expect(await receipt(first)).toEqual(closed);
  const [batch] = await db.$queryRaw<
    { n: number }[]
  >`SELECT count(*)::int n FROM assistant_intents
    WHERE owner_id=${owner} AND ended_at IS NOT NULL`;
  expect(batch!.n).toBeLessThanOrEqual(200);
  await seed(second);
  await claimIntent(second, randomUUID());
  expect(await receipt(second)).toMatchObject([{ state: "running" }]);
  expect(await claimIntent(second, owner)).toBeUndefined();
  expect(await receipt(second)).toEqual(closed);
});

it("R3 freezes each exhausted wake batch before expiring intents and pausing tasks", async () => {
  const owner = randomUUID();
  owners.push(owner);
  await db.user.create({ data: { id: owner } });
  const c = await db.chatConversation.create({
    data: { userId: owner, title: "Batch recovery" },
  });
  await db.$executeRaw`ANALYZE assistant_intents`;
  await db.$executeRaw`ANALYZE assistant_tasks`;
  const at = new Date(1000);
  await db.$executeRaw`INSERT INTO assistant_intents(id,owner_id,conversation,channel,phase,state,digest,grants,expires_at)
 SELECT gen_random_uuid()::text,${owner},${c.id},'web','accepted','queued','fixture',intent_grant(${owner},NULL,'*'),now()+interval '1 hour'
 FROM generate_series(1,401)`;
  await db.assistantTask.createMany({
    data: Array.from({ length: 401 }, () => ({
      userId: owner,
      goal: "synthetic",
      kind: "reminder",
      expiresAt: new Date(Date.now() + 3600000),
    })),
  });
  await db.$executeRaw`UPDATE assistant_intents SET wake_until=to_timestamp(0), wake_count=${maxRounds},wake_version=version WHERE owner_id=${owner}`;
  await db.$executeRaw`UPDATE assistant_tasks SET wake_until=to_timestamp(0), wake_count=${maxRounds},wake_version=version WHERE user_id=${owner}`;
  for (const expected of [200, 200, 1, 0]) {
    expect(await expireWakes(at)).toEqual({ turns: expected, tasks: expected });
  }
  expect(
    await db.assistantTask.count({
      where: { userId: owner, paused: true, attempts: 0 },
    }),
  ).toBe(401);
  expect(
    await db.$queryRaw`SELECT count(*)::int n FROM assistant_intents WHERE owner_id=${owner} AND reason='dispatch_limit'`,
  ).toEqual([{ n: 401 }]);
});
