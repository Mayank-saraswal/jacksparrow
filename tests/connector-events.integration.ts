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
  await post(a);
  const replies = await Promise.all([post(a), post(q.payload()), post(a)]);
  expect(replies.map((r) => r.status)).toEqual([200, 200, 200]);
  const [row] = await q.ledger();
  expect(row?.state).toBe("signal");
  expect(row?.applied_at).toBeNull();
  await db.$executeRaw`UPDATE assistant_sync_outbox SET created_at=now()-interval '25 hours' WHERE id=${row!.id}`;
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
  const res = await post(q.payload(30));
  expect(res.status).toBe(503);
  expect(res.headers.get("Retry-After")).toBe("60");
  expect((await post(a)).status).toBe(200);
  expect((await q.ledger()).length).toBe(1);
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
