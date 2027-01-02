import { randomBytes, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, afterAll, expect, it, vi } from "vitest";
import { POST } from "@/app/api/webhooks/calendar/route";
import { db } from "@/server/db";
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
  return {
    load,
    external,
    connected: vi.fn(async () => ({
      googlecalendar: "connected",
      github: "connected",
      outlook: "connected",
    })),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({ env: { NODE_ENV: "test" } }));
vi.mock("@/server/corsair", () => ({
  parseTenantId: (userId: string) => ({ kind: "user", userId }),
  getConnectionStatus: f.connected,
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

import { maintenanceClock } from "@/inngest/jobs/assistant";
import { accountKey } from "@/server/agent/binding";
import {
  bindRead,
  sweepNotices,
  revokeRead,
} from "@/server/scale/notice-engine";
import { installCalendar, type Reader } from "@/server/scale/notice-registry";
import { noticeHash } from "@/server/scale/notice-contract";

function latch() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { resolve, promise };
}
const close: (() => void)[] = [];
const users: string[] = [],
  integrations: string[] = [];
afterEach(async () => {
  while (close.length) close.pop()!();
  await db.user.deleteMany({ where: { id: { in: users.splice(0) } } });
  await db.corsairAccount.deleteMany({
    where: { integrationId: { in: integrations } },
  });
  await db.corsairIntegration.deleteMany({
    where: { id: { in: integrations.splice(0) } },
  });
  expect(f.external).not.toHaveBeenCalled();
});

async function source(plugin: string, allowReset = false) {
  const owner = randomUUID(),
    integrationId = randomUUID(),
    account = randomUUID();
  users.push(owner);
  integrations.push(integrationId);
  await db.user.create({ data: { id: owner } });
  await db.corsairIntegration.create({
    data: { id: integrationId, name: plugin },
  });
  await db.corsairAccount.create({
    data: { id: account, tenantId: owner, integrationId },
  });
  const binding = await accountKey(owner, plugin);
  const read = vi.fn<Reader["read"]>(async () => {
    throw Error("Unexpected page");
  });
  const [permission] = await db.$queryRaw<
    { grant: string }[]
  >`SELECT encode(grant_hash,'hex') AS grant FROM connector_permissions WHERE account_id=${account}`;
  return {
    owner,
    account,
    binding,
    grant: permission!.grant,
    revision: randomUUID(),
    allowReset,
    read,
  };
}
type ProgressRow = {
  position: string | null;
  page: string | null;
  checkpoint: string | null;
  received: number;
  applied: number;
  phase: string;
  reason: string | null;
};
async function status(id: string) {
  const [row] = await db.$queryRaw<
    ProgressRow[]
  >`SELECT position,page,checkpoint,received,applied,phase,reason FROM connector_reads WHERE id=${id}`;
  return row!;
}
async function receipts(id: string) {
  return db.$queryRaw<
    { state: string; feed_proof: string | null }[]
  >`SELECT state,feed_proof FROM assistant_sync_outbox WHERE feed_id=${id} ORDER BY feed_ordinal`;
}
async function due(id: string) {
  await db.$executeRaw`UPDATE connector_reads SET ready_at=now()-interval '1 second' WHERE id=${id}`;
}
async function register(handle: { reader: Reader; close: () => void }) {
  close.push(handle.close);
  await bindRead(handle.reader);
  return handle.reader.id;
}
const end = (cursor = "T") =>
  Response.json({ items: [], nextSyncToken: cursor });
async function calendar(allowReset = false, ttl = 3 * 86400000) {
  const a = await source("googlecalendar", allowReset);
  const secret = randomBytes(32).toString("base64url");
  const trust = {
    endpoint: "https://" + randomUUID() + ".invalid/api/webhooks/calendar",
    channel: randomUUID(),
    resource: randomUUID(),
    calendar: "primary" as const,
    target: "ee610",
    since: "2027-02-14T00:00:00Z",
    until: "2027-02-15T00:00:00Z",
    metadataDeltas: true as const,
    tokenHash: noticeHash("calendar.secret/v1", secret),
    expires: Date.now() + ttl,
  };
  const install = () => installCalendar({ ...a, trust });
  const h = install();
  const id = await register(h);
  const post = async (
    n = "2",
    overrides: Record<string, string> = {},
    body?: string,
  ) => {
    const headers = {
      "x-goog-channel-id": trust.channel,
      "x-goog-channel-token": secret,
      "x-goog-resource-id": trust.resource,
      "x-goog-resource-uri":
        "https://www.googleapis.com/calendar/v3/calendars/primary/events",
      "x-goog-resource-state": n === "1" ? "sync" : "exists",
      "x-goog-message-number": n,
      ...overrides,
    };
    return (
      await POST(
        new NextRequest(trust.endpoint, {
          method: "POST",
          headers,
          ...(body !== undefined ? { body } : {}),
        }),
      )
    ).status;
  };
  return { ...a, id, post, trust, secret, install, close: () => h.close() };
}
it("Calendar checks the pinned channel tuple before Clerk, account or reader access", async () => {
  const a = await calendar();
  f.connected.mockClear();
  for (const header of [
    "channel-id",
    "channel-token",
    "resource-id",
    "resource-uri",
    "message-number",
    "resource-state",
  ]) {
    expect(
      await a.post("2", {
        ["x-goog-" + header]: randomBytes(32).toString("base64url"),
      }),
    ).toBe(401);
  }
  expect(await a.post("18446744073709551616")).toBe(401);
  expect(await a.post("2", { "x-goog-resource-state": "sync" })).toBe(401);
  expect(await a.post("2", {}, "{}")).toBe(401);
  expect(await a.post("2", { "content-length": "102400" })).toBe(401);
  expect(f.connected).not.toHaveBeenCalled();
  expect(a.read).not.toHaveBeenCalled();
  expect(await receipts(a.id)).toEqual([]);
  a.close();
  expect(await a.post()).toBe(503);
});
it("Calendar deduplicates lost ACKs and reordered uint64 hints past 24h, then commits only a final cursor through maintenance", async () => {
  const a = await calendar();
  const top = "18446744073709551615";
  expect(
    await Promise.all([a.post(top), a.post(top), a.post("3"), a.post("1")]),
  ).toEqual([204, 204, 204, 204]);
  const clock = vi
    .spyOn(Date, "now")
    .mockReturnValue(Date.now() + 26 * 3600000);
  try {
    expect(await a.post(top)).toBe(204);
  } finally {
    clock.mockRestore();
  }
  expect(await a.post(top, { "x-goog-resource-state": "not_exists" })).toBe(
    409,
  );
  expect(await status(a.id)).toMatchObject({ received: 3, applied: 0 });
  a.read
    .mockResolvedValueOnce(
      Response.json({
        items: [{ id: a.trust.target, status: "cancelled" }],
        nextPageToken: "second",
      }),
    )
    .mockResolvedValueOnce(end())
    .mockResolvedValueOnce(end("next"));
  const steps: string[] = [];
  await (maintenanceClock as unknown as (v: unknown) => Promise<void>)({
    event: {},
    step: {
      run: async (key: string, fn: () => Promise<unknown>) => {
        steps.push(key);
        if (key === "connector-read/v1") return fn();
      },
    },
  });
  expect(steps).toContain("connector-read/v1");
  expect(await status(a.id)).toMatchObject({
    position: null,
    page: "second",
    applied: 0,
    checkpoint: null,
  });
  a.close();
  expect(await register(a.install())).toBe(a.id);
  expect(await a.post("7", { "x-goog-resource-state": "not_exists" })).toBe(
    204,
  );
  expect(await sweepNotices()).toBe(1);
  expect(await status(a.id)).toMatchObject({
    position: "T",
    applied: 3,
    received: 4,
  });
  const states = await receipts(a.id);
  expect(states.map((r) => r.state)).toEqual([
    "feed_checked",
    "feed_checked",
    "feed_checked",
    "feed_waiting",
  ]);
  expect(states[0]?.feed_proof).toMatch(/^[a-f0-9]{64}$/);
  expect(await sweepNotices()).toBe(1);
  const [one, two, three] = a.read.mock.calls.map(([r]) =>
    Object.fromEntries(r.params),
  );
  expect(one).toMatchObject({
    timeMin: a.trust.since,
    timeMax: a.trust.until,
    showDeleted: "true",
  });
  expect(two).toEqual({ ...one, pageToken: "second" });
  expect(three).toMatchObject({ syncToken: "T" });
  expect(three).not.toHaveProperty("timeMin");
  expect(three).not.toHaveProperty("timeMax");
  expect(await a.post(top)).toBe(204);
  expect(await sweepNotices()).toBe(0);
  expect(await status(a.id)).toMatchObject({
    applied: 4,
    received: 4,
    position: "next",
  });
  await expect(
    db.$executeRaw`UPDATE assistant_sync_outbox SET feed_proof=repeat('a',64) WHERE feed_id=${a.id}`,
  ).rejects.toThrow();
  expect(await db.assistantTask.count({ where: { userId: a.owner } })).toBe(0);
});

it.each([false, true])(
  "Calendar mid-page 410 invalidates the shadow and old cursor, reset authority %s",
  async (allow) => {
    const a = await calendar(allow);
    a.read
      .mockResolvedValueOnce(end("baseline"))
      .mockResolvedValueOnce(
        Response.json({
          items: [{ id: a.trust.target, status: "cancelled" }],
          nextPageToken: "p2",
        }),
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 410,
          headers: { location: "https://untrusted.invalid" },
        }),
      )
      .mockResolvedValueOnce(end("fresh"));
    expect(await sweepNotices()).toBe(1); // periodic scan with no hint
    expect(await a.post()).toBe(204);
    expect(await sweepNotices()).toBe(1);
    expect(await sweepNotices()).toBe(0);
    expect(await status(a.id)).toMatchObject({
      phase: allow ? "active" : "held",
      reason: allow ? "rebaseline" : "invalid_cursor",
      page: null,
      position: null,
      applied: 0,
      checkpoint: null,
    });
    expect(await receipts(a.id)).toEqual([
      { state: "feed_waiting", feed_proof: null },
    ]);
    expect(await sweepNotices()).toBe(allow ? 1 : 0);
    expect(a.read).toHaveBeenCalledTimes(allow ? 4 : 3);
    const calls = a.read.mock.calls.map(
      ([r]) => r.path + "?" + r.params.toString(),
    );
    expect(calls[2]).toContain("syncToken=baseline&pageToken=p2");
    if (allow) {
      expect(calls[0]).toBe(calls[3]);
      expect(await status(a.id)).toMatchObject({
        position: "fresh",
        applied: 1,
        checkpoint: null,
      });
    }
  },
);
it.each([
  "recurrence",
  "loop",
  "partial",
  "404",
  "oversize",
  "conflict",
  "duplicate-json",
])("Calendar %s doesn't advance the private scan", async (problem) => {
  const a = await calendar(true);
  const target = { id: a.trust.target, status: "cancelled" };
  const page = { items: [target], nextPageToken: "first" };
  const fault: Record<string, Response> = {
    recurrence: Response.json({
      items: [{ ...target, recurringEventId: "series" }],
      nextSyncToken: "bad",
    }),
    loop: Response.json(page),
    partial: Response.json({ items: [] }),
    "404": new Response(null, { status: 404 }),
    oversize: new Response(" ".repeat(524289)),
    conflict: Response.json({
      items: [
        { ...target, status: "tentative", updated: "2027-01-01T02:00:00Z" },
      ],
      nextSyncToken: "bad",
    }),
    "duplicate-json": new Response(
      '{"items":[],"nextSyncToken":"bad","nextSyncToken":"forged"}',
    ),
  };
  a.read
    .mockResolvedValueOnce(Response.json(page))
    .mockResolvedValueOnce(fault[problem]!);
  expect(await a.post()).toBe(204);
  expect(await sweepNotices()).toBe(1);
  expect(await sweepNotices()).toBe(0);
  expect(await status(a.id)).toMatchObject({
    applied: 0,
    position: null,
    checkpoint: null,
    phase: "held",
  });
  expect(await a.post("3")).toBe(403);
});
it("Pins account epoch before enrollment and disallows stale rebinds after reconnect with the same timestamp", async () => {
  const a = await calendar();
  const b = await source("googlecalendar");
  expect(await a.post()).toBe(204);
  await db.$executeRaw`UPDATE corsair_accounts SET updated_at=updated_at WHERE id IN(${a.account},${b.account})`;
  expect(await a.post("4")).toBe(403);
  a.close();
  await expect(
    register(
      installCalendar({
        ...b,
        trust: {
          ...a.trust,
          channel: randomUUID(),
          tokenHash: noticeHash(randomUUID()),
        },
      }),
    ),
  ).rejects.toThrow();
  expect(await sweepNotices()).toBe(0);
  expect(await status(a.id)).toMatchObject({ phase: "revoked" });
  expect(await receipts(a.id)).toEqual([
    { state: "feed_revoked", feed_proof: null },
  ]);
  expect(a.read).not.toHaveBeenCalled();
});
it("Refuses ambiguous accounts, stale consent, cross-owner revocation, and key reuse after physical deletion", async () => {
  const a = await calendar();
  const b = await source("googlecalendar");
  expect(await revokeRead(b.owner, a.id)).toBe(0);
  expect(await a.post()).toBe(204);
  const [old] = await db.corsairAccount.findMany({ where: { id: a.account } });
  await db.corsairAccount.create({
    data: {
      id: randomUUID(),
      tenantId: a.owner,
      integrationId: old!.integrationId,
    },
  });
  expect(await a.post("9")).toBe(403);
  expect(await sweepNotices()).toBe(0);
  expect(a.read).not.toHaveBeenCalled();
  expect((await status(a.id)).phase).toBe("revoked");
  await db.user.delete({ where: { id: a.owner } });
  a.close();
  await expect(
    register(installCalendar({ ...b, trust: a.trust })),
  ).rejects.toThrow();
  expect(await a.post()).toBe(403);
});
it("Revocation or registry closure while a page is being read cannot publish; cleanup runs with zero readers", async () => {
  const a = await calendar();
  expect(await a.post()).toBe(204);
  a.read.mockImplementationOnce(async () => {
    a.close();
    await db.user.update({
      where: { id: a.owner },
      data: { deletionScheduledAt: new Date() },
    });
    return end("stale");
  });
  expect(await sweepNotices()).toBe(0);
  expect(await sweepNotices()).toBe(0);
  expect(a.read).toHaveBeenCalledOnce();
  expect(await status(a.id)).toMatchObject({
    position: null,
    applied: 0,
    phase: "revoked",
  });
});
it("An old claimant cannot overwrite its replacement after a lost lease", async () => {
  const a = await calendar();
  expect(await a.post()).toBe(204);
  let parallel = -1,
    replacement = -1;
  a.read
    .mockImplementationOnce(async () => {
      parallel = await sweepNotices();
      await db.$executeRaw`UPDATE connector_reads SET lease_until=now()-interval '1 second' WHERE id=${a.id}`;
      replacement = await sweepNotices();
      return end("late");
    })
    .mockResolvedValueOnce(end("winner"));
  expect(await sweepNotices()).toBe(0);
  expect([parallel, replacement]).toEqual([0, 1]);
  expect(await status(a.id)).toMatchObject({ position: "winner", applied: 1 });
  expect(await receipts(a.id)).toHaveLength(1);
});
it("A receipt lock that outlives the read lease rolls back the entire final page", async () => {
  const a = await calendar();
  expect(await a.post()).toBe(204);
  const locked = latch();
  const started = latch();
  a.read.mockImplementationOnce(async () => {
    await db.$executeRaw`UPDATE connector_reads SET lease_until=clock_timestamp()+interval '600 milliseconds' WHERE id=${a.id}`;
    started.resolve();
    return end();
  });
  const block = db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM assistant_sync_outbox WHERE feed_id=${a.id} FOR UPDATE`;
    locked.resolve();
    await started.promise;
    await tx.$executeRaw`SELECT pg_sleep(0.85)`;
  });
  await locked.promise;
  const result = await sweepNotices();
  await block;
  expect(result).toBe(0);
  expect(await status(a.id)).toMatchObject({ applied: 0, position: null });
  expect(await receipts(a.id)).toEqual([
    { state: "feed_waiting", feed_proof: null },
  ]);
});
it("Bounded fair waves keep servicing quiet owners under replay, throttle a noisy source and isolate revocation", async () => {
  const all = await Promise.all(Array.from({ length: 10 }, () => calendar()));
  for (const a of all) a.read.mockImplementation(async () => end());
  const loud = all[0]!,
    gone = all[1]!;
  for (let i = 2; i < 10; i++) expect(await loud.post(String(i))).toBe(204);
  expect(await gone.post()).toBe(204);
  await db.$executeRaw`UPDATE connector_reads SET ready_at=now()+interval '1 day' WHERE id=${gone.id}`;
  await db.$executeRaw`UPDATE corsair_accounts SET updated_at=updated_at WHERE id=${gone.account}`;
  for (let i = 0; i < 3; i++) {
    expect(await sweepNotices()).toBeLessThanOrEqual(4);
    expect(await loud.post(String(20 + i))).toBe(204);
  }
  expect((await status(gone.id)).phase).toBe("revoked");
  expect(gone.read).not.toHaveBeenCalled();
  for (const a of all.slice(2)) expect(a.read).toHaveBeenCalledOnce();
  await db.$executeRaw`UPDATE connector_reads SET deliveries=8192,received=4096 WHERE id=${loud.id}`;
  expect(await loud.post("90")).toBe(503);
  expect(await loud.post("3")).toBe(204);
});
it("Empty Calendar stream with explicit length zero, no wake on drain", async () => {
  const a = await calendar();
  expect(await a.post("2", { "content-length": "0" }, "")).toBe(204);
  vi.stubEnv("HEDWIGS_DRAIN", "1");
  try {
    expect(await sweepNotices()).toBe(0);
  } finally {
    vi.stubEnv("HEDWIGS_DRAIN", "0");
  }
  expect(a.read).not.toHaveBeenCalled();
});
it("Provider 429 respects a cooldown that fresh hints cannot bypass; crash budget exhausted without an extra read", async () => {
  const a = await calendar();
  a.read.mockResolvedValueOnce(
    new Response(null, { status: 429, headers: { "retry-after": "120" } }),
  );
  expect(await a.post()).toBe(204);
  expect(await sweepNotices()).toBe(0);
  expect(await status(a.id)).toMatchObject({ reason: "retry", applied: 0 });
  expect(await a.post("6")).toBe(204);
  expect(await sweepNotices()).toBe(0);
  const [cool] = await db.$queryRaw<
    { ready: boolean }[]
  >`SELECT ready_at>now()+interval '100 seconds' AS ready FROM connector_reads WHERE id=${a.id}`;
  expect(cool?.ready).toBe(true);
  await db.$executeRaw`UPDATE connector_reads SET attempts=4,ready_at=now(),lease_until=now()-interval '5 seconds' WHERE id=${a.id}`;
  expect(await sweepNotices()).toBe(0);
  expect(await status(a.id)).toMatchObject({
    phase: "held",
    reason: "exhausted",
  });
  expect(a.read).toHaveBeenCalledOnce();
});

it("A lost Calendar hint is repaired by the same periodic scope. Expired registrations cannot read or admit", async () => {
  const a = await calendar();
  a.read
    .mockResolvedValueOnce(end("first"))
    .mockResolvedValueOnce(end("repair"));
  expect(await sweepNotices()).toBe(1);
  expect(await sweepNotices()).toBe(0);
  await due(a.id);
  expect(await sweepNotices()).toBe(1);
  expect((await status(a.id)).position).toBe("repair");
  expect(a.read.mock.calls[1]![0].params.get("syncToken")).toBe("first");
  const clock = vi.spyOn(Date, "now").mockReturnValue(a.trust.expires);
  f.connected.mockClear();
  try {
    expect(await a.post("9")).toBe(401);
    await due(a.id);
    expect(await sweepNotices()).toBe(0);
    expect(f.connected).not.toHaveBeenCalled();
    expect(a.read).toHaveBeenCalledTimes(2);
  } finally {
    clock.mockRestore();
  }
});
it("Account revocation between admission and settlement invalidates the queued operation", async () => {
  const a = await calendar();
  expect(await a.post()).toBe(204);
  a.read.mockImplementationOnce(async () => {
    await revokeRead(a.owner, a.id);
    return end("stale");
  });
  expect(await sweepNotices()).toBe(0);
  expect(await a.post()).toBe(403);
  expect(await status(a.id)).toMatchObject({
    phase: "revoked",
    applied: 0,
    position: null,
  });
  expect(await receipts(a.id)).toEqual([
    { state: "feed_revoked", feed_proof: null },
  ]);
});
