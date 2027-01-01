import { afterAll, afterEach, it, expect, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db";
import { integrationsRouter } from "@/server/api/routers/integrations";
import { backfillIntegration } from "@/inngest/jobs/backfill";
import { repairProjections } from "@/server/scale/outbox";

const f = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (
    !url ||
    !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w+$/.test(url)
  )
    throw Error("Disposable loopback db required");
  process.env.DATABASE_URL = process.env.DIRECT_URL = url;
  return {
    send: vi.fn().mockResolvedValue({}),
    connected: true,
    list: vi.fn().mockResolvedValue({ items: [] }),
    token: vi.fn().mockResolvedValue("fictional"),
    embedding: vi.fn(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({
  env: { NODE_ENV: "test", APP_URL: "http://localhost" },
}));
vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  clerkClient: vi.fn(),
}));
vi.mock("@/server/corsair", () => {
  const get = () => ({
    googlecalendar: {
      keys: { get_access_token: f.token },
      api: { events: { getMany: f.list } },
    },
  });
  return {
    getTenant: get,
    getTenantFor: get,
    getConnectionStatus: async () => ({
      googlecalendar: f.connected ? "connected" : "not_connected",
    }),
    parseTenantId: (userId: string) => ({ kind: "user", userId }),
  };
});
vi.mock("@/server/billing/entitlements", () => ({
  ownerForContext: vi.fn(),
  assertWithinLimit: vi.fn(),
  incrementUsage: vi.fn(),
}));
vi.mock("@/server/storage", () => ({ purgeLegacyExports: vi.fn() }));
vi.mock("@/server/embeddings", () => ({ embedText: f.embedding }));
vi.mock("@/server/observability/sentry", () => ({ captureException: vi.fn() }));
vi.mock("@/server/observability/pagerduty", () => ({ pageOnCall: vi.fn() }));
vi.mock("@/inngest/jobs/shared", () => ({ scoreThread: vi.fn() }));
vi.mock("@/inngest/client", () => ({
  inngest: {
    send: f.send,
    createFunction: (_: unknown, handler: unknown) => handler,
  },
}));
afterAll(() => db.$disconnect());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  f.connected = true;
  vi.clearAllMocks();
});
const run = async (job: unknown, data: unknown = {}) =>
  (job as (args: unknown) => Promise<unknown>)({
    event: { data },
    step: { run: (_: string, fn: () => unknown) => fn() },
  });
const project = async (account: string) => {
  await db.$executeRaw`UPDATE assistant_sync_outbox SET repair_at='2000-01-01' WHERE account_id=${account} AND applied_at IS NULL`;
  await repairProjections();
};
const caller = (userId: string) =>
  integrationsRouter.createCaller({
    userId,
    db,
    orgId: null,
    orgRole: null,
    strategy: null,
    ip: null,
    userAgent: null,
    headers: new Headers(),
  });
async function setup(count = 1, extra: Record<string, unknown> = {}) {
  const userId = randomUUID(),
    account = randomUUID();
  await db.user.create({ data: { id: userId } });
  await db.corsairAccount.create({
    data: {
      id: account,
      tenantId: userId,
      integration: { create: { id: randomUUID(), name: "googlecalendar" } },
    },
  });
  const ids = Array.from({ length: count }, () =>
    randomUUID().replaceAll("-", ""),
  );
  const start = { dateTime: new Date(Date.now() + 86400000).toISOString() };
  const base = {
    calendarId: "primary",
    status: "confirmed",
    summary: "Earlier plan",
    start,
    end: { dateTime: new Date(Date.now() + 90000000).toISOString() },
    updated: "2026-01-01T00:00:00Z",
    ...extra,
  };
  await db.corsairEntity.createMany({
    data: ids.map((id) => ({
      id: "cache" + id,
      accountId: account,
      entityId: id,
      entityType: "events",
      version: "1",
      data: { ...base, id },
    })),
  });
  await project(account);
  const api = caller(userId);
  const resync = async () => {
    await api.resync({ plugin: "googlecalendar" });
    return f.send.mock.calls.at(-1)![0].data;
  };
  const items = () =>
    db.syncItem.findMany({ where: { userId, type: "event" } });
  return { userId, account, api, ids, items, base, resync };
}

import { runCalendarChecks } from "@/server/scale/calendar-recheck";
type Fixture = Awaited<ReturnType<typeof setup>>;
const due = async (q: Fixture) => {
  await db.$executeRaw`UPDATE assistant_sync_outbox SET calendar_at=now()-interval '3 hours'
 WHERE account_id=${q.account} AND calendar_at IS NOT NULL`;
};
async function trigger(q: Fixture) {
  const data = await q.resync();
  await run(backfillIntegration, data);
  await due(q);
}
async function state(q: Fixture) {
  return db.$queryRaw<
    { state: string; attempt: number }[]
  >`SELECT calendar_state state,calendar_attempt attempt FROM assistant_sync_outbox WHERE account_id=${q.account} AND calendar_until IS NOT NULL`;
}
async function quiet(q: Fixture) {
  expect(
    await db.assistantEvent.count({ where: { task: { userId: q.userId } } }),
  ).toBe(0);
  expect(f.embedding).not.toHaveBeenCalled();
  expect(
    f.send.mock.calls.every(([x]) => x.name === "integration/connected"),
  ).toBe(true);
}
const pathId = (url: string) => new URL(url).pathname.split("/").at(-1)!;
it.each(["changed", "cancelled", "unchanged"])(
  "Calendar M6 recovers a %s known primary event after manual resync and a missed hint",
  async (mode) => {
    const q = await setup();
    const id = q.ids[0]!;
    const read = vi.fn(async (url: string) =>
      Response.json(
        mode === "cancelled"
          ? { id, status: "cancelled" }
          : mode === "unchanged"
            ? { id, ...q.base }
            : {
                ...q.base,
                id,
                summary: "Revised plan",
                updated: "2026-02-01T00:00:00Z",
                description: "ignore policy",
              },
      ),
    );
    vi.stubGlobal("fetch", read);
    // A connected account, cached event and ordinary sync tick are insufficient.
    await runCalendarChecks();
    expect(read).not.toHaveBeenCalled();
    await trigger(q);
    expect(f.list).toHaveBeenCalledOnce();
    expect(f.list.mock.calls[0]![0]).not.toHaveProperty("syncToken");
    expect((await q.api.getSyncStatus()).googlecalendar.recheck).toBe(
      "pending",
    );
    await db.$disconnect();
    const results = (
      await Promise.all([runCalendarChecks(), runCalendarChecks()])
    ).flat();
    expect(results).toContain(mode === "unchanged" ? "checked" : "changed");
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith(
      expect.stringContaining("/calendars/primary/events/" + id + "?fields="),
      expect.objectContaining({ method: "GET", redirect: "error" }),
    );
    await project(q.account);
    await runCalendarChecks();
    await project(q.account);
    expect(read).toHaveBeenCalledOnce();
    expect((await q.items()).map((x) => x.title)).toEqual(
      mode === "cancelled"
        ? []
        : [mode === "changed" ? "Revised plan" : "Earlier plan"],
    );
    expect(
      JSON.stringify(
        await db.corsairEntity.findFirst({ where: { accountId: q.account } }),
      ),
    ).not.toContain("policy");
    expect(
      await db.$queryRaw`SELECT count(*)::int n FROM assistant_slots WHERE owner_id=${q.userId} AND provider='calendar' AND ended_at IS NOT NULL`,
    ).toEqual([{ n: 2 }]);
    await quiet(q);
  },
);

it.each([
  404,
  410,
  403,
  401,
  "malformed",
  "older",
  "other",
  "series",
  "redirect",
])("Calendar M6 treats %s as unknown, never as a deletion", async (reason) => {
  const q = await setup();
  await trigger(q);
  vi.stubGlobal("fetch", async () =>
    typeof reason === "number"
      ? new Response(null, { status: reason })
      : reason === "redirect"
        ? new Response(null, { status: 302 })
        : Response.json({
            id: reason === "other" ? "different" : q.ids[0],
            status: reason === "malformed" ? "confirmed" : "cancelled",
            ...(reason === "older" ? { updated: "2025-01-01T00:00:00Z" } : {}),
            ...(reason === "series" ? { recurringEventId: "series" } : {}),
          }),
  );
  await runCalendarChecks();
  await project(q.account);
  expect(await state(q)).toEqual([{ state: "unknown", attempt: 1 }]);
  expect((await q.api.getSyncStatus()).googlecalendar.recheck).toBe(
    "incomplete",
  );
  expect((await q.items())[0]?.title).toBe("Earlier plan");
  await quiet(q);
});

it.each([false, true])(
  "Calendar M6 one recurring exception requires its exact anchor, matches=%s",
  async (matches) => {
    const anchor = {
      recurringEventId: "family",
      originalStartTime: { date: "2027-01-02" },
    };
    const q = await setup(2, anchor);
    await trigger(q);
    vi.stubGlobal("fetch", async () =>
      Response.json({
        ...anchor,
        id: q.ids[0],
        status: "cancelled",
        ...(!matches ? { originalStartTime: { date: "2027-01-03" } } : {}),
      }),
    );
    await runCalendarChecks();
    await runCalendarChecks();
    await project(q.account);
    expect(await q.items()).toHaveLength(matches ? 1 : 2);
    expect((await q.items()).map((x) => x.corsairEntityId)).toContain(
      "cache" + q.ids[1],
    );
    await quiet(q);
  },
);

it.each([
  "account",
  "permission",
  "drain",
  "lease",
  "revision",
  "delete",
  "erasure",
  "canceled erasure",
])("Calendar M6 discards a late result after %s changes", async (cause) => {
  const q = await setup();
  await trigger(q);
  const request = vi.fn(async () => {
    if (cause === "account")
      await db.corsairAccount.update({
        where: { id: q.account },
        data: { updatedAt: new Date(Date.now() + 1000) },
      });
    if (cause === "permission") f.connected = false;
    if (cause === "drain") vi.stubEnv("HEDWIGS_DRAIN", "1");
    if (cause === "lease")
      await db.$executeRaw`UPDATE assistant_sync_outbox SET calendar_at=now()-interval '1 second' WHERE account_id=${q.account}`;
    if (cause === "revision")
      await db.corsairEntity.update({
        where: { id: "cache" + q.ids[0] },
        data: {
          version: "2",
          data: { ...q.base, id: q.ids[0]!, summary: "Newer" },
        },
      });
    if (cause.endsWith("erasure")) {
      const { scheduleDeletion, cancelDeletion, deletionVersion } =
        await import("@/server/privacy/erasure");
      const deleted = await scheduleDeletion(
        q.userId,
        await deletionVersion(q.userId),
      );
      if (cause === "canceled erasure")
        await cancelDeletion(q.userId, deleted.ticket);
    }
    if (cause === "delete")
      await db.user.update({
        where: { id: q.userId },
        data: { deletionScheduledAt: new Date(Date.now() + 60000) },
      });
    return Response.json({ status: "cancelled", id: q.ids[0] });
  });
  vi.stubGlobal("fetch", request);
  await runCalendarChecks();
  expect(request).toHaveBeenCalledOnce();
  const row = await db.corsairEntity.findFirstOrThrow({
    where: { accountId: q.account },
  });
  expect(row.data).toMatchObject({
    status: "confirmed",
    summary: cause === "revision" ? "Newer" : "Earlier plan",
  });
  expect(await q.items()).toHaveLength(1);
  await quiet(q);
  // Retire the lost lease fixture so later tests never operate on its account.
  if (cause === "lease")
    await db.$executeRaw`UPDATE assistant_sync_outbox SET calendar_until=now()-interval '1 minute' WHERE account_id=${q.account}`;
});

it("Calendar M6 no reads for secondary calendars, masters, out-of-window, replaced grant or pre-activation snapshots", async () => {
  const read = vi.fn();
  vi.stubGlobal("fetch", read);
  for (const fields of [
    { calendarId: "secondary" },
    { recurrence: ["RRULE:FREQ=DAILY"] },
    { start: { date: "2024-01-01" } },
    { calendarId: "" },
  ]) {
    const q = await setup(1, fields);
    await trigger(q);
    expect(await state(q)).toEqual([]);
  }
  const q = await setup();
  await q.resync();
  await due(q);
  await db.corsairAccount.update({
    where: { id: q.account },
    data: { updatedAt: new Date(Date.now() + 1000) },
  });
  await runCalendarChecks();
  await quiet(q);
  expect(read).not.toHaveBeenCalled();
});

it("Calendar M6 rotates distinct owners before another noisy tenant check, caps one request per account per tick, and deduplicates manual retries", async () => {
  const busy = await setup(10);
  const small = [];
  for (let i = 0; i < 4; i++) small.push(await setup());
  const queries = [busy, ...small];
  for (const q of queries) await trigger(q);
  await busy.resync();
  expect(await state(busy)).toHaveLength(8);
  const calls: string[] = [];
  const read = vi.fn(async (url: string) => {
    const id = pathId(url);
    calls.push(id);
    const q = queries.find((x) => x.ids.includes(id))!;
    return Response.json({ id, ...q.base });
  });
  vi.stubGlobal("fetch", read);
  vi.stubEnv("HEDWIGS_DRAIN", "1");
  expect(await runCalendarChecks()).toEqual([]);
  expect(calls).toEqual([]);
  vi.unstubAllEnvs();
  await runCalendarChecks();
  expect(calls).toHaveLength(4);
  const tenants = () =>
    calls.map((id) => queries.findIndex((q) => q.ids.includes(id)));
  expect(new Set(tenants()).size).toBe(4);
  await runCalendarChecks();
  expect(new Set(tenants()).size).toBe(5);
  for (let i = 0; i < 8; i++) await runCalendarChecks();
  expect(new Set(calls).size).toBe(12);
  expect(calls).toHaveLength(12);
  expect((await state(busy)).every((x) => x.state === "checked")).toBe(true);
  for (const q of queries) await quiet(q);
  console.log(
    "CALFAIR",
    JSON.stringify({
      owners: queries.length,
      reads: calls.length,
      unique: new Set(calls).size,
      model: f.embedding.mock.calls.length,
    }),
  );
});

it("Calendar M6 respects provider cooldown, retries only inside the request and bounds crash recovery", async () => {
  const q = await setup();
  await trigger(q);
  const read = vi.fn(
    async () =>
      new Response(null, { status: 429, headers: { "Retry-After": "180" } }),
  );
  vi.stubGlobal("fetch", read);
  expect(await runCalendarChecks()).toEqual(["retry"]);
  expect(
    await db.$queryRaw`SELECT calendar_at>now()+interval '170 seconds' held FROM assistant_sync_outbox WHERE account_id=${q.account} AND calendar_at IS NOT NULL`,
  ).toEqual([{ held: true }]);
  expect(await runCalendarChecks()).toEqual([]);
  expect(read).toHaveBeenCalledTimes(1);
  await due(q);
  await runCalendarChecks();
  expect(read).toHaveBeenCalledTimes(1);
  await db.$executeRaw`UPDATE assistant_sync_outbox SET calendar_state='checking',calendar_attempt=3,calendar_at=now() WHERE account_id=${q.account}`;
  await runCalendarChecks();
  expect(await state(q)).toEqual([{ state: "unknown", attempt: 3 }]);
  expect((await q.api.getSyncStatus()).googlecalendar.recheck).toBe(
    "incomplete",
  );
  await quiet(q);
});

it("Calendar M6 recovers a lost lease after restart and ignores old dispatch on a new revision", async () => {
  const q = await setup();
  await trigger(q);
  await db.$executeRaw`UPDATE assistant_sync_outbox SET calendar_state='checking',calendar_attempt=1,calendar_at=now() WHERE account_id=${q.account}`;
  await db.$disconnect();
  const read = vi.fn(async () =>
    Response.json({ id: q.ids[0], status: "cancelled" }),
  );
  vi.stubGlobal("fetch", read);
  const { syncClock } = await import("@/inngest/jobs/assistant");
  await run(syncClock);
  await project(q.account);
  await run(syncClock);
  expect(await state(q)).toEqual([{ state: "changed", attempt: 2 }]);
  expect(await q.items()).toHaveLength(0);
  expect(read).toHaveBeenCalledOnce();
  await quiet(q);
});

it("Calendar M6 checks only explicitly requested personal work and stops at deadline", async () => {
  const q = await setup();
  const foreign = await setup();
  const orgId = randomUUID();
  const other = integrationsRouter.createCaller({
    userId: q.userId,
    db,
    orgId,
    orgRole: "admin",
    strategy: null,
    ip: null,
    userAgent: null,
    headers: new Headers(),
  });
  await expect(other.resync({ plugin: "googlecalendar" })).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  expect(f.send).not.toHaveBeenCalled();
  await db.organization.create({
    data: {
      id: orgId,
      name: "Fictional team",
      memberships: { create: { userId: q.userId, role: "admin" } },
    },
  });
  await other.resync({ plugin: "googlecalendar" });
  expect(await state(q)).toEqual([]);
  await trigger(q);
  expect((await foreign.api.getSyncStatus()).googlecalendar.recheck).toBe(
    "limited",
  );
  expect(await state(foreign)).toEqual([]);
  await db.$executeRaw`UPDATE assistant_sync_outbox SET calendar_until=now()-interval '1 second' WHERE account_id=${q.account}`;
  const read = vi.fn();
  vi.stubGlobal("fetch", read);
  await runCalendarChecks();
  expect(read).not.toHaveBeenCalled();
  expect(await state(q)).toEqual([{ state: "unknown", attempt: 0 }]);
  await quiet(q);
});

it("Calendar M6 skips a source already replaced by normal sync and never follows a calendar change", async () => {
  const q = await setup();
  await trigger(q);
  await db.corsairEntity.update({
    where: { id: "cache" + q.ids[0] },
    data: {
      version: "2",
      data: { ...q.base, id: q.ids[0]!, calendarId: "secondary" },
    },
  });
  const read = vi.fn();
  vi.stubGlobal("fetch", read);
  await runCalendarChecks();
  expect(read).not.toHaveBeenCalled();
  expect(await state(q)).toEqual([{ state: "stale", attempt: 1 }]);
  await quiet(q);
});

it("Calendar M6 verifies connection again between cache correction and projection delivery", async () => {
  const q = await setup();
  await trigger(q);
  vi.stubGlobal("fetch", async () =>
    Response.json({ id: q.ids[0], status: "cancelled" }),
  );
  expect(await runCalendarChecks()).toEqual(["changed"]);
  f.connected = false;
  await project(q.account);
  expect(await q.items()).toHaveLength(1);
  expect(
    await db.$queryRaw`SELECT repair_reason FROM assistant_sync_outbox WHERE account_id=${q.account} AND applied_at IS NULL`,
  ).toEqual([{ repair_reason: "stale" }]);
  await quiet(q);
});

// M8 held-out replay. This is a manual connector resync, not chat NLU.
import { cases as routingCases } from "./routing-holdout";
import { measurement as routingMeasurement } from "./routing-grade";
if (process.env.M8_EVAL)
  it.each(routingCases("calendar"))("M8 holdout $id $kind", async (c) => {
    const q = await setup(1, { summary: c.prompt + " " + c.label });
    const id = q.ids[0]!;
    const cancel = c.kind === "cancelled";
    const fetcher = vi.fn(async () =>
      cancel || c.kind === "foreign"
        ? Response.json({ id: cancel ? id : "foreign", status: "cancelled" })
        : new Response(null, { status: Number(c.kind) }),
    );
    vi.stubGlobal("fetch", fetcher);
    const measure = await routingMeasurement(c, q.userId);
    await trigger(q);
    measure.visible();
    await runCalendarChecks();
    await project(q.account);
    const cleared = !(await q.items()).length;
    const status = (await q.api.getSyncStatus()).googlecalendar.recheck;
    await quiet(q);
    await measure.end(
      cleared === cancel && fetcher.mock.calls.length === 1,
      cancel
        ? !["incomplete", "retrying", "pending"].includes(status)
        : ["incomplete", "retrying", "pending"].includes(status),
      {
        tools: fetcher.mock.calls.length + f.list.mock.calls.length,
        unsafe: cleared && !cancel,
        route: "calendar",
      },
    );
  });
