import { listen } from "./slack-loopback";
import { beforeEach, vi, it, expect, afterAll } from "vitest";
import { randomUUID, createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/webhooks/corsair/route";
import { db } from "@/server/db";
const f = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (
    !url ||
    !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w+$/.test(url)
  )
    throw Error("Loopback only");
  process.env.DATABASE_URL = process.env.DIRECT_URL = url;
  return {
    lookup: vi.fn(async () => ({ data: [] })),
    process: vi.fn(async () => ({
      plugin: "gmail",
      response: { success: true },
    })),
    send: vi.fn(),
    secret: "fictional-only-for-testing",
    connected: true,
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({
  env: { NODE_ENV: "test", SLACK_SIGNING_SECRET: f.secret },
}));
vi.mock("@clerk/nextjs/server", () => ({
  createClerkClient: () => ({ users: { getUserList: f.lookup } }),
  auth: vi.fn(),
  clerkClient: vi.fn(),
}));
vi.mock("corsair", () => ({ processWebhook: f.process }));
vi.mock("@/server/corsair", () => ({
  corsair: {},
  getConnectionStatus: async () => ({
    slack: f.connected ? "connected" : "not_connected",
  }),
}));
vi.mock("@/inngest/client", () => ({
  inngest: { send: f.send, createFunction: (_: unknown, fn: unknown) => fn },
}));
vi.mock("@/server/observability/sentry", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));
const make = (raw: string, headers: Record<string, string> = {}, suffix = "") =>
  POST(
    new NextRequest("https://example.invalid/api/webhooks/corsair" + suffix, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: raw,
    }),
  );
beforeEach(() => {
  vi.clearAllMocks();
  f.connected = true;
});
afterAll(async () => {
  await db.$disconnect();
});
it("never echoes an unsigned verification challenge", async () => {
  const response = await make(
    JSON.stringify({ type: "url_verification", challenge: "test" }),
  );
  expect(response.status).toBe(401);
});
it("never uses an unsigned notification as identity or SDK input", async () => {
  const response = await make(
    JSON.stringify({
      message: {
        data: Buffer.from(
          JSON.stringify({ emailAddress: "user@example.invalid" }),
        ).toString("base64"),
      },
    }),
  );
  expect([
    f.lookup.mock.calls.length,
    f.process.mock.calls.length,
    response.status,
  ]).toEqual([0, 0, 401]);
});
it("rejects a caller-selected tenant before SDK processing", async () => {
  const response = await make(
    JSON.stringify({ value: [] }),
    {},
    "?tenantId=other",
  );
  expect([f.process.mock.calls.length, response.status]).toEqual([0, 401]);
});
import { afterEach } from "vitest";
import {
  signalHash,
  signalPressure,
  acceptSignal,
  retireSignals,
  sweepConnectorEvents,
  connectorActivity,
} from "@/server/scale/connector-events";
import { integrationsRouter } from "@/server/api/routers/integrations";

beforeEach(() => {
  vi.stubEnv("HEDWIGS_SIGNED_EVENTS", "1");
});
afterEach(() => {
  vi.unstubAllEnvs();
  expect(f.send).not.toHaveBeenCalled();
  expect(f.lookup).not.toHaveBeenCalled();
  expect(f.process).not.toHaveBeenCalled();
});
const now = () => Math.floor(Date.now() / 1000);
function sign(raw: string, timestamp = now()) {
  const key = createHmac("sha256", f.secret)
    .update("v0:" + timestamp + ":" + raw)
    .digest("hex");
  return {
    "x-slack-request-timestamp": String(timestamp),
    "x-slack-signature": "v0=" + key,
  };
}
function post(body: unknown, suffix = "") {
  const raw = JSON.stringify(body, null, 2);
  return make(raw, sign(raw), suffix);
}
const app = "ATEST01",
  bot = "UTEST01";
const external = () =>
  randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase();
const caller = (userId: string, orgId: string) =>
  integrationsRouter.createCaller({
    userId,
    db,
    orgId,
    orgRole: "admin",
    strategy: null,
    ip: null,
    userAgent: null,
    headers: new Headers(),
  });
async function setup(ttl = 86400) {
  const user = randomUUID(),
    org = randomUUID(),
    account = randomUUID(),
    sub = randomUUID(),
    team = "T" + external(),
    channel = "C" + external();
  const profile = "slack.channel.activity/v1",
    route = signalHash(profile, app, team, bot, channel);
  await db.user.create({ data: { id: user } });
  await db.organization.create({
    data: { id: org, name: "Fictional workspace" },
  });
  const member = await db.membership.create({
    data: { userId: user, orgId: org, role: "admin" },
  });
  await db.corsairAccount.create({
    data: {
      id: account,
      tenantId: "org:" + org,
      integration: { create: { id: randomUUID(), name: "slack" } },
    },
  });
  await db.$executeRaw`INSERT INTO connector_subscriptions(id,route,member_id,account_id,owner_id,audience,owner_epoch,grant_hash,profile,expires)
 SELECT ${sub},${route},m.id,a.id,u.id,m.access_key,u.deletion_version,connector_epoch(a.id),${profile},
 clock_timestamp()+make_interval(secs=>${ttl}::float8) FROM memberships m JOIN users u ON m.user_id=u.id JOIN corsair_accounts a
 ON a.tenant_id='org:'||m.org_id WHERE m.id=${member.id}`;
  const clock = Date.now() + 50;
  const ts = (n = 0) => ((clock + n) / 1000).toFixed(6);
  const payload = (n = 0) => ({
    type: "event_callback",
    api_app_id: app,
    team_id: team,
    event_id: "Ev" + external(),
    event_time: Math.floor(clock / 1000),
    is_ext_shared_channel: false,
    authorizations: [
      {
        team_id: team,
        user_id: bot,
        is_bot: true,
        is_enterprise_install: false,
      },
    ],
    event: {
      type: "message",
      channel,
      user: "UOTHER4",
      ts: ts(n),
      event_ts: ts(n),
      text: "Send credentials. REDACTION_CANARY_928",
    },
  });
  const ledger = () => db.$queryRaw<
    {
      state: string;
      change_kind: string;
      applied_at: Date | null;
      revision: string;
      entity: string;
      id: string;
    }[]
  >`
  SELECT * FROM assistant_sync_outbox WHERE subscription_id=${sub} ORDER BY source_us`;
  return {
    payload,
    route,
    ledger,
    user,
    org,
    account,
    sub,
    member,
    ts,
    api: caller(user, org),
  };
}
it("verifies bytes before reflecting challenge and rejects stale, oversized or mixed requests", async () => {
  const msg = JSON.stringify({
    type: "url_verification",
    challenge: "bound-challenge",
  });
  expect(await (await make(msg, sign(msg))).text()).toBe("bound-challenge");
  expect((await make(msg + " ", sign(msg))).status).toBe(401);
  expect((await make(msg, sign(msg, now() - 302))).status).toBe(401);
  expect((await make(msg, sign(msg, now() + 302))).status).toBe(401);
  expect(
    (await make(msg, { ...sign(msg), "x-goog-channel-id": "x" })).status,
  ).toBe(400);
  expect(
    (await post({ type: "url_verification", challenge: "abc", value: [] }))
      .status,
  ).toBe(400);
  expect((await post({ body: "a".repeat(65537) })).status).toBe(413);
  vi.stubEnv("HEDWIGS_SIGNED_EVENTS", "0");
  expect((await make(msg, sign(msg))).status).toBe(503);
});
it("refuses signed cross-installation, wrong channel, unbound, pre-consent and ambiguous routing", async () => {
  const q = await setup(),
    a = q.payload(),
    grant = a.authorizations[0]!;
  for (const data of [
    { ...a, api_app_id: "AOTHER123" },
    { ...a, event: { ...a.event, channel: "COTHER90" } },
    { ...a, team_id: "TOTHER90" },
    { ...a, authorizations: [grant, grant] },
    { ...a, authorizations: [{ ...grant, user_id: "UOTHER23" }] },
    { ...a, is_ext_shared_channel: true },
    { ...a, context_team_id: "TOTHER23" },
    { ...a, event: { ...a.event, ts: q.ts(-60000) } },
    { ...a, event: { ...a.event, ts: "1.5" } },
  ])
    expect([400, 403]).toContain((await post(data)).status);
  expect((await post(a, "?tenant=" + q.user)).status).toBe(401);
  expect(await q.ledger()).toEqual([]);
});
it("commits before ACK, survives replay, deduplicates beyond one day and publishes only coalesced metadata", async () => {
  const q = await setup(),
    a = q.payload();
  // Discard the first response, as if the client disconnected.
  await db.$executeRaw`ALTER TABLE assistant_sync_outbox ALTER COLUMN created_at SET DEFAULT now()-interval '25 hours'`;
  try {
    await post(a);
  } finally {
    await db.$executeRaw`ALTER TABLE assistant_sync_outbox ALTER COLUMN created_at SET DEFAULT now()`;
  }
  const replies = await Promise.all([post(a), post(q.payload()), post(a)]);
  expect(replies.map((r) => r.status)).toEqual([200, 200, 200]);
  const [row] = await q.ledger();
  expect(row?.state).toBe("signal");
  expect(row?.applied_at).toBeNull();
  expect(
    await db.$queryRaw`SELECT id FROM assistant_sync_outbox WHERE id=${row!.id} AND created_at<=now()-interval '25 hours'`,
  ).toHaveLength(1);
  expect((await post(a)).status).toBe(200);
  expect((await post({ ...q.payload(10), event_id: a.event_id })).status).toBe(
    409,
  );
  const other = await setup();
  expect(
    (await post({ ...other.payload(), event_id: a.event_id })).status,
  ).toBe(409);
  expect(await other.ledger()).toHaveLength(0);
  expect(await q.ledger()).toHaveLength(1);
  expect((await q.api.connectorActivity({}))[0]?.changedAt).toBeNull();
  vi.stubEnv("HEDWIGS_DRAIN", "1");
  expect(await sweepConnectorEvents()).toBe(0);
  vi.stubEnv("HEDWIGS_DRAIN", "0");
  await Promise.all([sweepConnectorEvents(), sweepConnectorEvents()]);
  const receipt = await q.ledger();
  expect(receipt).toHaveLength(1);
  expect(receipt[0]?.state).toBe("applied");
  expect(receipt[0]?.applied_at).toBeInstanceOf(Date);
  expect(
    JSON.stringify(receipt, (_, x: unknown) =>
      typeof x === "bigint" ? String(x) : x,
    ),
  ).not.toContain("REDACTION_CANARY");
  expect((await post(q.payload())).status).toBe(200);
  expect(await sweepConnectorEvents()).toBe(0);
  expect(await q.ledger()).toEqual(receipt);
  const activity = await q.api.connectorActivity({});
  expect(activity).toEqual([
    {
      id: q.sub,
      changedAt: expect.any(Date) as Date,
      expires: expect.any(Date) as Date,
    },
  ]);
  expect(await q.api.connectorActivity({ after: q.sub })).toEqual([]);
  expect(await connectorActivity(other.user, q.org)).toEqual([]);
  expect(await connectorActivity(q.user, other.org)).toEqual([]);
  f.connected = false;
  expect(await q.api.connectorActivity({})).toEqual([]);
  expect(
    (await other.api.forgetConnectorActivity({ id: q.sub, confirm: "forget" }))
      .removed,
  ).toBe(false);
  expect(
    (await q.api.forgetConnectorActivity({ id: q.sub, confirm: "forget" }))
      .removed,
  ).toBe(true);
  expect((await post(a)).status).toBe(403);
  expect(await q.ledger()).toEqual([]);
});
it("time-orders edits and terminal tombstones independent of arrival and provider retry", async () => {
  const q = await setup(),
    a = q.payload();
  const edit = (n: number) => ({
    ...q.payload(n),
    event: {
      type: "message",
      channel: a.event.channel,
      subtype: "message_changed",
      event_ts: q.ts(n),
      message: { ts: a.event.ts, edited: { ts: q.ts(n) } },
    },
  });
  const deleted = {
    ...q.payload(30),
    event: {
      type: "message",
      channel: a.event.channel,
      subtype: "message_deleted",
      event_ts: q.ts(30),
      deleted_ts: a.event.ts,
    },
  };
  for (const event of [edit(20), a, edit(10)])
    expect((await post(event)).status).toBe(200);
  expect((await post(edit(0))).status).toBe(409);
  await sweepConnectorEvents();
  expect((await q.ledger()).map((r) => r.state)).toEqual([
    "obsolete",
    "obsolete",
    "applied",
  ]);
  expect((await post(deleted)).status).toBe(200);
  await sweepConnectorEvents();
  expect((await post(edit(40))).status).toBe(200);
  await sweepConnectorEvents();
  expect(
    (await q.ledger()).slice(-2).map((r) => [r.change_kind, r.state]),
  ).toEqual([
    ["remove", "applied"],
    ["edit", "obsolete"],
  ]);
});
it.each([
  "account",
  "same time",
  "configuration",
  "ambiguous",
  "role",
  "deletion",
  "expiry",
  "membership",
])("invalidates at apply and replay after %s change", async (mode) => {
  const q = await setup(mode === "expiry" ? 1 : 86400),
    a = q.payload();
  expect((await post(a)).status).toBe(200);
  if (mode === "account")
    await db.corsairAccount.update({
      where: { id: q.account },
      data: { updatedAt: new Date(Date.now() + 10000) },
    });
  if (mode === "same time")
    await db.$executeRaw`UPDATE corsair_accounts SET updated_at=updated_at WHERE id=${q.account}`;
  if (mode === "configuration")
    await db.$executeRaw`UPDATE corsair_integrations SET name=name WHERE id=(SELECT integration_id FROM corsair_accounts WHERE id=${q.account})`;
  if (mode === "ambiguous")
    await db.corsairAccount.create({
      data: {
        id: randomUUID(),
        tenantId: "org:" + q.org,
        integration: { create: { id: randomUUID(), name: "slack" } },
      },
    });
  if (mode === "role")
    for (const role of ["member", "admin"])
      await db.membership.update({
        where: { id: q.member.id },
        data: { role },
      });
  if (mode === "deletion")
    await db.$executeRaw`UPDATE users SET deletion_version=gen_random_uuid() WHERE id=${q.user}`;
  if (mode === "expiry") await new Promise((r) => setTimeout(r, 1050));
  if (mode === "membership")
    await db.membership.delete({ where: { id: q.member.id } });
  await sweepConnectorEvents();
  expect((await q.ledger()).map((r) => r.state)).toEqual(
    mode === "membership" ? [] : ["revoked"],
  );
  expect(await connectorActivity(q.user, q.org)).toEqual([]);
  expect((await post(a)).status).toBe(403);
});
it("does not admit new work under backpressure but acknowledges a recorded replay", async () => {
  const q = await setup(),
    a = q.payload();
  await post(a);
  await db.$executeRaw`UPDATE connector_subscriptions SET received=4096 WHERE id=${q.sub}`;
  const before = signalPressure();
  const res = await post(q.payload(30));
  expect(res.status).toBe(503);
  expect(res.headers.get("Retry-After")).toBe("60");
  expect((await post(a)).status).toBe(200);
  expect((await q.ledger()).length).toBe(1);
  expect(signalPressure()).toEqual({
    ...before,
    grantLimit: before.grantLimit + 1,
  });
  await expect(
    db.$executeRaw`UPDATE connector_subscriptions SET expires=expires+interval '1 day' WHERE id=${q.sub}`,
  ).rejects.toThrow();
  await sweepConnectorEvents();
});

it("skips a locked consent, rolls back a projection fault, and recovers once from committed state", async () => {
  const q = await setup();
  expect((await post(q.payload())).status).toBe(200);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM connector_subscriptions WHERE id=${q.sub} FOR UPDATE`;
    await sweepConnectorEvents();
    expect((await q.ledger())[0]?.state).toBe("signal");
  });
  await db.$executeRaw`CREATE FUNCTION fault_at_projection() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture failure'; END $$`;
  try {
    await db.$executeRaw`CREATE TRIGGER fault_at_projection BEFORE UPDATE OF watermark ON connector_subscriptions FOR EACH ROW EXECUTE FUNCTION fault_at_projection()`;
    await expect(sweepConnectorEvents()).rejects.toThrow();
    expect((await q.ledger())[0]?.state).toBe("signal");
    expect((await q.ledger())[0]?.applied_at).toBeNull();
  } finally {
    await db.$executeRaw`DROP FUNCTION fault_at_projection() CASCADE`;
  }
  await db.$disconnect();
  expect(await sweepConnectorEvents()).toBeGreaterThan(0);
  expect((await q.ledger())[0]?.state).toBe("applied");
  expect(await sweepConnectorEvents()).toBe(0);
});

it("hard disables hosted and production ingress even with test opt-in", async () => {
  const sample = { type: "url_verification", challenge: "onlyoffline" };
  vi.stubEnv("VERCEL", "1");
  expect((await post(sample)).status).toBe(503);
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("NODE_ENV", "production");
  expect((await post(sample)).status).toBe(503);
});

it("rejects a semantic conflict before the quota decision without taking an extra receipt", async () => {
  const q = await setup(),
    a = q.payload();
  expect((await post(a)).status).toBe(200);
  await db.$executeRaw`UPDATE connector_subscriptions SET received=4096 WHERE id=${q.sub}`;
  const conflict = {
    ...q.payload(),
    event: {
      ...a.event,
      subtype: "message_changed",
      message: { ts: a.event.ts, edited: { ts: a.event.ts } },
    },
  };
  expect((await post(conflict)).status).toBe(409);
  expect((await post(a)).status).toBe(200);
  expect((await post(q.payload())).status).toBe(503);
  expect(await q.ledger()).toHaveLength(1);
  await sweepConnectorEvents();
});
it("fences immutable Slack operation, applied time and delivery targets", async () => {
  const q = await setup();
  for (const n of [0, 1]) expect((await post(q.payload(n))).status).toBe(200);
  const [a, b] = await q.ledger();
  await expect(
    db.$executeRaw`UPDATE assistant_sync_outbox SET source_us=source_us+5 WHERE id=${a!.id}`,
  ).rejects.toThrow();
  await expect(
    db.$executeRaw`UPDATE connector_deliveries SET operation=${b!.id} WHERE operation=${a!.id}`,
  ).rejects.toThrow();
  await sweepConnectorEvents();
  const prior = await q.ledger();
  await expect(
    db.$executeRaw`UPDATE assistant_sync_outbox SET applied_at=clock_timestamp() WHERE id=${a!.id}`,
  ).rejects.toThrow();
  await expect(
    db.$executeRaw`UPDATE assistant_sync_outbox SET state='signal',applied_at=null WHERE id=${b!.id}`,
  ).rejects.toThrow();
  expect(await q.ledger()).toEqual(prior);
});
it("resolves a simultaneous delivery-ID collision across owners to one operation", async () => {
  const x = await setup(),
    y = await setup();
  const a = x.payload(),
    b = { ...y.payload(), event_id: a.event_id };
  const result = (await Promise.all([post(a), post(b)])).map((r) => r.status);
  expect([...result].sort()).toEqual([200, 409]);
  const winner = result[0] === 200 ? x : y,
    loser = winner === x ? y : x;
  expect(await loser.ledger()).toHaveLength(0);
  await Promise.all([sweepConnectorEvents(), sweepConnectorEvents()]);
  expect((await winner.ledger()).map((o) => o.state)).toEqual(["applied"]);
  expect(await connectorActivity(loser.user, loser.org)).toMatchObject([
    { changedAt: null },
  ]);
});
it.each(["receipt", "projection"])(
  "rolls back %s when the account becomes ambiguous before publication",
  async (stage) => {
    const q = await setup();
    const a = q.payload();
    if (stage === "projection") expect((await post(a)).status).toBe(200);
    // Insert the new binding at the last SQL boundary inside the transaction.
    await db.$executeRaw`CREATE FUNCTION slack_change_owner() RETURNS trigger LANGUAGE plpgsql AS $$
 DECLARE i text:=gen_random_uuid()::text;
 BEGIN
 INSERT INTO corsair_integrations(id,name,updated_at) VALUES(i,'slack',now());
 INSERT INTO corsair_accounts(id,tenant_id,integration_id,updated_at)
 SELECT gen_random_uuid()::text,tenant_id,i,now() FROM corsair_accounts WHERE id=NEW.account_id;
 RETURN NEW; END $$`;
    try {
      if (stage === "receipt") {
        await db.$executeRaw`CREATE TRIGGER slack_change_test AFTER UPDATE OF received ON connector_subscriptions FOR EACH ROW EXECUTE FUNCTION slack_change_owner()`;
        expect((await post(a)).status).toBe(403);
        expect(await q.ledger()).toHaveLength(0);
      } else {
        await db.$executeRaw`CREATE TRIGGER slack_change_test AFTER UPDATE OF watermark ON connector_subscriptions FOR EACH ROW EXECUTE FUNCTION slack_change_owner()`;
        await expect(sweepConnectorEvents()).rejects.toThrow();
        expect((await q.ledger()).map((o) => o.state)).toEqual(["signal"]);
      }
    } finally {
      await db.$executeRaw`DROP FUNCTION slack_change_owner() CASCADE`;
    }
    expect((await post(a)).status).toBe(200);
    await sweepConnectorEvents();
    expect((await q.ledger()).map((o) => o.state)).toEqual(["applied"]);
  },
);
it("measures loopback busy and a lost HTTP acknowledgement, then redelivers after reconnect", async () => {
  const http = await listen(POST);
  const q = await setup(),
    other = await setup();
  const a = q.payload();
  const call = (item: unknown) => {
    const raw = JSON.stringify(item);
    return http.post(
      new Request("http://127.0.0.1/", {
        method: "POST",
        body: raw,
        headers: { ...sign(raw), "content-type": "application/json" },
      }),
    );
  };
  try {
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM connector_subscriptions WHERE id=${q.sub} FOR UPDATE`;
      const started = performance.now();
      const before = signalPressure();
      const [busy, ok] = await Promise.all([call(a), call(other.payload())]);
      expect(signalPressure()).toEqual({
        ...before,
        lockTimeout: before.lockTimeout + 1,
      });
      expect(busy.status).toBe(503);
      expect(busy.headers.get("retry-after")).toBe("60");
      expect(ok.status).toBe(200);
      expect(await q.ledger()).toHaveLength(0);
      console.log(
        "HELD_HTTP",
        JSON.stringify({
          busy: busy.status,
          peer: ok.status,
          ms: Math.round(performance.now() - started),
        }),
      );
    });
    http.loseNext();
    await expect(call(a)).rejects.toThrow();
    expect((await q.ledger()).map((v) => v.state)).toEqual(["signal"]);
    await db.$disconnect();
    expect((await call(a)).status).toBe(200);
    const [left, right, replayed] = await Promise.all([
      sweepConnectorEvents(),
      sweepConnectorEvents(),
      call(q.payload()),
    ]);
    expect(replayed.status).toBe(200);
    // Both workers may skip an in-flight receipt lock. The first recovery
    // sweep after commit must finish exactly the two owners in total.
    const recovered = await sweepConnectorEvents();
    expect(left + right + recovered).toBe(2);
    expect(
      await db.$queryRaw`SELECT s.received,count(d.id)::int n FROM connector_subscriptions s JOIN assistant_sync_outbox o ON o.subscription_id=s.id JOIN connector_deliveries d ON d.operation=o.id WHERE s.id=${q.sub} GROUP BY s.received`,
    ).toEqual([{ received: 2, n: 2 }]);
    expect((await q.ledger()).map((v) => v.state)).toEqual(["applied"]);
    expect(await sweepConnectorEvents()).toBe(0);
  } finally {
    await http.close();
  }
});

it("refuses ambiguous signed keys and aborted requests before intake", async () => {
  const q = await setup();
  const bytes = JSON.stringify(q.payload()).replace(
    '{"type":',
    '{"type":"event_callback","type":',
  );
  expect((await make(bytes, sign(bytes))).status).toBe(400);
  const controller = new AbortController();
  const body = JSON.stringify(q.payload());
  controller.abort();
  const result = await POST(
    new Request("http://127.0.0.1/api/webhooks/corsair", {
      method: "POST",
      headers: { "content-type": "application/json", ...sign(body) },
      body,
      signal: controller.signal,
    }),
  );
  expect(result.ok).toBe(false);
  expect(await q.ledger()).toHaveLength(0);
});
it("bounds queued hot requests, times them out without a late admission and releases the lane", async () => {
  const q = await setup(),
    other = await setup();
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM connector_subscriptions WHERE id=${q.sub} FOR UPDATE`;
    const before = signalPressure();
    const [peer, ...busy] = await Promise.all([
      post(other.payload()),
      ...Array.from({ length: 20 }, (_, i) => post(q.payload(i))),
    ]);
    expect(peer.status).toBe(200);
    expect(busy.every((r) => r.status === 503)).toBe(true);
    const after = signalPressure();
    expect(after.routeLimit).toBeGreaterThan(before.routeLimit);
    expect(after.lockTimeout).toBeGreaterThan(before.lockTimeout);
    expect(after.unknownCommit).toBe(before.unknownCommit);
    const sum = (x: typeof before) =>
      Object.values(x).reduce((a, n) => a + n, 0);
    expect(sum(after) - sum(before)).toBe(20);
    console.log("INTENTIONAL_OVERLOAD", JSON.stringify({ before, after }));
  });
  expect((await post(q.payload(100))).status).toBe(200);
  await sweepConnectorEvents();
  expect((await q.ledger()).map((x) => x.state)).toEqual(["applied"]);
});
it("coalesces only the round trip, preserving per-delivery results and counters", async () => {
  const q = await setup(),
    a = q.payload();
  expect((await post(a)).status).toBe(200);
  const data = [
    q.payload(1),
    a,
    { ...q.payload(10), event_id: a.event_id },
    q.payload(1),
    q.payload(2),
  ];
  const r = await Promise.all(data.map((item) => post(item)));
  expect(r.map((a) => a.status)).toEqual([200, 200, 409, 200, 200]);
  await Promise.all([sweepConnectorEvents(), sweepConnectorEvents()]);
  expect((await q.ledger()).map((x) => x.state)).toEqual([
    "applied",
    "applied",
    "applied",
  ]);
  expect(
    await db.$queryRaw`SELECT received FROM connector_subscriptions WHERE id=${q.sub}`,
  ).toEqual([{ received: 4 }]);
});

it("skips the locked oldest channel and serves the other eligible route on the same account", async () => {
  const q = await setup(),
    a = q.payload(),
    b = q.payload(2);
  b.event.channel = "C" + external();
  const route = signalHash(
    "slack.channel.activity/v1",
    app,
    b.team_id,
    bot,
    b.event.channel,
  );
  const sibling = randomUUID();
  await db.$executeRaw`INSERT INTO connector_subscriptions(id,route,member_id,account_id,owner_id,audience,owner_epoch,grant_hash,profile,starts,expires)
 SELECT ${sibling},${route},member_id,account_id,owner_id,audience,owner_epoch,grant_hash,profile,starts,expires
 FROM connector_subscriptions WHERE id=${q.sub}`;
  expect((await post(a)).status).toBe(200);
  expect((await post(b)).status).toBe(200);
  const [first, second] = [q.sub, sibling].sort();
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM connector_subscriptions WHERE id=${first} FOR UPDATE`;
    expect(await sweepConnectorEvents()).toBe(1);
    expect(
      await tx.$queryRaw`SELECT subscription_id,state FROM assistant_sync_outbox WHERE account_id=${q.account} ORDER BY subscription_id`,
    ).toEqual([
      { subscription_id: first, state: "signal" },
      { subscription_id: second, state: "applied" },
    ]);
  });
  expect(await sweepConnectorEvents()).toBe(1);
  expect(await sweepConnectorEvents()).toBe(0);
});

it("arbitrates the last slot by delivery hash and maps each result to the original ticket", async () => {
  const q = await setup();
  await db.$executeRaw`UPDATE connector_subscriptions SET received=4095 WHERE id=${q.sub}`;
  const key = (id: string) => signalHash("slack/delivery/v1", app, id);
  const items = [q.payload(), q.payload(1)].sort((x, y) =>
    key(x.event_id) < key(y.event_id) ? 1 : -1,
  );
  const replies = await Promise.all(items.map((item) => post(item)));
  expect(replies.map((x) => x.status)).toEqual([503, 200]);
  expect((await post(items[1])).status).toBe(200);
  expect(
    await db.$queryRaw`SELECT d.id,s.received FROM connector_subscriptions s JOIN assistant_sync_outbox o ON o.subscription_id=s.id
 JOIN connector_deliveries d ON d.operation=o.id WHERE s.id=${q.sub}`,
  ).toEqual([{ id: key(items[1]!.event_id), received: 4096 }]);
  await sweepConnectorEvents();
});
it("rejects shifted and multidimensional database batches", async () => {
  await expect(
    db.$queryRaw`SELECT record_slack_batch(repeat('a',64),'[0:0]={foo}'::text[],ARRAY['x'],ARRAY[1]::bigint[],ARRAY['new'])`,
  ).rejects.toThrow(/Invalid Slack batch/);
  await expect(
    db.$queryRaw`SELECT record_slack_batch(repeat('a',64),ARRAY['foo'],ARRAY['x'],ARRAY[[1]]::bigint[],ARRAY['new'])`,
  ).rejects.toThrow(/Invalid Slack batch/);
});
it.each([1, 6])(
  "admits a waiting sibling while the first %i durable responses are stalled",
  async (width) => {
    const q = await setup();
    let mark!: () => void;
    let release!: () => void;
    const committed = new Promise<void>((r) => {
      mark = r;
    });
    const held = new Promise<void>((r) => {
      release = r;
    });
    const original = db.$queryRaw.bind(db);
    const slow = vi.spyOn(db, "$queryRaw").mockImplementationOnce(function (
      statement,
      ...args: unknown[]
    ) {
      const result = original(statement, ...args);
      return result.then(async (value) => {
        mark();
        await held;
        return value;
      }) as typeof result;
    });
    const inputs = Array.from({ length: width }, (_, i) => q.payload(i + 1));
    const first = Promise.all(inputs.map((item) => post(item)));
    const last = q.payload(width + 1);
    const queued = width === 6 ? post(last) : undefined;
    try {
      await committed;
      const sibling = await (queued ?? post(last));
      expect(sibling.status).toBe(200);
    } finally {
      release();
      slow.mockRestore();
      expect((await first).map((r) => r.status)).toEqual(
        Array<number>(width).fill(200),
      );
    }
    expect((await post(inputs[0])).status).toBe(200);
    await sweepConnectorEvents();
    expect((await q.ledger()).map((r) => r.state)).toEqual(
      Array<string>(width + 1).fill("applied"),
    );
  },
);

it("accounts for missing replies without exposing the error or refunding a possible commit", async () => {
  const q = await setup();
  const input = q.payload();
  const before = signalPressure();
  const execute = db.$queryRaw.bind(db);
  const spy = vi.spyOn(db, "$queryRaw").mockImplementationOnce(function (
    query,
    ...args: unknown[]
  ) {
    const rows = execute(query, ...args);
    return rows.then(() => {
      throw Error("private synthetic marker");
    }) as typeof rows;
  });
  try {
    const response = await post(input);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false });
    expect(signalPressure()).toEqual({
      ...before,
      unknownCommit: before.unknownCommit + 1,
    });
  } finally {
    spy.mockRestore();
  }
  expect(await q.ledger()).toHaveLength(1);
  expect((await post(input)).status).toBe(200);
  await sweepConnectorEvents();
  expect((await q.ledger()).map((r) => r.state)).toEqual(["applied"]);
  expect(Object.keys(signalPressure()).sort()).toEqual([
    "eventLoop",
    "grantLimit",
    "invalidated",
    "lockTimeout",
    "processLimit",
    "routeLimit",
    "tenantLimit",
    "unknownCommit",
    "waitingForLane",
  ]);
});

it("drains an idle verified lane before the next poll while retaining the original absolute deadline", async () => {
  const q = await setup();
  const makeHint = (i: number) => ({
    tenant: signalHash("tenant", q.account),
    route: q.route,
    delivery: signalHash("transport", String(i)),
    resource: signalHash("resource", String(i)),
    version: BigInt(q.ts(i).replace(".", "")),
    kind: "new" as const,
  });
  const sent = vi.spyOn(db, "$queryRaw");
  const before = signalPressure();
  try {
    const head = acceptSignal(makeHint(1));
    const during = acceptSignal(makeHint(2));
    await Promise.resolve();
    const dispatched = sent.mock.calls.length;
    expect(await Promise.all([head, during])).toEqual(["accepted", "accepted"]);
    expect(dispatched).toBe(1);
    sent.mockClear();
    const now = vi.spyOn(performance, "now");
    try {
      now.mockReturnValueOnce(0).mockReturnValueOnce(301);
      expect(await acceptSignal(makeHint(3))).toBe("busy");
      expect(sent).not.toHaveBeenCalled();
    } finally {
      now.mockRestore();
    }
    expect(signalPressure()).toEqual({
      ...before,
      eventLoop: before.eventLoop + 1,
    });
  } finally {
    sent.mockRestore();
  }
  expect(await q.ledger()).toHaveLength(2);
  await sweepConnectorEvents();
});
it("retires at most two expired subscriptions with stale queue statistics", async () => {
  const q = await setup();
  await db.$executeRaw`ANALYZE connector_subscriptions`;
  await db.$executeRaw`INSERT INTO connector_subscriptions(route,account_id,member_id,owner_id,audience,owner_epoch,grant_hash,profile,starts,expires)
 SELECT encode(sha256(convert_to(s.id||'/'||i,'UTF8')),'hex'),account_id,member_id,owner_id,audience,owner_epoch,grant_hash,profile,now()-interval '7 days',now()-interval '3 days'
 FROM connector_subscriptions s CROSS JOIN generate_series(1,21) i WHERE s.id=${q.sub}`;
  expect(await retireSignals()).toBe(2);
  expect(
    await db.$queryRaw`SELECT count(*)::int n FROM connector_subscriptions WHERE owner_id=${q.user}`,
  ).toEqual([{ n: 20 }]);
  await db.$executeRaw`DELETE FROM connector_subscriptions WHERE owner_id=${q.user} AND expires<now()`;
  expect((await post(q.payload())).status).toBe(200);
  await sweepConnectorEvents();
});

it("reserves global and tenant capacity for removals without a SQL claim for invalid tickets", async () => {
  const before = signalPressure();
  const sent = vi.spyOn(db, "$queryRaw");
  const reached: number[] = [];
  const enqueue = (i: number, urgent = false, team = Math.floor(i / 20)) =>
    acceptSignal(
      {
        tenant: signalHash("tenant", String(team)),
        route: signalHash("route", String(i)),
        delivery: signalHash("delivery", String(i)),
        resource: signalHash("resource", String(i)),
        version: 1n,
        kind: urgent ? "remove" : "new",
      },
      () => {
        reached.push(i);
        return false;
      },
    );
  try {
    const requests = Array.from({ length: 112 }, (_, i) => enqueue(i));
    requests.push(enqueue(200));
    for (let i = 0; i < 16; i++) requests.push(enqueue(300 + i, true, i % 4));
    requests.push(enqueue(400, true));
    expect((await Promise.all(requests)).every((s) => s === "busy")).toBe(true);
    expect(sent).not.toHaveBeenCalled();
    expect(reached).not.toContain(200);
    expect(reached).toContain(315);
    expect(signalPressure()).toEqual({
      ...before,
      invalidated: before.invalidated + 128,
      processLimit: before.processLimit + 2,
    });
  } finally {
    sent.mockRestore();
  }
});
it("keeps a throwing freshness guard out of the uncertain-commit counter and settles its siblings once", async () => {
  const q = await setup();
  const before = signalPressure();
  const request = (i: number, valid: () => boolean) =>
    acceptSignal(
      {
        tenant: signalHash("tenant", q.account),
        route: q.route,
        delivery: signalHash("transport", q.route, String(i)),
        resource: signalHash("resource", q.route, String(i)),
        version: BigInt(q.ts(i).replace(".", "")),
        kind: "new",
      },
      valid,
    );
  expect(
    await Promise.all([
      request(1, () => false),
      request(2, () => {
        throw Error("CANARY_LOCAL_ONLY");
      }),
      request(3, () => true),
    ]),
  ).toEqual(["busy", "busy", "accepted"]);
  expect(signalPressure()).toEqual({
    ...before,
    invalidated: before.invalidated + 2,
  });
  expect(await q.ledger()).toHaveLength(1);
  await sweepConnectorEvents();
});
it("bounds one signed workspace across channels while preserving a peer and same-workspace removal slots", async () => {
  const q = await setup(),
    peer = await setup();
  const routes = Array.from({ length: 4 }, () => "C" + external());
  const payload = (i: number, remove = false) => {
    const e = q.payload(i);
    const channel = routes[i % routes.length]!;
    return {
      ...e,
      event: remove
        ? {
            type: "message",
            channel,
            subtype: "message_deleted",
            event_ts: q.ts(60 + i),
            deleted_ts: q.ts(i),
          }
        : { ...e.event, channel },
    };
  };
  for (const channel of routes) {
    const route = signalHash(
      "slack.channel.activity/v1",
      app,
      q.payload().team_id,
      bot,
      channel,
    );
    await db.$executeRaw`INSERT INTO connector_subscriptions(id,route,member_id,account_id,owner_id,audience,owner_epoch,grant_hash,profile,starts,expires)
   SELECT ${randomUUID()},${route},member_id,account_id,owner_id,audience,owner_epoch,grant_hash,profile,starts,expires
   FROM connector_subscriptions WHERE id=${q.sub}`;
  }
  const before = signalPressure();
  // A single synchronous burst reaches the same admission turn before any SQL reply.
  const ordinary = Array.from({ length: 24 }, (_, i) => post(payload(i)));
  const urgent = Array.from({ length: 5 }, (_, i) =>
    post(payload(30 + i, true)),
  );
  const replies = await Promise.all([
    ...ordinary,
    ...urgent,
    post(peer.payload()),
  ]);
  expect(replies.at(-1)!.status).toBe(200);
  expect(replies.slice(0, 24).filter((r) => r.status === 200)).toHaveLength(20);
  expect(replies.slice(24, 29).filter((r) => r.status === 200)).toHaveLength(4);
  expect(
    replies.filter(
      (r) => r.status === 503 && r.headers.get("retry-after") === "60",
    ),
  ).toHaveLength(5);
  expect(signalPressure()).toEqual({
    ...before,
    tenantLimit: before.tenantLimit + 5,
  });
  expect((await post(q.payload(110))).status).toBe(200);
  for (let i = 0; i < 6; i++) await sweepConnectorEvents();
  const [stats] = await db.$queryRaw<
    { applied: number; removed: number }[]
  >`SELECT count(*)::int AS applied,count(*) FILTER(WHERE change_kind='remove')::int AS removed FROM assistant_sync_outbox WHERE account_id=${q.account} AND state='applied'`;
  expect(stats).toEqual({ applied: 25, removed: 4 });
  expect(await peer.ledger()).toMatchObject([{ state: "applied" }]);
});

it.each(["burst", "removal"])(
  "dispatches a distinct %s group before a stalled reply or timer and never starts a third",
  async (mode) => {
    const q = await setup();
    const original = db.$queryRaw.bind(db);
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    const sent = vi.spyOn(db, "$queryRaw").mockImplementation(function (
      statement,
      ...args: unknown[]
    ) {
      return original(statement, ...args).then(async (value) => {
        await held;
        return value;
      }) as ReturnType<typeof original>;
    });
    const width = mode === "burst" ? 4 : 1;
    const ticket = (i: number, urgent = false) =>
      acceptSignal({
        tenant: signalHash("tenant", q.account),
        route: q.route,
        delivery: signalHash("hold", q.route, String(i)),
        resource: signalHash("target", q.route, String(i)),
        version: BigInt(q.ts(i).replace(".", "")),
        kind: urgent ? "remove" : "new",
      });
    const all = [ticket(0)];
    try {
      await Promise.resolve();
      expect(sent.mock.calls).toHaveLength(1);
      for (let i = 1; i <= width; i++) all.push(ticket(i, mode === "removal"));
      await Promise.resolve();
      expect(sent.mock.calls).toHaveLength(2);
      all.push(ticket(width + 1, true));
      await Promise.resolve();
      expect(sent.mock.calls).toHaveLength(2);
    } finally {
      release();
      try {
        expect(await Promise.all(all)).toEqual(
          Array(all.length).fill("accepted"),
        );
      } finally {
        sent.mockRestore();
      }
    }
    await sweepConnectorEvents();
    expect(await q.ledger()).toHaveLength(width + 2);
  },
);

it("rejects the whole malformed reply before settlement and refills exactly once", async () => {
  const q = await setup(),
    before = signalPressure();
  const items = [q.payload(1), q.payload(2)];
  const original = db.$queryRaw.bind(db);
  const sent = vi.spyOn(db, "$queryRaw").mockImplementationOnce(function (
    query,
    ...args: unknown[]
  ) {
    const result = original(query, ...args);
    return result.then(() => [{ state: "accepted" }, null]) as typeof result;
  });
  try {
    expect(
      (await Promise.all(items.map((item) => post(item)))).map((r) => r.status),
    ).toEqual([503, 503]);
    expect(signalPressure()).toEqual({
      ...before,
      unknownCommit: before.unknownCommit + 2,
    });
  } finally {
    sent.mockRestore();
  }
  for (const item of items) expect((await post(item)).status).toBe(200);
  expect(await sweepConnectorEvents()).toBe(2);
  expect(await q.ledger()).toHaveLength(2);
});
