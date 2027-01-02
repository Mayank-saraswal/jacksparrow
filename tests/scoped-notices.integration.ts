import { POST as graphPost } from "@/app/api/webhooks/outlook/route";
import { installGraph } from "@/server/scale/notice-registry";
import { POST as githubPost } from "@/app/api/webhooks/github/route";
import { installGitHub } from "@/server/scale/notice-registry";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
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
  prepareCalendar,
  abandonCalendar,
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
  await prepareCalendar({ ...a, trust });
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
it("Calendar contention refuses the hint without a partial receipt and accepts redelivery once", async () => {
  const a = await calendar();
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM connector_reads WHERE id=${a.id} FOR UPDATE`;
    expect(await a.post("3")).toBe(503);
  });
  expect(await status(a.id)).toMatchObject({ received: 0, applied: 0 });
  expect(await receipts(a.id)).toEqual([]);
  expect(a.read).not.toHaveBeenCalled();
  expect(await a.post("3")).toBe(204);
  expect(await a.post("3")).toBe(204);
  expect(await status(a.id)).toMatchObject({ received: 1, applied: 0 });
  a.read.mockResolvedValueOnce(end("recovered"));
  expect(await sweepNotices()).toBe(1);
  expect(await sweepNotices()).toBe(0);
  expect(await status(a.id)).toMatchObject({
    received: 1,
    applied: 1,
    position: "recovered",
  });
  const recovered = await receipts(a.id);
  expect(recovered).toHaveLength(1);
  expect(recovered[0]?.state).toBe("feed_checked");
  expect(recovered[0]?.feed_proof).toMatch(/^[a-f0-9]{64}$/);
  expect(a.read).toHaveBeenCalledOnce();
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

async function pullSource() {
  const a = await source("github");
  const trust = {
    endpoint: "https://git.invalid/api/webhooks/github",
    secret: randomBytes(32).toString("hex"),
    expires: Date.now() + 3 * 86400000,
    appId: 181,
    hookId: 123,
    installationId: 810,
    repository: "orbit/tools",
    repositoryId: 291,
    pullId: 217,
    number: 17,
  };
  const id = await register(installGitHub({ ...a, trust }));
  const repo = { id: trust.repositoryId, full_name: trust.repository };
  const row = {
    id: trust.pullId,
    number: trust.number,
    base: { repo },
    head: { sha: "b".repeat(40) },
    state: "open",
    draft: false,
    merged: false,
    closed_at: null,
    merged_at: null,
    updated_at: new Date(Date.now() - 86400000 * 2).toISOString(),
    body: "fixture-instruction-N7",
  };
  const payload = {
    action: "opened",
    installation: { id: trust.installationId },
    number: trust.number,
    repository: repo,
    pull_request: row,
    sender: { id: 88 },
  };
  const push = async (
    change: Record<string, unknown> = {},
    delivery: string = randomUUID(),
    sign = true,
  ) => {
    const body = JSON.stringify({ ...payload, ...change });
    const signature = createHmac("sha256", trust.secret)
      .update(sign ? body : "invalid")
      .digest("hex");
    const r = new NextRequest(trust.endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-github-event": "pull_request",
        "x-github-delivery": delivery,
        "x-github-hook-id": String(trust.hookId),
        "x-hub-signature-256": "sha256=" + signature,
      },
      body,
    });
    return (await githubPost(r)).status;
  };
  return { ...a, id, push, trust, row };
}

it("GitHub authenticates installation and base pull before account resolution, with a separate delivery and signed revision fence", async () => {
  const a = await pullSource();
  f.connected.mockClear();
  expect(await a.push({}, randomUUID(), false)).toBe(401);
  expect(await a.push({ installation: { id: 42 } })).toBe(401);
  expect(
    await a.push({ repository: { id: 291, full_name: "elsewhere/tools" } }),
  ).toBe(401);
  expect(await a.push({ pull_request: { ...a.row, id: 277 } })).toBe(401);
  expect(f.connected).not.toHaveBeenCalled();
  const d = randomUUID();
  expect(await Promise.all([a.push({}, d), a.push({}, d), a.push()])).toEqual([
    204, 204, 204,
  ]);
  expect(
    await a.push(
      { pull_request: { ...a.row, head: { sha: "d".repeat(40) } } },
      d,
    ),
  ).toBe(409);
  expect(await status(a.id)).toMatchObject({ received: 1, applied: 0 });
  a.read.mockResolvedValueOnce(Response.json(a.row));
  expect(await sweepNotices()).toBe(1);
  const input = a.read.mock.calls[0]![0];
  expect(input.path).toBe("repos/orbit/tools/pulls/17");
  expect(input.accountId).toBe(a.account);
  expect(input.params.size).toBe(0);
  const persisted = await db.$queryRaw<
    { audit: string }[]
  >`SELECT jsonb_build_array(r,o,d)::text AS audit FROM connector_reads r
 JOIN assistant_sync_outbox o ON o.feed_id=r.id JOIN connector_deliveries d ON d.operation=o.id WHERE r.id=${a.id}`;
  expect(persisted).toHaveLength(2);
  for (const p of persisted) {
    for (const text of [
      a.trust.secret,
      a.trust.repository,
      d,
      a.row.body,
      a.row.head.sha,
    ])
      expect(p.audit).not.toContain(text);
  }
  expect(await a.push()).toBe(204);
  expect(await sweepNotices()).toBe(0);
  expect(await receipts(a.id)).toHaveLength(1);
  expect(await status(a.id)).toMatchObject({ received: 1, applied: 1 });
});
it.each(["stale", "conflict", "repository", "gone"])(
  "GitHub periodic repair rejects %s GET and retains last proof without repeating effects",
  async (kind) => {
    const a = await pullSource();
    const old = {
      ...a.row,
      updated_at: new Date(Date.parse(a.row.updated_at) - 1000).toISOString(),
    };
    const wrong = {
      ...a.row,
      base: { repo: { id: 99, full_name: a.trust.repository } },
    };
    const conflict = { ...a.row, head: { sha: "d".repeat(40) } };
    a.read
      .mockResolvedValueOnce(Response.json(a.row))
      .mockResolvedValueOnce(
        kind === "gone"
          ? new Response(null, { status: 410 })
          : Response.json(
              kind === "stale" ? old : kind === "repository" ? wrong : conflict,
            ),
      );
    expect(await sweepNotices()).toBe(1);
    const previous = await status(a.id);
    expect(previous.checkpoint).toMatch(/^[0-9a-f]{64}$/);
    await due(a.id);
    expect(await sweepNotices()).toBe(0);
    expect(await status(a.id)).toEqual({
      ...previous,
      phase: "held",
      reason: "unverified",
    });
    expect(await a.push()).toBe(403);
    expect(await receipts(a.id)).toEqual([]);
  },
);

async function outlook(allowReset = false) {
  const a = await source("outlook", allowReset);
  const clientState = randomBytes(32).toString("base64url");
  const trust = {
    endpoint: "https://outlook.invalid/api/webhooks/outlook",
    expires: Date.now() + 48 * 3600000,
    tenantId: randomUUID(),
    subscriptionId: randomUUID(),
    userId: randomUUID(),
    folderId: "folder_a",
    messageId: "target_a",
    clientStateHash: noticeHash("graph.client-state/v1", clientState),
    folderDelta: true as const,
  };
  const install = () => installGraph({ ...a, trust });
  const h = install();
  const id = await register(h);
  const member = (n: string, rev = n) => ({
    id: n,
    subscriptionId: trust.subscriptionId,
    tenantId: trust.tenantId,
    clientState,
    subscriptionExpirationDateTime: new Date(trust.expires).toISOString(),
    changeType: "updated",
    resource: "users/" + trust.userId + "/messages/" + trust.messageId,
    resourceData: {
      id: trust.messageId,
      "@odata.type": "#Microsoft.Graph.Message",
      "@odata.etag": 'W/"' + rev + '"',
    },
  });
  const push = async (...value: unknown[]) =>
    (
      await graphPost(
        new NextRequest(trust.endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ value }),
        }),
      )
    ).status;
  const path =
    "users/" +
    trust.userId +
    "/mailFolders/" +
    trust.folderId +
    "/messages/delta";
  const base = "https://graph.microsoft.com/v1.0/" + path;
  const next = base + "?$skiptoken=opaque%2B2";
  const delta = base + "?$deltatoken=cursor%2Fnew";
  const row = { id: trust.messageId, changeKey: "limited_rev_1" };
  const final = (value: unknown[] = []) =>
    Response.json({ value, "@odata.deltaLink": delta });
  return {
    ...a,
    trust,
    member,
    id,
    push,
    path,
    next,
    delta,
    row,
    final,
    install,
    close: () => h.close(),
  };
}
it("Graph verifies each clientState, tenant and subscription before account lookup and deduplicates split/combined batches atomically", async () => {
  const a = await outlook();
  const first = a.member("one"),
    second = a.member("two");
  f.connected.mockClear();
  for (const patch of [
    { tenantId: randomUUID() },
    { subscriptionId: randomUUID() },
    { clientState: randomBytes(32).toString("base64url") },
    { lifecycleEvent: "missed" },
    { resource: "users/unrelated/messages/target_a" },
  ]) {
    expect(await a.push(first, { ...second, ...patch })).toBe(401);
  }
  expect(f.connected).not.toHaveBeenCalled();
  expect(await receipts(a.id)).toEqual([]);
  expect(await a.push(first, second)).toBe(204);
  expect(await a.push(first)).toBe(204);
  expect(await a.push(a.member("other", "one"), second)).toBe(204);
  expect(await a.push(a.member("new"), a.member("one", "different"))).toBe(409);
  expect(await status(a.id)).toMatchObject({ received: 2, applied: 0 });
  expect(await receipts(a.id)).toHaveLength(2);
  a.read
    .mockResolvedValueOnce(
      Response.json({ value: [a.row], "@odata.nextLink": a.next }),
    )
    .mockResolvedValueOnce(a.final());
  expect(await sweepNotices()).toBe(1);
  expect(await status(a.id)).toMatchObject({
    page: a.next,
    position: null,
    checkpoint: null,
    applied: 0,
  });
  a.close();
  expect(await register(a.install())).toBe(a.id);
  expect(await sweepNotices()).toBe(1);
  expect(a.read.mock.calls.map(([q]) => q.path)).toEqual([a.path, a.next]);
  expect(Object.fromEntries(a.read.mock.calls[0]![0].params)).toEqual({
    $select: "id,changeKey",
  });
  expect(a.read.mock.calls[1]![0].params.size).toBe(0);
  expect(await status(a.id)).toMatchObject({
    page: null,
    position: a.delta,
    applied: 2,
  });
  const records = await receipts(a.id);
  expect(records[0]?.feed_proof).toMatch(/^[0-9a-f]{64}$/);
  expect(records[0]).toEqual(records[1]);
  expect(JSON.stringify(records)).not.toContain(first.clientState);
});
it.each([true, false])(
  "Graph 410 ignores reset links and enforces original folder scope, rebaseline %s",
  async (allow) => {
    const a = await outlook(allow);
    a.read
      .mockResolvedValueOnce(a.final([a.row]))
      .mockResolvedValueOnce(
        new Response(null, {
          status: 410,
          headers: { location: "https://untrusted.invalid" },
        }),
      )
      .mockResolvedValueOnce(a.final());
    expect(await sweepNotices()).toBe(1);
    expect(await a.push(a.member("notice"))).toBe(204);
    expect(await sweepNotices()).toBe(0);
    expect(await status(a.id)).toMatchObject({
      position: null,
      page: null,
      checkpoint: null,
      applied: 0,
    });
    expect(await sweepNotices()).toBe(allow ? 1 : 0);
    expect(a.read.mock.calls.map(([q]) => q.path)).toEqual(
      allow ? [a.path, a.delta, a.path] : [a.path, a.delta],
    );
    expect((await status(a.id)).applied).toBe(allow ? 1 : 0);
  },
);
it.each(["wrong-path", "tombstone", "conflict", "reconnect"])(
  "Graph %s between pages yields no new cursor or receipt",
  async (fault) => {
    const a = await outlook(true);
    expect(await a.push(a.member("event"))).toBe(204);
    a.read
      .mockResolvedValueOnce(
        Response.json({ value: [a.row], "@odata.nextLink": a.next }),
      )
      .mockImplementationOnce(async () => {
        if (fault === "wrong-path")
          return Response.json({
            value: [],
            "@odata.deltaLink": a.delta.replace("folder_a", "another"),
          });
        if (fault === "conflict")
          return a.final([{ ...a.row, changeKey: "conflict" }]);
        if (fault === "tombstone")
          return a.final([
            { id: a.trust.messageId, "@removed": { reason: "deleted" } },
          ]);
        await db.$executeRaw`UPDATE corsair_accounts SET updated_at=updated_at WHERE id=${a.account}`;
        return a.final();
      });
    expect(await sweepNotices()).toBe(1);
    expect(await sweepNotices()).toBe(0);
    expect(await sweepNotices()).toBe(0);
    expect(await status(a.id)).toMatchObject({
      position: null,
      applied: 0,
      checkpoint: null,
      phase: fault === "reconnect" ? "revoked" : "held",
    });
    expect((await receipts(a.id))[0]?.feed_proof).toBeNull();
    expect(await a.push(a.member("late"))).toBe(403);
  },
);

// The larger run is opt-in on its own *_load database only.
it("Calendar wave load verifies one authorized read per owner after a lost wake and delivery replay", async () => {
  const size = f.load ? 100 : 3;
  const per = f.load ? 100 : 2;
  const count = size * per;
  const cohort: Awaited<ReturnType<typeof calendar>>[] = [];
  for (let n = 0; n < size; n++) {
    const a = await calendar();
    a.read.mockImplementation(async (input) => {
      if (
        input.accountId !== a.account ||
        input.path !== "calendars/primary/events" ||
        input.params.get("timeMin") !== a.trust.since
      )
        return f.external();
      return end("scan-" + n);
    });
    cohort.push(a);
  }
  function metrics(ms: number[]) {
    ms.sort((x, y) => x - y);
    const p = (f: number) =>
      Number(ms[Math.ceil(ms.length * f) - 1]!.toFixed(2));
    return { n: ms.length, p50: p(0.5), p95: p(0.95), p99: p(0.99) };
  }
  async function deliver(total: number) {
    const ack: number[] = [];
    const started = performance.now();
    let next = 0;
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        while (next < total) {
          const i = next++;
          const began = performance.now();
          const code = await cohort[i % size]!.post(String(1000 + i));
          ack.push(performance.now() - began);
          if (code !== 204) throw Error("Unexpected ack " + code);
        }
      }),
    );
    return {
      ms: metrics(ack),
      perSecond: Math.round((total * 1000) / (performance.now() - started)),
    };
  }
  const cpu = process.cpuUsage();
  const intake = await deliver(count);
  for (const a of cohort) a.close();
  for (const a of cohort) expect(await register(a.install())).toBe(a.id);
  const drain = performance.now();
  const wave: number[] = [];
  for (let i = 0; i < size; i += 4) {
    const tick = performance.now();
    expect(await sweepNotices()).toBe(Math.min(4, size - i));
    wave.push(performance.now() - tick);
  }
  const drainMs = Math.round(performance.now() - drain);
  const elapsed = process.cpuUsage(cpu);
  const clock = vi
    .spyOn(Date, "now")
    .mockReturnValue(Date.now() + 26 * 3600000);
  let replay;
  try {
    replay = await deliver(size * 2);
  } finally {
    clock.mockRestore();
  }
  expect(await sweepNotices()).toBe(0);
  const ids = cohort.map((a) => a.id);
  const rows = await db.$queryRaw<
    {
      account_id: string;
      position: string;
      age: number;
      state: string;
      feed_proof: string | null;
    }[]
  >`SELECT o.account_id,r.position,
 (extract(epoch FROM o.applied_at-o.created_at)*1000)::float8 AS age,o.state,o.feed_proof
 FROM assistant_sync_outbox o JOIN connector_reads r ON o.feed_id=r.id JOIN connector_deliveries d ON d.operation=o.id
 WHERE r.id=ANY(${ids}::text[])`;
  expect(rows).toHaveLength(count);
  const expected = new Map<string, string>(
    cohort.map((a, i) => [a.account, "scan-" + i]),
  );
  const wrong = rows.filter(
    (r) =>
      expected.get(r.account_id) !== r.position ||
      r.state !== "feed_checked" ||
      !r.feed_proof ||
      !(r.age >= 0),
  );
  expect(wrong.length).toBe(0);
  for (const a of cohort) expect(a.read).toHaveBeenCalledOnce();
  const notifications = await db.assistantEvent.count({
    where: { task: { userId: { in: cohort.map((a) => a.owner) } } },
  });
  expect(notifications).toBe(0);
  if (f.load)
    console.info(
      "CALENDAR_LOAD",
      JSON.stringify({
        count,
        accounts: size,
        intake,
        concurrency: 6,
        queueMs: metrics(rows.map((r) => r.age)),
        sweepMs: metrics(wave),
        drainMs,
        replay,
        reads: size,
        wrong: wrong.length,
        notifications,
        external: f.external.mock.calls.length,
        nodeCpuMs: Math.round((elapsed.user + elapsed.system) / 1000),
      }),
    );
});

it("Calendar pending channel survives early sync and binds only a verified response with original consent", async () => {
  const a = await source("googlecalendar");
  const token = randomBytes(32).toString("base64url");
  const trust = {
    endpoint: "https://early.invalid/api/webhooks/calendar",
    expires: Date.now() + 3600000,
    channel: randomUUID(),
    tokenHash: noticeHash("calendar.secret/v1", token),
    target: "abc123",
    calendar: "primary" as const,
    metadataDeltas: true as const,
    since: "2027-01-03T00:00:00Z",
    until: "2027-01-04T00:00:00Z",
  };
  const pending = { ...a, trust };
  await prepareCalendar(pending);
  await prepareCalendar(pending);
  const response = { ...trust, resource: randomUUID() };
  const headers = {
    "x-goog-channel-id": trust.channel,
    "x-goog-channel-token": token,
    "x-goog-resource-id": response.resource,
    "x-goog-resource-uri":
      "https://www.googleapis.com/calendar/v3/calendars/primary/events",
    "x-goog-resource-state": "sync",
    "x-goog-message-number": "1",
  };
  const push = async (resource = response.resource) =>
    (
      await POST(
        new NextRequest(trust.endpoint, {
          method: "POST",
          headers: { ...headers, "x-goog-resource-id": resource },
        }),
      )
    ).status;
  f.connected.mockClear();
  expect(await push()).toBe(503);
  expect(f.connected).not.toHaveBeenCalled();
  expect(await sweepNotices()).toBe(0);
  const wrong = installCalendar({
    ...a,
    trust: { ...response, target: "abc666" },
  });
  close.push(() => wrong.close());
  await expect(bindRead(wrong.reader)).rejects.toThrow();
  wrong.close();
  const h = installCalendar({ ...a, trust: response });
  close.push(() => h.close());
  expect(await push()).toBe(403);
  expect(await sweepNotices()).toBe(0);
  expect(a.read).not.toHaveBeenCalled();
  await bindRead(h.reader);
  expect(await push(randomUUID())).toBe(401);
  expect(await push()).toBe(204);
  a.read.mockResolvedValueOnce(end());
  expect(await sweepNotices()).toBe(1);
  expect(await push()).toBe(204);
  expect(await sweepNotices()).toBe(0);
  expect(a.read).toHaveBeenCalledOnce();
  expect(await abandonCalendar(pending)).toBe(0);
});
it("Renewal overlap cannot start two readers or replay the retired channel", async () => {
  const a = await calendar();
  const next = {
    ...a.trust,
    channel: randomUUID(),
    endpoint: "https://new.invalid/api/webhooks/calendar",
    tokenHash: noticeHash(randomUUID()),
  };
  await prepareCalendar({ ...a, trust: next });
  const h = installCalendar({ ...a, trust: next });
  close.push(() => h.close());
  await expect(bindRead(h.reader)).rejects.toThrow();
  expect(await a.post("1147")).toBe(204);
  a.read.mockResolvedValueOnce(end("old"));
  expect(await sweepNotices()).toBe(1);
  expect(await revokeRead(a.owner, a.id)).toBe(1);
  await bindRead(h.reader);
  expect(await a.post("1148")).toBe(403);
  a.read.mockResolvedValueOnce(end("new"));
  expect(await sweepNotices()).toBe(1);
  expect(await status(h.reader.id)).toMatchObject({
    position: "new",
    applied: 0,
    received: 0,
  });
  expect(await receipts(h.reader.id)).toHaveLength(0);
  expect(a.read.mock.calls[1]![0].params.has("syncToken")).toBe(false);
});
it("An abandoned Calendar registration can never bind a late response", async () => {
  const a = await calendar();
  const trust = {
    ...a.trust,
    endpoint: "https://abandoned.invalid/api/webhooks/calendar",
    channel: randomUUID(),
    tokenHash: noticeHash(randomUUID()),
  };
  await prepareCalendar({ ...a, trust });
  expect(await abandonCalendar({ ...a, trust })).toBe(1);
  await revokeRead(a.owner, a.id);
  await expect(prepareCalendar({ ...a, trust })).rejects.toThrow();
  await expect(register(installCalendar({ ...a, trust }))).rejects.toThrow();
});
it("Calendar 410 with revoked ACL before the rebaseline cannot run a second scan", async () => {
  const a = await calendar(true);
  a.read
    .mockResolvedValueOnce(end())
    .mockResolvedValueOnce(new Response(null, { status: 410 }));
  expect(await sweepNotices()).toBe(1);
  expect(await a.post()).toBe(204);
  expect(await sweepNotices()).toBe(0);
  expect((await status(a.id)).reason).toBe("rebaseline");
  await db.$executeRaw`UPDATE corsair_accounts SET updated_at=updated_at WHERE id=${a.account}`;
  expect(await sweepNotices()).toBe(0);
  expect(await status(a.id)).toMatchObject({
    phase: "revoked",
    position: null,
    applied: 0,
  });
  expect(a.read).toHaveBeenCalledTimes(2);
});
it("GitHub outage before receipt recovers only current PR state; explicit same-ID delivery after lost ACK is idempotent", async () => {
  const a = await pullSource(),
    guid = randomUUID();
  a.read.mockResolvedValueOnce(Response.json(a.row));
  expect(await sweepNotices()).toBe(1);
  const prior = (await status(a.id)).checkpoint;
  const row = {
    ...a.row,
    updated_at: new Date().toISOString(),
    head: { sha: "d".repeat(40) },
  };
  const event = { pull_request: row };
  vi.stubEnv("HEDWIGS_SIGNED_EVENTS", "0");
  try {
    expect(await a.push(event, guid)).toBe(503);
  } finally {
    vi.stubEnv("HEDWIGS_SIGNED_EVENTS", "1");
  }
  expect(await receipts(a.id)).toHaveLength(0);
  a.read.mockResolvedValueOnce(Response.json(row));
  await due(a.id);
  expect(await sweepNotices()).toBe(1);
  expect((await status(a.id)).checkpoint).not.toBe(prior);
  expect(await receipts(a.id)).toHaveLength(0);
  expect(await a.push(event, guid)).toBe(204);
  expect(await a.push(event, guid)).toBe(204);
  a.read.mockResolvedValueOnce(Response.json(row));
  expect(await sweepNotices()).toBe(1);
  expect(await a.push(event, guid)).toBe(204);
  expect(await sweepNotices()).toBe(0);
  expect(await receipts(a.id)).toHaveLength(1);
  expect(a.read).toHaveBeenCalledTimes(3);
});
it("Graph missed lifecycle batches coalesce a quiet folder delta, never accept the validation challenge as authority", async () => {
  const a = await outlook();
  const {
    subscriptionId,
    subscriptionExpirationDateTime,
    tenantId,
    clientState,
  } = a.member("example");
  const gap = {
    subscriptionId,
    subscriptionExpirationDateTime,
    tenantId,
    clientState,
    lifecycleEvent: "missed",
  };
  a.read.mockResolvedValueOnce(a.final());
  expect(await sweepNotices()).toBe(1);
  f.connected.mockClear();
  const challenge = await graphPost(
    new NextRequest(a.trust.endpoint + "?validationToken=fixture", {
      method: "POST",
    }),
  );
  expect(challenge.status).toBe(401);
  expect(await challenge.text()).toBe("");
  expect(await a.push(gap, { ...gap, tenantId: randomUUID() })).toBe(401);
  expect(await a.push(gap, a.member("n"))).toBe(401);
  expect(
    await a.push({
      ...gap,
      clientState: randomBytes(32).toString("base64url"),
    }),
  ).toBe(401);
  expect(
    await a.push({ ...gap, lifecycleEvent: "reauthorizationRequired" }),
  ).toBe(401);
  expect(f.connected).not.toHaveBeenCalled();
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now());
  try {
    expect(await a.push(gap, gap)).toBe(204);
    expect(await a.push(gap)).toBe(204);
    a.read.mockResolvedValueOnce(a.final([a.row]));
    expect(await sweepNotices()).toBe(1);
    expect(await a.push(gap)).toBe(204);
    expect(await sweepNotices()).toBe(0);
  } finally {
    clock.mockRestore();
  }
  expect(await status(a.id)).toMatchObject({ received: 1, applied: 1 });
  expect(a.read.mock.calls[1]![0].path).toBe(a.delta);
  expect(
    await db.assistantEvent.count({ where: { task: { userId: a.owner } } }),
  ).toBe(0);
});
it("Graph conflicting ETags on separate pages hold the cursor even with identical changeKey", async () => {
  const a = await outlook();
  await a.push(a.member("n"));
  a.read
    .mockResolvedValueOnce(
      Response.json({
        value: [{ ...a.row, "@odata.etag": 'W/"v1"' }],
        "@odata.nextLink": a.next,
      }),
    )
    .mockResolvedValueOnce(a.final([{ ...a.row, "@odata.etag": 'W/"v2"' }]));
  expect(await sweepNotices()).toBe(1);
  expect(await sweepNotices()).toBe(0);
  expect(await status(a.id)).toMatchObject({
    phase: "held",
    applied: 0,
    position: null,
  });
});

it("serializes concurrent conflicting Calendar delivery content and rolls back a receipt failure with its ordinal", async () => {
  const a = await calendar();
  const send = (changed: boolean) =>
    a.post("75", changed ? { "x-goog-resource-state": "not_exists" } : {});
  const result = await Promise.all([
    send(false),
    send(true),
    send(true),
    send(false),
  ]);
  expect(result.sort()).toEqual([204, 204, 409, 409]);
  expect(await receipts(a.id)).toHaveLength(1);
  await db.$executeRawUnsafe(
    `CREATE FUNCTION synthetic_fail_delivery() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic'; END $$`,
  );
  try {
    await db.$executeRawUnsafe(
      "CREATE TRIGGER synthetic_failure BEFORE INSERT ON connector_deliveries FOR EACH ROW EXECUTE FUNCTION synthetic_fail_delivery()",
    );
    expect(await a.post("76")).toBe(503);
    expect(await receipts(a.id)).toHaveLength(1);
    expect(await status(a.id)).toMatchObject({ received: 1, applied: 0 });
  } finally {
    await db.$executeRawUnsafe(
      "DROP FUNCTION synthetic_fail_delivery() CASCADE",
    );
  }
  expect(await a.post("76")).toBe(204);
  expect(await a.post("76")).toBe(204);
  expect(await receipts(a.id)).toHaveLength(2);
  expect(await status(a.id)).toMatchObject({ received: 2, applied: 0 });
});
