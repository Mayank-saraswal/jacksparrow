import { createHash, createHmac, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { NextRequest } from "next/server";
import { afterAll, expect, it, vi } from "vitest";
import { POST } from "@/app/api/webhooks/corsair/route";
import { db } from "@/server/db";
import {
  drainConnectorWave,
  sweepConnectorEvents,
} from "@/server/scale/connector-events";

// The 10k run requires HEDWIGS_EVENT_LOAD=1 and a separate fresh loopback
// hedwigs_test*_load database. CI otherwise exercises the same path at n=10.
const f = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  const load = process.env.HEDWIGS_EVENT_LOAD === "1";
  if (
    !url ||
    !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w+$/.test(url) ||
    (load && !url.endsWith("_load"))
  )
    throw Error("Use an isolated local test database");
  process.env.DATABASE_URL = process.env.DIRECT_URL = url;
  const previous = process.env.HEDWIGS_SIGNED_EVENTS;
  process.env.HEDWIGS_SIGNED_EVENTS = "1";
  return {
    load,
    previous,
    secret: "synthetic-load-test-only",
    external: vi.fn(() => {
      throw Error("Unexpected external call");
    }),
    status: vi.fn(async () => ({ slack: "connected" })),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({
  env: { NODE_ENV: "test", SLACK_SIGNING_SECRET: f.secret },
}));
vi.mock("@clerk/nextjs/server", () => ({
  createClerkClient: f.external,
  auth: f.external,
  clerkClient: f.external,
}));
vi.mock("corsair", () => ({ processWebhook: f.external }));
vi.mock("@/server/corsair", () => ({
  corsair: {},
  getConnectionStatus: f.status,
}));
vi.mock("@/inngest/client", () => ({
  inngest: {
    send: f.external,
    createFunction: (_: unknown, fn: unknown) => fn,
  },
}));
vi.mock("@/server/observability/sentry", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));

afterAll(async () => {
  vi.unstubAllGlobals();
  if (f.previous === undefined) delete process.env.HEDWIGS_SIGNED_EVENTS;
  else process.env.HEDWIGS_SIGNED_EVENTS = f.previous;
  await db.$disconnect();
});

function percentiles(times: number[]) {
  const sorted = [...times].sort((a, b) => a - b);
  const p = (n: number) =>
    Number(sorted[Math.ceil((n * sorted.length) / 100) - 1]!.toFixed(2));
  return { n: times.length, p50: p(50), p95: p(95), p99: p(99) };
}

async function footprint() {
  const [row] = await db.$queryRaw<{ bytes: number }[]>`
    SELECT sum(pg_total_relation_size(name::regclass))::float8 AS bytes
    FROM unnest(ARRAY['assistant_sync_outbox','connector_deliveries','connector_subscriptions']) AS name`;
  return row!.bytes;
}

const count = f.load ? 10_000 : 10,
  accounts = f.load ? 100 : 3,
  noisy = f.load ? 3_000 : 4;
const profile = "slack.channel.activity/v1";
const namespace = randomUUID().replaceAll("-", "").slice(0, 7).toUpperCase();
const app = "A" + namespace,
  bot = "U" + namespace;
const cohort = Array.from({ length: accounts }, (_, i) => {
  const suffix = namespace + i.toString().padStart(3, "0");
  return {
    user: "user" + suffix,
    org: "org" + suffix,
    account: "acct" + suffix,
    sub: randomUUID(),
    team: "T" + suffix,
    channel: "C" + suffix,
  };
});
const subscriptions = cohort.map((a) => a.sub);

async function setup() {
  await db.corsairIntegration.create({ data: { id: app, name: "slack" } });
  await db.user.createMany({ data: cohort.map((a) => ({ id: a.user })) });
  await db.organization.createMany({
    data: cohort.map((a) => ({ id: a.org, name: "Fictional fixture" })),
  });
  await db.membership.createMany({
    data: cohort.map((a) => ({ orgId: a.org, userId: a.user, role: "admin" })),
  });
  await db.corsairAccount.createMany({
    data: cohort.map((a) => ({
      id: a.account,
      tenantId: "org:" + a.org,
      integrationId: app,
    })),
  });
  const routes = cohort.map((a) =>
    createHash("sha256")
      .update(JSON.stringify([profile, app, a.team, bot, a.channel]))
      .digest("hex"),
  );
  expect(
    await db.$executeRaw`
  INSERT INTO connector_subscriptions(id,route,account_id,member_id,owner_id,audience,owner_epoch,grant_hash,profile,expires)
    SELECT x.sub,x.route,a.id,m.id,u.id,m.access_key,u.deletion_version,
      connector_epoch(a.id),${profile},clock_timestamp()+interval '1 day'
    FROM unnest(${subscriptions}::text[],${routes}::text[],${cohort.map((a) => a.account)}::text[]) x(sub,route,account)
    JOIN corsair_accounts a ON a.id=x.account
    JOIN memberships m ON 'org:'||m.org_id=a.tenant_id
    JOIN users u ON u.id=m.user_id`,
  ).toBe(accounts);
}

// Backlog starts with one noisy account. Distinct removals refer to older
// messages, never to a new event in this batch. Source microseconds encode
// the original index, so even a swap between equally busy accounts fails.
const accountFor = (i: number) =>
  cohort[i < noisy ? 0 : 1 + ((i - noisy) % (accounts - 1))]!;
const remove = (i: number) => i % 10 === 9;
const micros = (i: number) => 2 * i + 2;
function payload(i: number, seconds: number, alternate = false) {
  const { channel, team } = accountFor(i);
  const stamp = (us: number) => seconds + "." + us.toString().padStart(6, "0");
  const event_ts = stamp(micros(i));
  return JSON.stringify({
    type: "event_callback",
    event_id:
      "Ev" +
      namespace +
      (alternate ? "B" : "A") +
      i.toString().padStart(5, "0"),
    api_app_id: app,
    team_id: team,
    event_time: seconds,
    authorizations: [
      {
        team_id: team,
        user_id: bot,
        is_bot: true,
        is_enterprise_install: false,
      },
    ],
    is_ext_shared_channel: false,
    event: {
      type: "message",
      channel,
      user: "UACTOR01",
      event_ts,
      ...(remove(i)
        ? { subtype: "message_deleted", deleted_ts: stamp(micros(i) - 1) }
        : { ts: event_ts }),
    },
  });
}

async function ingest(size: number, body: (index: number) => string) {
  const latencies: number[] = [];
  let next = 0;
  const failures: number[] = [];
  const started = performance.now();
  await Promise.all(
    Array.from({ length: Math.min(6, size) }, async () => {
      while (!failures.length && next < size) {
        const raw = body(next++);
        const timestamp = Math.floor(Date.now() / 1000).toString();
        const signature =
          "v0=" +
          createHmac("sha256", f.secret)
            .update("v0:" + timestamp + ":" + raw)
            .digest("hex");
        const request = new NextRequest(
          "https://example.invalid/api/webhooks/corsair",
          {
            method: "POST",
            body: raw,
            headers: {
              "content-type": "application/json",
              "x-slack-request-timestamp": timestamp,
              "x-slack-signature": signature,
            },
          },
        );
        const t = performance.now();
        const response = await POST(request);
        latencies.push(performance.now() - t);
        if (!response.ok) failures.push(response.status);
      }
    }),
  );
  // Drain in-flight requests before disconnecting. Never silently retry a 503.
  if (failures.length)
    throw Error(
      JSON.stringify({
        attempted: next,
        failedStatuses: failures,
        ackMs: percentiles(latencies),
      }),
    );
  const elapsed = performance.now() - started;
  return {
    ackMs: percentiles(latencies),
    failures: failures.length,
    elapsedMs: Math.round(elapsed),
    perSecond: Math.round((1000 * size) / elapsed),
  };
}

it("applies signed Slack revisions fairly and retains dedup through simulated 25h delivery age", async () => {
  vi.stubGlobal("fetch", f.external);
  if (f.load)
    expect(
      await db.$queryRaw`SELECT id FROM connector_subscriptions LIMIT 1`,
    ).toEqual([]);
  const before = await footprint();
  await setup();
  // Choose a whole second after every grant, with no fake signing clock.
  const seconds = Math.floor(Date.now() / 1000) + 1;
  await delay(seconds * 1000 + 30 - Date.now());
  const cpu = process.cpuUsage();
  const intake = await ingest(count, (i) => payload(i, seconds));
  const sweepMs: number[] = [];
  const waves = f.load && process.env.HEDWIGS_EVENT_WAVES === "1";
  let processed = 0;
  let firstBatch: { accounts: number; removed: number } | undefined;
  const started = performance.now();
  while (processed < count) {
    const t = performance.now();
    const n = waves ? await drainConnectorWave() : await sweepConnectorEvents();
    sweepMs.push(performance.now() - t);
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(waves ? 1024 : 128);
    processed += n;
    if (sweepMs.length === 1) {
      [firstBatch] = await db.$queryRaw<
        { accounts: number; removed: number }[]
      >`
        SELECT count(DISTINCT account_id)::int AS accounts,count(*) FILTER (WHERE change_kind='remove')::int AS removed
        FROM assistant_sync_outbox WHERE subscription_id=ANY(${subscriptions}) AND applied_at IS NOT NULL`;
      expect(firstBatch!.removed).toBeGreaterThanOrEqual(f.load ? 32 : 1);
      expect(firstBatch!.accounts).toBeGreaterThanOrEqual(f.load ? 40 : 3);
    }
    if (sweepMs.length === 3 && f.load) {
      const [all] = await db.$queryRaw<
        { seen: number }[]
      >`SELECT count(DISTINCT account_id)::int AS seen
        FROM assistant_sync_outbox WHERE subscription_id=ANY(${subscriptions}) AND applied_at IS NOT NULL`;
      expect(all!.seen).toBe(accounts);
    }
  }
  const drainMs = performance.now() - started;
  const used = process.cpuUsage(cpu);
  const projection = await db.$queryRaw<
    { account: string; sub: string; us: bigint; kind: string; age: number }[]
  >`
    SELECT account_id AS account,subscription_id AS sub,source_us AS us,change_kind AS kind,
      (1000*extract(epoch FROM applied_at-created_at))::float8 AS age
    FROM assistant_sync_outbox WHERE subscription_id=ANY(${subscriptions}) AND state='applied'
    ORDER BY source_us`;
  expect(projection).toHaveLength(count);
  const wrong = projection.filter(
    (r, i) =>
      r.account !== accountFor(i).account ||
      r.sub !== accountFor(i).sub ||
      r.us !== BigInt(seconds * 1_000_000 + micros(i)) ||
      r.kind !== (remove(i) ? "remove" : "new") ||
      !(r.age >= 0),
  );
  expect(wrong.length).toBe(0);
  const [watermarks] = await db.$queryRaw<{ current: number }[]>`
    SELECT count(*)::int AS current FROM connector_subscriptions s
    WHERE id=ANY(${subscriptions}) AND watermark=(SELECT max(source_us) FROM assistant_sync_outbox o WHERE o.subscription_id=s.id)`;
  expect(watermarks!.current).toBe(accounts);

  // Age the durable rows only. Re-sign the original logical revisions both
  // under their original transport IDs and fresh IDs, never age the grant.
  expect(
    await db.$executeRaw`UPDATE assistant_sync_outbox SET created_at=clock_timestamp()-interval '25 hours'
      WHERE subscription_id=ANY(${subscriptions})`,
  ).toBe(count);
  const duplicates = await ingest(2 * accounts, (i) =>
    payload(
      i % accounts === 0 ? 0 : noisy + (i % accounts) - 1,
      seconds,
      i >= accounts,
    ),
  );
  expect(await sweepConnectorEvents()).toBe(0);
  const [receipts] = await db.$queryRaw<
    { operations: number; delivered: number; applied: number }[]
  >`
    SELECT count(DISTINCT o.id)::int AS operations,count(d.id)::int AS delivered,
      count(DISTINCT o.id) FILTER (WHERE o.state='applied' AND o.applied_at IS NOT NULL)::int AS applied
    FROM assistant_sync_outbox o LEFT JOIN connector_deliveries d ON d.operation=o.id
    WHERE o.subscription_id=ANY(${subscriptions})`;
  expect(receipts).toEqual({
    operations: count,
    delivered: count + accounts,
    applied: count,
  });
  expect(f.external).not.toHaveBeenCalled();
  if (f.load)
    console.log(
      "CONNECTOR_LOAD",
      JSON.stringify({
        count,
        accounts,
        noisy,
        concurrency: 6,
        intake,
        duplicates,
        queueMs: percentiles(projection.map((r) => r.age)),
        firstBatch,
        sweepMs: percentiles(sweepMs),
        waves,
        drainMs: Math.round(drainMs),
        appliedPerSecond: Math.round((count * 1000) / drainMs),
        intakeAndDrainNodeCpuMs: Math.round((used.user + used.system) / 1000),
        relationGrowthBytes: (await footprint()) - before,
        receipts,
        wrong: wrong.length,
        external: f.external.mock.calls.length,
      }),
    );
});
