import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { NextRequest } from "next/server";
import { afterEach, afterAll, expect, it, vi } from "vitest";
import { POST } from "@/app/api/webhooks/gmail/route";
import { db } from "@/server/db";
import {
  bindWatch,
  installGmailFixture,
  revokeWatch,
  sweepGmail,
} from "@/server/scale/gmail-push";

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
    connected: vi.fn(async () => ({ gmail: "connected" })),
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

import { onReply, schedule } from "@/server/agent/goals";
import { maintenanceClock } from "@/inngest/jobs/assistant";
import type { GmailFixture } from "@/server/scale/gmail-fixture";
import { readFileSync } from "node:fs";

const base = "9007199254740993",
  target = "9007199254741009",
  future = "18446744073709551615";
const thread = "watched",
  sender = "customer@example.invalid";
const change = (id = target, msg = "msg-1", threadId = thread) => ({
  id,
  messagesAdded: [{ message: { id: msg, threadId } }],
});
const message = (id = "msg-1", from = sender) => ({
  id,
  threadId: thread,
  internalDate: String(Date.now()),
  labelIds: ["INBOX"],
  payload: {
    headers: [
      { name: "From", value: from },
      { name: "Content-Type", value: "text/plain" },
    ],
  },
});
const metadata = (...messages: ReturnType<typeof message>[]) =>
  Response.json({ id: thread, messages });
const history = () => Response.json({ historyId: target, history: [change()] });
const outage = (code: number) =>
  new Response(null, { status: code, headers: { "retry-after": "240" } });
type RequestArgs = Parameters<GmailFixture["read"]>[0];
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const clean of cleanup.splice(0).reverse()) await clean();
  expect(f.external).not.toHaveBeenCalled();
  f.connected.mockReset().mockResolvedValue({ gmail: "connected" });
  vi.restoreAllMocks();
});

async function setup({
  resync = true,
  enroll = true,
  room = "",
  ttl = 86400_000,
} = {}) {
  const userId = randomUUID(),
    accountId = randomUUID(),
    conversationId = room + randomUUID(),
    integrationId = randomUUID();
  const emailAddress = "secret-" + randomUUID() + "@example.invalid";
  await db.user.create({ data: { id: userId } });
  await db.corsairIntegration.create({
    data: { id: integrationId, name: "gmail" },
  });
  await db.corsairAccount.create({
    data: { id: accountId, tenantId: userId, integrationId },
  });
  await db.chatConversation.create({
    data: { id: conversationId, userId, title: "Private chat" },
  });
  const task = await schedule(
    { userId, conversationId, timeZone: "UTC" },
    { kind: "reply", goal: "Watch for a reply", threadId: thread, sender },
  );
  const input = {
    userId,
    accountId,
    taskId: task.id,
    version: task.version,
    binding: (task.scope as { account: string }).account,
    allowResync: resync,
  };
  const reads: RequestArgs[] = [];
  let reply: (args: RequestArgs) => Response | Promise<Response> = () => {
    throw Error("Unexpected synthetic request");
  };
  let enrollment = true;
  const tick = Date.now();
  const fixture: GmailFixture = {
    trust,
    read: async (args) => {
      reads.push(args);
      if (args.accountId !== accountId) return f.external();
      if (enrollment && args.path === "profile")
        return Response.json({ emailAddress, historyId: base });
      if (enrollment && args.path === "watch-receipt")
        return Response.json({
          historyId: base,
          expiration: String(tick + ttl),
        });
      return reply(args);
    },
  };
  let uninstall = installGmailFixture(fixture);
  const restart = () => {
    uninstall();
    uninstall = installGmailFixture(fixture);
  };
  cleanup.push(async () => {
    uninstall();
    await db.user.deleteMany({ where: { id: userId } });
    await db.corsairAccount.deleteMany({ where: { tenantId: userId } });
    await db.corsairIntegration.deleteMany({ where: { id: integrationId } });
  });
  const id = enroll ? await bindWatch(input) : "";
  enrollment = false;
  const set = (r: typeof reply) => {
    reply = r;
  };
  const progress = async () =>
    (
      await db.$queryRaw<
        {
          phase: string;
          history_id: string;
          version: number;
          page: string | null;
          attempts: number;
          reason: string | null;
          ready_at: Date;
          received: number;
          pending: string | null;
          watch_history: string;
        }[]
      >`SELECT * FROM gmail_subscriptions WHERE id=${id}`
    )[0]!;
  const now = () =>
    db.$executeRaw`UPDATE gmail_subscriptions SET ready_at=now()-interval '1 second' WHERE id=${id}`;
  const events = () =>
    db.assistantEvent.findMany({ where: { taskId: task.id } });
  const messages = () => db.chatMessage.findMany({ where: { conversationId } });
  const post = async (
    historyId: string = target,
    messageId: string = randomUUID(),
    address = emailAddress,
    at = new Date(),
    auth = headers(),
  ) => {
    const data = Buffer.from(
      JSON.stringify({ emailAddress: address, historyId }),
    ).toString("base64url");
    const body = JSON.stringify({
      message: { data, messageId, publishTime: at.toISOString() },
      subscription: trust.subscription,
    });
    return (
      await POST(
        new NextRequest(trust.endpoint, {
          method: "POST",
          headers: auth,
          body,
        }),
      )
    ).status;
  };
  return {
    id,
    userId,
    task,
    accountId,
    conversationId,
    integrationId,
    input,
    emailAddress,
    post,
    reads,
    set,
    restart,
    progress,
    now,
    events,
    messages,
  };
}

it("checks the service identity before lookup and treats an unbound address as no authority", async () => {
  const a = await setup();
  const spy = vi.spyOn(db, "$queryRaw");
  f.connected.mockClear();
  expect(
    await a.post(target, "bad", a.emailAddress, new Date(), {
      ...headers(),
      authorization: "Bearer junk",
    }),
  ).toBe(401);
  expect(spy).not.toHaveBeenCalled();
  expect(f.connected).not.toHaveBeenCalled();
  expect(await a.post(target, "other", "stranger@example.invalid")).toBe(403);
  expect(
    await a.post(
      target,
      "before",
      a.emailAddress,
      new Date(Date.now() - 100000),
    ),
  ).toBe(403);
  expect((await a.progress()).received).toBe(0);
  expect(a.reads).toHaveLength(2);
});

it("commits an authorized personal reply with the exact history receipt only after all pages, restart and concurrent cron retries", async () => {
  const a = await setup();
  const duplicate = await Promise.all([
    a.post(target, "same"),
    a.post(target, "same"),
    a.post(target, "alias"),
  ]);
  expect(duplicate).toEqual([204, 204, 204]);
  expect(await a.post(base, "same")).toBe(409);
  expect(await a.post(base, "stale")).toBe(204);
  expect(await a.post(future, "forged")).toBe(204);
  const prior = String(BigInt(base) + 1n);
  a.set(({ path, params }) =>
    path === "history"
      ? params.has("pageToken")
        ? Response.json({
            historyId: target,
            history: [change(target, "msg-2", "elsewhere")],
          })
        : Response.json({
            historyId: target,
            history: [change(prior)],
            nextPageToken: "next-test",
          })
      : metadata(message("other"), message()),
  );
  const steps: string[] = [];
  await (maintenanceClock as unknown as (v: unknown) => Promise<void>)({
    event: {},
    step: {
      run: async (key: string, fn: () => Promise<unknown>) => {
        steps.push(key);
        if (key === "gmail-history/v1") return fn();
      },
    },
  });
  expect(steps).toContain("gmail-history/v1");
  expect(await a.progress()).toMatchObject({
    history_id: base,
    page: "next-test",
    phase: "history",
  });
  a.restart();
  await sweepGmail();
  expect(a.reads.at(-1)?.params.get("pageToken")).toBe("next-test");
  expect(a.reads.at(-1)?.params.get("startHistoryId")).toBe(base);
  expect(await a.progress()).toMatchObject({
    history_id: base,
    phase: "thread",
    pending: target,
  });
  expect(await a.events()).toHaveLength(0);
  await Promise.all([sweepGmail(), sweepGmail(), sweepGmail()]);
  expect(await a.progress()).toMatchObject({
    history_id: target,
    phase: "complete",
  });
  expect(a.reads.map((r) => r.path)).toEqual([
    "profile",
    "watch-receipt",
    "history",
    "history",
    "threads/watched",
  ]);
  const receipts = await db.$queryRaw<
    { state: string; mail_watermark: string }[]
  >`SELECT * FROM assistant_sync_outbox WHERE mail_id=${a.id} ORDER BY mail_watermark::numeric`;
  expect(receipts.map((r) => [r.state, r.mail_watermark])).toEqual([
    ["mail_checked", base],
    ["mail_checked", target],
    ["mail_revoked", future],
  ]);
  expect(await a.events()).toMatchObject([
    { delivery: "in_app", key: "gmail:msg-1", deliveryLinkId: null },
  ]);
  expect(await a.messages()).toHaveLength(1);
  expect(
    JSON.stringify([receipts, await a.messages(), await a.events()]),
  ).not.toMatch(/example\.invalid|next-test/);
  expect(await a.post(target, "same")).toBe(204);
  expect(await a.post()).toBe(403);
  expect(await sweepGmail()).toBe(0);
});

it("does not consume a message absent from a stale thread, even with another apparent match", async () => {
  const a = await setup();
  a.set(({ path }) =>
    path === "history" ? history() : metadata(message("other")),
  );
  await sweepGmail();
  await sweepGmail();
  expect(await a.progress()).toMatchObject({
    phase: "thread",
    history_id: base,
    reason: "retry",
  });
  expect(await a.events()).toHaveLength(0);
  await a.now();
  a.set(() => metadata(message()));
  await sweepGmail();
  expect(await a.events()).toHaveLength(1);
});

it("a transaction interruption rolls back cursor, hint, task, receipt and notice together", async () => {
  const a = await setup();
  expect(await a.post()).toBe(204);
  a.set(({ path }) => (path === "history" ? history() : metadata(message())));
  await sweepGmail();
  const name = "fail_" + a.id.replace(/-/g, "");
  await db.$executeRawUnsafe(
    "CREATE FUNCTION " +
      name +
      "() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic rollback'; END $$",
  );
  try {
    await db.$executeRawUnsafe(
      "CREATE TRIGGER " +
        name +
        ' BEFORE INSERT ON assistant_events FOR EACH ROW WHEN (NEW."taskId"=\'' +
        a.task.id +
        "') EXECUTE FUNCTION " +
        name +
        "()",
    );
    await sweepGmail();
    expect(await a.progress()).toMatchObject({
      history_id: base,
      phase: "thread",
      reason: "retry",
    });
    expect(await a.events()).toHaveLength(0);
    expect(
      await db.$queryRaw`SELECT state FROM assistant_sync_outbox WHERE mail_id=${a.id}`,
    ).toEqual([{ state: "mail_hint" }]);
  } finally {
    await db.$executeRawUnsafe("DROP FUNCTION " + name + "() CASCADE");
  }
  await a.now();
  await sweepGmail();
  expect(await a.events()).toHaveLength(1);
  expect(await a.messages()).toHaveLength(1);
});

it("checks only the enrolled thread after a lost hint and a consented history 404, taking a fresh profile cursor first", async () => {
  const a = await setup();
  a.set(({ path }) =>
    path === "history"
      ? outage(404)
      : path === "profile"
        ? Response.json({ emailAddress: a.emailAddress, historyId: target })
        : metadata(message()),
  );
  await sweepGmail();
  expect(await a.progress()).toMatchObject({
    phase: "baseline",
    history_id: base,
  });
  await sweepGmail();
  expect(await a.progress()).toMatchObject({
    phase: "thread",
    history_id: base,
    pending: target,
  });
  a.restart();
  await sweepGmail();
  expect(await a.progress()).toMatchObject({
    phase: "complete",
    history_id: target,
  });
  expect(a.reads.map((r) => r.path)).toEqual([
    "profile",
    "watch-receipt",
    "history",
    "profile",
    "threads/watched",
  ]);
  expect(a.reads.at(-1)?.params.get("format")).toBe("metadata");
  expect(a.reads.some((r) => r.params.has("q"))).toBe(false);
  expect(await a.messages()).toHaveLength(1);
});

it.each(["no-consent", "changed-mailbox", "backward", "thread-404"])(
  "does not invent a resync on %s",
  async (reason) => {
    const a = await setup({ resync: reason !== "no-consent" });
    a.set(({ path }) =>
      path === "profile"
        ? Response.json({
            emailAddress:
              reason === "changed-mailbox"
                ? "different@example.invalid"
                : a.emailAddress,
            historyId: reason === "backward" ? "42" : target,
          })
        : outage(404),
    );
    for (let i = 0; i < 3; i++) await sweepGmail();
    expect(await a.progress()).toMatchObject({
      history_id: base,
      reason: reason === "thread-404" ? "retry" : "review",
    });
    expect(a.reads).toHaveLength(
      reason === "no-consent" ? 3 : reason === "thread-404" ? 5 : 4,
    );
    expect(await a.events()).toHaveLength(0);
  },
);

it.each(["bot-", "tg-", "wa-"])(
  "excludes %s rooms before any provider admission",
  async (room) => {
    const a = await setup({ enroll: false, room });
    await expect(bindWatch(a.input)).rejects.toThrow();
    expect(a.reads).toHaveLength(0);
  },
);

it("rejects cross-user, stale version and connected-account substitution without a read", async () => {
  const a = await setup({ enroll: false });
  for (const patch of [
    { userId: randomUUID() },
    { version: a.input.version + 1 },
    { accountId: randomUUID() },
    { binding: "wrong" },
  ])
    await expect(bindWatch({ ...a.input, ...patch })).rejects.toThrow();
  expect(a.reads).toHaveLength(0);
});

it.each([
  "pause",
  "cancel",
  "revoke",
  "same-id",
  "second-account",
  "linked",
  "workspace",
  "disconnect",
  "grant-change",
  "delete-chat",
  "report",
])("refuses an in-flight private projection on %s", async (reason) => {
  const a = await setup();
  a.set(async ({ path }) => {
    if (path === "history") return history();
    if (reason === "disconnect")
      f.connected.mockResolvedValue({ gmail: "revoked" });
    if (reason === "revoke") expect(await revokeWatch(a.userId, a.id)).toBe(1);
    if (reason === "pause")
      await db.assistantTask.update({
        where: { id: a.task.id },
        data: { paused: true, version: { increment: 1 } },
      });
    if (reason === "cancel")
      await db.assistantTask.delete({ where: { id: a.task.id } });
    if (reason === "same-id")
      await db.$executeRaw`UPDATE corsair_accounts SET updated_at=updated_at WHERE id=${a.accountId}`;
    if (reason === "second-account")
      await db.corsairAccount.create({
        data: {
          id: randomUUID(),
          tenantId: a.userId,
          integrationId: a.integrationId,
        },
      });
    if (reason === "linked")
      await db.chatConversation.update({
        where: { id: a.conversationId },
        data: { title: "channel:whatsapp" },
      });
    if (reason === "workspace")
      await db.chatConversation.update({
        where: { id: a.conversationId },
        data: { workspace: randomUUID() },
      });
    if (reason === "grant-change")
      await db.$executeRaw`UPDATE users SET deletion_version=gen_random_uuid() WHERE id=${a.userId}`;
    if (reason === "delete-chat")
      await db.chatConversation.delete({ where: { id: a.conversationId } });
    if (reason === "report")
      await db.assistantTask.create({
        data: {
          userId: a.userId,
          kind: "routine",
          state: "waiting_for_event",
          goal: "related",
          expiresAt: new Date(Date.now() + 86400000),
          scope: {
            test: { spec: { trigger: "after_reply", watchId: a.task.id } },
          },
        },
      });
    return metadata(message());
  });
  await sweepGmail();
  await sweepGmail();
  await sweepGmail();
  expect(await a.messages()).toHaveLength(0);
  expect(await a.events()).toHaveLength(0);
  expect([undefined, base]).toContain((await a.progress())?.history_id);
  expect(await a.post()).toBe(403);
  expect(a.reads).toHaveLength(4);
});

it("cannot cross a private binding via legacy cached delivery or another owner's revocation", async () => {
  const a = await setup();
  expect(await revokeWatch(randomUUID(), a.id)).toBe(0);
  expect(
    await onReply({
      accountId: a.accountId,
      userId: a.userId,
      messageId: "msg-1",
      threadId: thread,
      at: new Date(),
      sender,
      labels: ["INBOX"],
    }),
  ).toBe(0);
  expect(await a.events()).toHaveLength(0);
  expect(await revokeWatch(a.userId, a.id)).toBe(1);
  expect(
    await onReply({
      accountId: a.accountId,
      userId: a.userId,
      messageId: "msg-1",
      threadId: thread,
      at: new Date(),
      sender,
      labels: ["INBOX"],
    }),
  ).toBe(0);
  expect(await a.messages()).toHaveLength(0);
});

it("rejects old leases after a crash and never lets a late positive replace a newer checkpoint", async () => {
  const a = await setup();
  let unblock!: () => void, started!: () => void;
  const ready = new Promise<void>((r) => {
      started = r;
    }),
    wait = new Promise<void>((r) => {
      unblock = r;
    });
  a.set(async () => {
    started();
    await wait;
    return history();
  });
  const lost = sweepGmail();
  await ready;
  expect(await sweepGmail()).toBe(0);
  await db.$executeRaw`UPDATE gmail_subscriptions SET lease_until=clock_timestamp()-interval '1 second' WHERE id=${a.id}`;
  a.set(() => Response.json({ historyId: target }));
  await sweepGmail();
  unblock();
  await lost;
  expect(await a.progress()).toMatchObject({
    history_id: target,
    phase: "history",
    version: 2,
    attempts: 0,
    reason: null,
  });
  expect(await a.events()).toHaveLength(0);
});

it("respects backoff, capacity and retry exhaustion despite wake spam", async () => {
  const a = await setup();
  a.set(() => outage(429));
  await sweepGmail();
  const c = await a.progress();
  expect(+c.ready_at - Date.now()).toBeGreaterThan(230000);
  expect(await a.post()).toBe(204);
  expect(await sweepGmail()).toBe(0);
  expect((await a.progress()).ready_at).toEqual(c.ready_at);
  expect(a.reads).toHaveLength(3);
  await db.$executeRaw`UPDATE gmail_subscriptions SET attempts=4,lease_until=now()-interval '1 second' WHERE id=${a.id}`;
  await a.now();
  await sweepGmail();
  expect(await a.progress()).toMatchObject({
    phase: "review",
    history_id: base,
    reason: "exhausted",
  });
  expect(await a.post(future)).toBe(403);
});

it("a full ledger rejects novel messages while retaining exact acknowledgements beyond 24h", async () => {
  const a = await setup();
  const key = randomUUID();
  expect(await a.post(target, key)).toBe(204);
  await db.$executeRaw`UPDATE assistant_sync_outbox SET created_at=now()-interval '36 hours' WHERE mail_id=${a.id}`;
  await db.$executeRaw`UPDATE gmail_subscriptions SET received=4096 WHERE id=${a.id}`;
  expect(await a.post(target, key)).toBe(204);
  expect(await a.post(future)).toBe(503);
  expect((await a.progress()).history_id).toBe(base);
});

it.each([
  "incomplete",
  "numeric",
  "backwards",
  "future-record",
  "repeat-token",
  "malformed",
  "oversize",
])("quarantines incomplete or reordered page %s", async (reason) => {
  const a = await setup();
  a.set(() =>
    Response.json(
      reason === "numeric"
        ? { historyId: Number(target) }
        : reason === "backwards"
          ? { historyId: "128" }
          : reason === "repeat-token"
            ? { historyId: target, nextPageToken: "repeat" }
            : reason === "malformed"
              ? {}
              : reason === "oversize"
                ? { historyId: target, extra: "z".repeat(530000) }
                : {
                    historyId: target,
                    history: [
                      reason === "future-record"
                        ? change(future)
                        : { id: target },
                    ],
                  },
    ),
  );
  await sweepGmail();
  await sweepGmail();
  expect(await a.progress()).toMatchObject({
    history_id: base,
    reason: "retry",
  });
  expect(await a.events()).toHaveLength(0);
});

it("renews the watch by revision without advancing a partially traversed cursor or changing consent", async () => {
  const a = await setup();
  a.set(({ path }) =>
    path === "history"
      ? Response.json({ historyId: target, nextPageToken: "cursor" })
      : path === "profile"
        ? Response.json({ historyId: target, emailAddress: a.emailAddress })
        : Response.json({
            historyId: target,
            expiration: String(Date.now() + 86400_000 * 3),
          }),
  );
  await sweepGmail();
  expect(await bindWatch(a.input, { id: a.id, generation: 0 })).toBe(a.id);
  await expect(
    bindWatch(a.input, { id: a.id, generation: 0 }),
  ).rejects.toThrow();
  await expect(
    bindWatch({ ...a.input, allowResync: false }, { id: a.id, generation: 1 }),
  ).rejects.toThrow();
  expect(await a.progress()).toMatchObject({
    history_id: base,
    watch_history: target,
    page: "cursor",
  });
});

it("terminal expiry wins over an already queued hint", async () => {
  const a = await setup({ ttl: 4000 });
  expect(await a.post()).toBe(204);
  await delay(4100);
  expect(await sweepGmail()).toBe(0);
  expect(await a.progress()).toMatchObject({
    phase: "revoked",
    history_id: base,
  });
  expect(await a.post()).toBe(403);
  expect(a.reads).toHaveLength(2);
});

it("refuses populated rollback and retains both identity and receipts", async () => {
  const a = await setup();
  expect(await a.post()).toBe(204);
  const sql = readFileSync("prisma/rollback-gmail-push.sql", "utf8");
  const guard = /DO \$\$[\s\S]*?END \$\$;/.exec(sql)![0];
  await expect(db.$executeRawUnsafe(guard)).rejects.toThrow(
    /Retain Gmail subscriptions/,
  );
  expect(await a.progress()).toMatchObject({ received: 1 });
});

it("holds an interrupted traversal if the last page goes backwards", async () => {
  const a = await setup();
  a.set(({ params }) =>
    Response.json(
      params.has("pageToken")
        ? { historyId: base }
        : { historyId: target, nextPageToken: "continue" },
    ),
  );
  await sweepGmail();
  await sweepGmail();
  expect(await a.progress()).toMatchObject({
    history_id: base,
    reason: "retry",
    page: "continue",
  });
});
it("keeps the exact message obligation through a mid-page 404 and a stale rebaseline", async () => {
  const a = await setup();
  a.set(({ path, params }) => {
    if (path === "profile")
      return Response.json({ historyId: target, emailAddress: a.emailAddress });
    if (path === "history")
      return params.has("pageToken")
        ? outage(404)
        : Response.json({
            historyId: target,
            history: [change()],
            nextPageToken: "again",
          });
    return metadata(message("another"));
  });
  for (let i = 0; i < 4; i++) await sweepGmail();
  expect(await a.progress()).toMatchObject({
    phase: "thread",
    history_id: base,
    reason: "retry",
  });
  expect(await a.messages()).toHaveLength(0);
});
it.each(["automatic", "wrong-sender", "sent", "not-watched"])(
  "quiet for %s and no linked or model work",
  async (kind) => {
    const a = await setup();
    const m = message(
      "msg-1",
      kind === "wrong-sender" ? "other@example.invalid" : sender,
    );
    if (kind === "sent") m.labelIds.push("SENT");
    if (kind === "automatic")
      m.payload.headers.push({
        name: "Auto-Submitted",
        value: "auto-generated",
      });
    a.set(({ path }) =>
      path === "history"
        ? kind === "not-watched"
          ? Response.json({
              historyId: target,
              history: [change(target, "msg-1", "another")],
            })
          : history()
        : metadata(m),
    );
    expect(await a.post()).toBe(204);
    await sweepGmail();
    await sweepGmail();
    expect(await a.progress()).toMatchObject({
      phase: "history",
      history_id: target,
      attempts: 0,
    });
    expect(a.reads).toHaveLength(kind === "not-watched" ? 3 : 4);
    expect(await a.events()).toHaveLength(0);
    expect(await a.messages()).toHaveLength(0);
  },
);
it("rejects a disconnected account before scheduling, blocks hosted use and independent drain dispatch", async () => {
  const a = await setup();
  f.connected.mockResolvedValueOnce({ gmail: "revoked" });
  expect(await a.post()).toBe(403);
  expect((await a.progress()).received).toBe(0);
  try {
    for (const flag of ["VERCEL", "RAILWAY_ENVIRONMENT", "HEDWIGS_DRAIN"]) {
      vi.stubEnv(flag, "1");
      expect(await sweepGmail()).toBe(0);
      if (flag !== "HEDWIGS_DRAIN") expect(await a.post()).toBe(503);
      vi.stubEnv(flag, undefined);
    }
  } finally {
    vi.stubEnv("HEDWIGS_DRAIN", undefined);
    vi.stubEnv("VERCEL", undefined);
    vi.stubEnv("RAILWAY_ENVIRONMENT", undefined);
  }
  expect(a.reads).toHaveLength(2);
});
