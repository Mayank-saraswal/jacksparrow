import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { sharedInboxRouter } from "@/server/api/routers/sharedInbox";
import { db } from "@/server/db";

const mock = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (
    process.env.NODE_ENV !== "test" ||
    process.env.VERCEL ||
    process.env.RAILWAY_ENVIRONMENT ||
    !url ||
    !/^postgresql:\/\/postgres@127\.0\.0\.1:[1-9]\d{0,4}\/hedwigs_test\w+$/.test(
      url,
    )
  )
    throw Error("Disposable loopback database required");
  process.env.DATABASE_URL = process.env.DIRECT_URL = url;
  return {
    send: vi.fn<
      (channel: string, chat: string, text: string) => Promise<void>
    >(),
    deny: vi.fn(() => {
      throw Error("Unexpected external call");
    }),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({ env: { NODE_ENV: "test" } }));
vi.mock("@clerk/nextjs/server", () => ({ auth: mock.deny }));
vi.mock("@/server/agent/approval", () => ({ propose: mock.deny }));
vi.mock("@/server/agent/pending", () => ({ OPERATION_PATH: {} }));
vi.mock("@/server/mail/provider", () => ({ getMailProvider: mock.deny }));
vi.mock("@/server/audit", () => ({ audit: vi.fn() }));
vi.mock("@/server/channels/dispatch", () => ({ sendChannelText: mock.send }));

const orgs: string[] = [],
  users: string[] = [];
beforeEach(() => {
  vi.clearAllMocks();
  mock.send.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("fetch", mock.deny);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await db.organization.deleteMany({ where: { id: { in: orgs.splice(0) } } });
  await db.user.deleteMany({ where: { id: { in: users.splice(0) } } });
  expect(mock.deny).not.toHaveBeenCalled();
});
afterAll(async () => {
  await db.$disconnect();
});
const uid = () => "user_" + randomUUID().replaceAll("-", "");
const chat = () =>
  String(
    1000000000000000n +
      BigInt("0x" + randomUUID().replaceAll("-", "").slice(0, 12)),
  );
async function setup() {
  const userId = uid(),
    recipient = uid(),
    other = uid(),
    orgId = randomUUID(),
    secondOrg = randomUUID();
  orgs.push(orgId, secondOrg);
  users.push(userId, recipient, other);
  await db.user.createMany({
    data: [userId, recipient, other].map((id) => ({ id })),
  });
  for (const id of [orgId, secondOrg]) {
    await db.organization.create({
      data: {
        id,
        name: "Fixture",
        memberships: {
          create: [userId, recipient, other].map((userId) => ({ userId })),
        },
      },
    });
  }
  const inbox = await db.sharedInbox.create({
    data: {
      name: "Fixture",
      plugin: "gmail",
      orgId,
      connectedByUserId: userId,
    },
  });
  const link = (owner: string, channel: string) =>
    db.channelLink.create({
      data: { userId: owner, channel, externalChatId: chat() },
    });
  const first = await link(recipient, "telegram"),
    chosen = await link(recipient, "whatsapp"),
    foreign = await link(other, "telegram");
  await db.userPreference.create({
    data: { userId: recipient, deliveryLinkId: chosen.id, notify: true },
  });
  await db.userPreference.create({
    data: { userId: other, deliveryLinkId: foreign.id, notify: true },
  });
  const caller = (orgId: string) =>
    sharedInboxRouter.createCaller({
      userId,
      db,
      orgId,
      orgRole: null,
      strategy: null,
      ip: null,
      userAgent: null,
      headers: new Headers(),
    });
  const api = caller(orgId),
    thread = { sharedInboxId: inbox.id, threadId: randomUUID() };
  const assign = () =>
    api.act({ ...thread, action: "assign", assigneeUserId: recipient });
  const mention = (text = "Private note @" + recipient) =>
    api.addComment({ ...thread, body: text });
  return {
    userId,
    recipient,
    orgId,
    other,
    first,
    chosen,
    foreign,
    thread,
    assign,
    mention,
    wrong: caller(secondOrg),
  };
}

it("keeps team assignments and mentions in-app even when both personal notification channels are selected in turn", async () => {
  const f = await setup();
  expect(await f.assign()).toMatchObject({
    status: "assigned",
    assigneeUserId: f.recipient,
  });
  await f.mention();
  await db.userPreference.update({
    where: { userId: f.recipient },
    data: { deliveryLinkId: f.first.id },
  });
  await f.mention();
  const dbCalls = [
    await db.threadAssignment.count({ where: f.thread }),
    await db.threadComment.count({ where: f.thread }),
    await db.assignmentEvent.count({ where: f.thread }),
  ];
  expect(dbCalls).toEqual([1, 2, 3]);
  expect(mock.send).not.toHaveBeenCalled();
});

it("does not broadcast, notify self or match a substring", async () => {
  const f = await setup();
  await f.mention("@" + f.recipient + " @" + f.other);
  await f.mention("@" + f.userId);
  await f.mention("prefix@" + f.recipient);
  expect(await db.threadComment.count({ where: f.thread })).toBe(3);
  expect(mock.send).not.toHaveBeenCalled();
});
it("requires the active inbox workspace even for a member of both organizations", async () => {
  const f = await setup();
  const reject = { code: "FORBIDDEN" };
  await expect(f.wrong.counts(f.thread)).rejects.toMatchObject(reject);
  await expect(f.wrong.thread(f.thread)).rejects.toMatchObject(reject);
  await expect(f.wrong.threads(f.thread)).rejects.toMatchObject(reject);
  await expect(
    f.wrong.act({ ...f.thread, action: "assign", assigneeUserId: f.recipient }),
  ).rejects.toMatchObject(reject);
  await expect(
    f.wrong.addComment({ ...f.thread, body: "@" + f.recipient }),
  ).rejects.toMatchObject(reject);
  await expect(
    f.wrong.reply({ ...f.thread, to: ["guest@example.test"], body: "Private draft" }),
  ).rejects.toMatchObject(reject);
  expect(await db.assignmentEvent.count({ where: f.thread })).toBe(0);
  expect(await db.pendingAction.count({ where: { userId: f.userId } })).toBe(0);
  expect(mock.send).not.toHaveBeenCalled();
});
