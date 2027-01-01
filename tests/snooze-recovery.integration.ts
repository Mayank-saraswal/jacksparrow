import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { inboxRouter } from "@/server/api/routers/inbox";
import { snoozeWake } from "@/inngest/jobs/scheduling";
import { mailClock } from "@/inngest/jobs/assistant";
import { recoverSnoozes } from "@/server/agent/snooze";
import {
  cancelDeletion,
  deletionVersion,
  scheduleDeletion,
} from "@/server/privacy/erasure";
import { propose, runApproved, recoverReceipt } from "@/server/agent/approval";
import { question, permissionReply } from "@/server/agent/permission";
import { OPERATION_PATH } from "@/lib/pending-kinds";
import * as effects from "@/server/agent/effects";

const f = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (
    !url ||
    !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w+$/.test(url)
  )
    throw Error("Disposable loopback database required");
  process.env.DATABASE_URL = process.env.DIRECT_URL = url;
  const http = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", http);
  return {
    http,
    send: vi.fn().mockResolvedValue({ ids: [] }),
    connected: true,
    token: vi
      .fn<(userId: string) => Promise<string>>()
      .mockResolvedValue("fictional"),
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
vi.mock("@/server/summary", () => ({}));
vi.mock("@/server/audit", () => ({ audit: vi.fn() }));
vi.mock("@/server/storage", () => ({ purgeLegacyExports: vi.fn() }));
vi.mock("@/server/agent/execute", () => ({}));
vi.mock("@/server/channels/dispatch", () => ({}));
vi.mock("@/server/agent/gmail-receipt", () => ({}));
vi.mock("@/server/corsair", () => {
  const get = (userId: string) => ({
    gmail: { keys: { get_access_token: () => f.token(userId) } },
  });
  return {
    getTenant: get,
    getTenantFor: (ref: { userId: string }) => get(ref.userId),
    tenantId: (ref: { userId: string }) => ref.userId,
    parseTenantId: (userId: string) => ({ kind: "user", userId }),
    getConnectionStatus: async () => ({
      gmail: f.connected ? "connected" : "not_connected",
    }),
  };
});
vi.mock("@/inngest/client", () => ({
  inngest: {
    send: f.send,
    createFunction: (_: unknown, handler: unknown) => handler,
  },
}));

const archive = { removeLabelIds: ["INBOX"] };
const restore = { addLabelIds: ["INBOX"] };
const wakeUp = { addLabelIds: ["INBOX", "UNREAD"] };
const owners: string[] = [];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await db.$disconnect();
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  f.connected = true;
  f.http.mockReset();
  vi.clearAllMocks();
  // Do not let a later global mail sweep execute another fixture's snoozes.
  await db.snoozedThread.deleteMany({
    where: { userId: { in: owners.splice(0) } },
  });
});

const caller = (userId: string, orgId: string | null = null) =>
  inboxRouter.createCaller({
    userId,
    db,
    orgId,
    orgRole: null,
    strategy: null,
    ip: null,
    userAgent: null,
    headers: new Headers(),
  });
async function setup(orgId: string | null = null) {
  const userId = randomUUID(),
    account = randomUUID(),
    threadId = randomUUID().replaceAll("-", "").slice(0, 16);
  owners.push(userId);
  await db.user.create({ data: { id: userId } });
  const membership = { id: randomUUID(), orgId: orgId ?? "", userId };
  if (orgId) {
    await db.organization.create({ data: { id: orgId, name: "Fictional" } });
    await db.membership.create({ data: membership });
  }
  await db.corsairAccount.create({
    data: {
      id: account,
      tenantId: userId,
      integration: { create: { id: randomUUID(), name: "gmail" } },
    },
  });
  const api = caller(userId, orgId);
  const labels = new Set(["INBOX", "IMPORTANT"]);
  const writes: unknown[] = [],
    effects: unknown[] = [];
  const fixture = {
    timeout: "none" as "none" | "before" | "after",
    proof: "ok" as
      | "ok"
      | "missing"
      | "wrong-thread"
      | "incomplete"
      | "unavailable",
    reads: 0,
  };
  f.http.mockImplementation(async (url, init) => {
    const u = new URL(url instanceof Request ? url.url : url);
    const path = "/gmail/v1/users/me/threads/" + threadId;
    if (
      u.origin === "https://gmail.googleapis.com" &&
      u.pathname === path + "/modify" &&
      init?.method === "POST" &&
      typeof init.body === "string"
    ) {
      const patch = JSON.parse(init.body) as {
        addLabelIds?: string[];
        removeLabelIds?: string[];
      };
      writes.push(patch);
      if (fixture.timeout === "before") throw Error("Timeout before effect");
      patch.removeLabelIds?.forEach((label) => labels.delete(label));
      patch.addLabelIds?.forEach((label) => labels.add(label));
      effects.push(patch);
      if (fixture.timeout === "after") throw Error("Timeout after effect");
      return Response.json({ id: threadId });
    }
    if (
      u.origin === "https://gmail.googleapis.com" &&
      u.pathname === path &&
      (init?.method ?? "GET") === "GET" &&
      u.searchParams.get("format") === "minimal" &&
      u.searchParams.get("fields")?.includes("labelIds")
    ) {
      fixture.reads++;
      if (fixture.proof === "unavailable")
        return new Response(null, { status: 503 });
      const message = {
        id: "aa11",
        threadId: fixture.proof === "wrong-thread" ? "abc" : threadId,
        labelIds: [...labels],
      };
      return Response.json({
        id: threadId,
        messages:
          fixture.proof === "missing"
            ? []
            : fixture.proof === "incomplete"
              ? [message, { id: "bb22", threadId }]
              : [message],
      });
    }
    throw Error("Unexpected network request");
  });
  const request = (delay = 60_000) => ({
    threadId,
    snoozeUntil: new Date(Date.now() + delay).toISOString(),
  });
  const create = async (delay = 60_000) => {
    const input = request(delay);
    const row = await api.snooze(input);
    const data = {
      snoozeId: row.id,
      userId,
      revision: row.revision,
      due: input.snoozeUntil,
    };
    expect(f.send).toHaveBeenCalledWith(
      expect.objectContaining({ name: "thread/snooze.created", data }),
    );
    return data;
  };
  const row = () =>
    db.snoozedThread.findUniqueOrThrow({
      where: { userId_threadId: { userId, threadId } },
    });
  const rebind = () =>
    db.corsairAccount.update({
      where: { id: account },
      data: { updatedAt: new Date(Date.now() + 120000) },
    });
  return {
    userId,
    account,
    threadId,
    api,
    create,
    row,
    rebind,
    request,
    labels,
    writes,
    effects,
    fixture,
    membership,
  };
}
const wake = (
  data: unknown,
  sleeping: () => Promise<void> = async () => undefined,
) =>
  (snoozeWake as unknown as (args: unknown) => Promise<unknown>)({
    event: { data },
    step: { run: (_: string, fn: () => unknown) => fn(), sleepUntil: sleeping },
  });
const tick = async () => {
  await (mailClock as unknown as (args: unknown) => Promise<unknown>)({
    step: { run: (_: string, fn: () => unknown) => fn(), sendEvent: vi.fn() },
  });
};
const advance = (ms = 121_000) => vi.setSystemTime(Date.now() + ms);
async function receipt(revision: string) {
  const [proof] = await db.$queryRaw<
    {
      archived_at: Date | null;
      restored_at: Date | null;
      retired: boolean;
      checks: number;
      op: string;
    }[]
  >`SELECT archived_at, restored_at, retired, checks, op FROM mail_snooze WHERE revision=${revision}::uuid`;
  return proof;
}

it("only a due, current owner/revision pair can wake once across concurrent event and recovery workers", async () => {
  const x = await setup();
  const event = await x.create();
  expect(await x.api.snoozedThreads()).toEqual([
    {
      threadId: x.threadId,
      revision: event.revision,
      snoozeUntil: event.due,
    },
  ]);
  expect(await x.api.snooze(x.request())).toMatchObject({
    revision: event.revision,
  });
  expect(f.send).toHaveBeenCalledTimes(1);
  expect(await x.row()).toMatchObject({ status: "snoozed", wokenAt: null });
  const archived = await receipt(event.revision);
  expect(archived?.archived_at).toBeInstanceOf(Date);
  expect(archived).toMatchObject({
    op: "archive",
    restored_at: null,
  });
  await wake(event);
  advance();
  for (const invalid of [
    { snoozeId: event.snoozeId, userId: x.userId },
    { ...event, userId: randomUUID() },
    { ...event, revision: randomUUID() },
    { ...event, due: new Date(Date.now() - 1000).toISOString() },
  ])
    await wake(invalid);
  expect(x.writes).toEqual([archive]);
  expect(f.http).toHaveBeenCalledTimes(2);
  await Promise.all([wake(event), wake(event), recoverSnoozes()]);
  await wake(event);
  await tick();
  expect(x.writes).toEqual([archive, wakeUp]);
  expect(x.effects).toEqual(x.writes);
  expect(x.fixture.reads).toBe(2);
  const projection = await x.row();
  expect(projection.status).toBe("woken");
  expect(projection.wokenAt).toBeInstanceOf(Date);
  const woken = await receipt(event.revision);
  expect(woken?.op).toBe("wake");
  expect(woken?.restored_at).toBeInstanceOf(Date);
  expect(f.token.mock.calls.every(([actor]) => actor === x.userId)).toBe(true);
});

it("an older sleeping wake cannot restore a resnoozed thread even after both deadlines pass", async () => {
  const x = await setup();
  const first = await x.create();
  let second = first;
  await wake(first, async () => {
    second = await x.create(3_600_000);
    vi.setSystemTime(new Date(first.due));
  });
  expect(first.revision).not.toBe(second.revision);
  expect(await receipt(first.revision)).toMatchObject({
    retired: true,
    restored_at: null,
  });
  await tick();
  vi.setSystemTime(new Date(second.due));
  await wake(first);
  expect(await x.row()).toMatchObject({
    status: "snoozed",
    snoozeUntil: new Date(second.due),
  });
  expect(x.writes).not.toContainEqual(wakeUp);
  await wake(second);
  expect(x.writes).toEqual([archive, archive, wakeUp]);
  expect((await x.row()).status).toBe("woken");
});

it("requires the current revision for early restore and keeps a canceled thread read on late hints", async () => {
  const x = await setup();
  const event = await x.create();
  const newer = await x.create(3_600_000);
  const input = { threadId: x.threadId, revision: newer.revision };
  await expect(
    x.api.unsnooze({ ...input, revision: event.revision }),
  ).rejects.toThrow();
  const stranger = randomUUID();
  await db.user.create({ data: { id: stranger } });
  await expect(caller(stranger).unsnooze(input)).rejects.toThrow();
  expect(x.writes).not.toContainEqual(restore);
  await x.api.unsnooze(input);
  advance(3_660_000);
  await wake(event);
  await wake(newer);
  await tick();
  expect(x.labels.has("INBOX")).toBe(true);
  expect(x.labels.has("UNREAD")).toBe(false);
  expect(x.writes).toEqual([archive, archive, restore]);
  expect((await x.row()).status).toBe("canceled");
  const restored = await receipt(newer.revision);
  expect(restored?.op).toBe("restore");
  expect(restored?.restored_at).toBeInstanceOf(Date);
});

it("repairs a lost event through the actual scheduled mail clock after drain, without replaying the write", async () => {
  const x = await setup();
  f.send.mockRejectedValueOnce(Error("Lost dispatch"));
  const event = await x.create();
  advance();
  vi.stubEnv("HEDWIGS_DRAIN", "1");
  await wake(event);
  await tick();
  expect(x.writes).toEqual([archive]);
  expect((await x.row()).status).toBe("snoozed");
  vi.stubEnv("HEDWIGS_DRAIN", "0");
  await tick();
  await tick();
  await wake(event);
  expect(x.writes).toEqual([archive, wakeUp]);
  expect((await x.row()).status).toBe("woken");
});

it("does not adopt a pre-migration row as a verified archive", async () => {
  const x = await setup();
  const row = await db.snoozedThread.create({
    data: {
      userId: x.userId,
      threadId: x.threadId,
      corsairEntityId: x.threadId,
      snoozeUntil: new Date(Date.now() - 1000),
    },
  });
  const legacy = { snoozeId: row.id, userId: x.userId };
  expect(await x.api.snoozedThreads()).toEqual([]);
  await wake(legacy);
  await wake({
    ...legacy,
    revision: randomUUID(),
    due: row.snoozeUntil.toISOString(),
  });
  await tick();
  expect(f.http).not.toHaveBeenCalled();
  expect((await x.row()).wokenAt).toBeNull();
});

it.each([
  "rebind",
  "revoke",
  "disabled",
  "legacy deletion",
  "deletion canceled",
  "primary changed",
  "same-id rejoin",
])(
  "blocks scheduled, recovered and manual restores after %s",
  async (change) => {
    const x = await setup(change === "same-id rejoin" ? randomUUID() : null);
    const event = await x.create();
    if (change === "rebind") await x.rebind();
    if (change === "revoke") f.connected = false;
    if (change === "legacy deletion")
      await db.user.update({
        where: { id: x.userId },
        data: { deletionScheduledAt: new Date(0) },
      });
    if (change === "disabled" || change === "deletion canceled") {
      const { ticket } = await scheduleDeletion(
        x.userId,
        await deletionVersion(x.userId),
      );
      if (change === "deletion canceled")
        await cancelDeletion(x.userId, ticket);
    }
    if (change === "same-id rejoin") {
      await db.membership.delete({ where: { id: x.membership.id } });
      await db.membership.create({ data: x.membership });
    }
    if (change === "primary changed") {
      await db.corsairAccount.create({
        data: {
          id: randomUUID(),
          tenantId: x.userId,
          integration: { create: { id: randomUUID(), name: "outlook" } },
        },
      });
      await db.userPreference.upsert({
        where: { userId: x.userId },
        create: { userId: x.userId, primaryMailPlugin: "outlook" },
        update: { primaryMailPlugin: "outlook" },
      });
    }
    await expect(
      x.api.unsnooze({ threadId: x.threadId, revision: event.revision }),
    ).rejects.toThrow();
    if (change === "disabled")
      await expect(x.api.snoozedThreads()).rejects.toThrow();
    else expect(await x.api.snoozedThreads()).toEqual([]);
    advance();
    await wake(event);
    await tick();
    expect(f.http).toHaveBeenCalledTimes(2);
    expect(x.writes).toEqual([archive]);
    expect((await x.row()).wokenAt).toBeNull();
    expect((await receipt(event.revision))?.restored_at).toBeNull();
  },
);

it.each(["missing", "wrong-thread", "incomplete"] as const)(
  "does not arm a wake on %s archive evidence",
  async (proof) => {
    const x = await setup();
    x.fixture.proof = proof;
    await expect(x.api.snooze(x.request())).rejects.toThrow();
    expect((await x.row()).status).toBe("uncertain");
    for (let sweep = 0; sweep < 5; sweep++) {
      advance();
      await recoverSnoozes();
    }
    expect(x.fixture.reads).toBeGreaterThan(1);
    expect(x.fixture.reads).toBeLessThanOrEqual(4);
    expect(x.writes).toEqual([archive]);
    expect(f.send).not.toHaveBeenCalled();
    expect((await x.row()).status).toBe("uncertain");
  },
);

it.each(["before", "after"] as const)(
  "resolves a timeout %s archive only from label proof",
  async (timeout) => {
    const x = await setup();
    x.fixture.timeout = timeout;
    if (timeout === "before") {
      await expect(x.api.snooze(x.request())).rejects.toThrow();
      expect(f.send).not.toHaveBeenCalled();
    } else await x.create();
    expect(x.fixture.reads).toBe(1);
    expect(x.writes).toEqual([archive]);
    x.fixture.timeout = "none";
    advance();
    await tick();
    expect(x.effects).toEqual(timeout === "before" ? [] : [archive, wakeUp]);
    expect(x.writes).toEqual(
      timeout === "before" ? [archive] : [archive, wakeUp],
    );
    expect((await x.row()).status).toBe(
      timeout === "before" ? "uncertain" : "woken",
    );
  },
);

it.each(["before", "after"] as const)(
  "does not repeat a wake on timeout %s effect, even on late replay",
  async (timeout) => {
    const x = await setup();
    const event = await x.create();
    advance();
    x.fixture.timeout = timeout;
    await wake(event);
    expect(x.fixture.reads).toBe(2);
    expect((await x.row()).status).toBe(
      timeout === "before" ? "uncertain" : "woken",
    );
    x.fixture.timeout = "none";
    await wake(event);
    advance();
    await tick();
    expect(x.effects).toEqual(
      timeout === "before" ? [archive] : [archive, wakeUp],
    );
    expect(x.writes).toEqual([archive, wakeUp]);
    expect((await x.row()).status).toBe(
      timeout === "before" ? "uncertain" : "woken",
    );
    expect(!!(await receipt(event.revision))?.restored_at).toBe(
      timeout === "after",
    );
  },
);

it("reconciles an interrupted restore via delayed readback only and rechecks the account first", async () => {
  const x = await setup();
  const event = await x.create();
  advance();
  x.fixture.timeout = "after";
  x.fixture.proof = "unavailable";
  await wake(event);
  expect((await x.row()).status).toBe("uncertain");
  x.fixture.timeout = "none";
  x.fixture.proof = "ok";
  await wake(event);
  await recoverSnoozes();
  expect(x.fixture.reads).toBe(2);
  advance();
  await tick();
  expect(x.fixture.reads).toBe(3);
  expect((await x.row()).status).toBe("woken");
  expect(x.writes).toEqual([archive, wakeUp]);
});

it("never reads through a replacement account to settle an old unknown outcome", async () => {
  const x = await setup();
  const event = await x.create();
  x.fixture.timeout = "after";
  x.fixture.proof = "unavailable";
  await expect(
    x.api.unsnooze({ threadId: x.threadId, revision: event.revision }),
  ).rejects.toThrow();
  expect((await x.row()).status).toBe("uncertain");
  x.fixture.timeout = "none";
  x.fixture.proof = "ok";
  await x.rebind();
  advance();
  await tick();
  await wake(event);
  expect(x.fixture.reads).toBe(2);
  expect(x.writes).toEqual([archive, restore]);
  expect((await receipt(event.revision))?.restored_at).toBeNull();
});

async function approveSnooze(
  x: Awaited<ReturnType<typeof setup>>,
  delay = 600_000,
) {
  const draft = x.request(delay);
  const action = await propose({
    data: {
      userId: x.userId,
      kind: "snooze_thread",
      channel: "web",
      status: "pending",
      corsairOperationPath: OPERATION_PATH.snooze_thread,
      draftPayload: draft,
    },
  });
  const chat = {
    userId: x.userId,
    conversationId: action.conversationId!,
    workspace: null,
  };
  const message = (
    role: string,
    content: string,
    offset: number,
    summaryAfterId?: string,
  ) =>
    db.chatMessage.create({
      data: {
        conversationId: chat.conversationId,
        role,
        content,
        createdAt: new Date(Date.now() + offset),
        summaryAfterId,
      },
    });
  const request = await message("user", "Please snooze that thread.", -3000);
  const preview = await question(chat, request.id, [action.id]);
  expect(preview.text).toContain("Snooze");
  const ref = preview.cursor.split("/")[2];
  expect(ref).toBeTruthy();
  await message("assistant", preview.text, -2000, preview.cursor);
  expect(await runApproved(action.taskId!, x.userId)).toBe("skipped");
  expect(f.http).not.toHaveBeenCalled();
  const answer = await message("user", "yes, snooze thread", -1000);
  expect(
    await permissionReply(chat, answer.id, answer.content, ref, true),
  ).toContain("Approved.");
  return {
    action,
    run: () => runApproved(action.taskId!, x.userId),
    recover: () => recoverReceipt(action.taskId!, x.userId),
    result: () =>
      db.pendingAction.findUniqueOrThrow({ where: { id: action.id } }),
    due: draft.snoozeUntil,
    task: () =>
      db.assistantTask.findUniqueOrThrow({ where: { id: action.taskId! } }),
  };
}
it.each(["none", "before parent receipt", "after parent receipt"])(
  "chat approval dispatches once and wakes once with interruption %s",
  async (interruption) => {
    const x = await setup();
    const chat = await approveSnooze(x, 60_000);
    if (interruption === "none") {
      await chat.run();
    } else {
      const record = effects.recordAnswer;
      vi.spyOn(effects, "recordAnswer").mockImplementationOnce(
        async (...args) => {
          if (interruption === "after parent receipt") await record(...args);
          throw Error("Synthetic worker crash");
        },
      );
      await expect(chat.run()).rejects.toThrow("Synthetic worker crash");
      expect((await x.row()).status).toBe("snoozed");
      expect((await chat.result()).status).toBe("executing");
      expect((await chat.task()).state).toBe("verifying");
      // The event and sweep can both beat the parent's 135-second recovery lease.
      vi.setSystemTime(new Date(chat.due));
      await tick();
      expect((await x.row()).status).toBe("snoozed");
      expect(x.writes).toEqual([archive]);
      advance(80_000);
      await chat.recover();
    }
    expect(await chat.result()).toMatchObject({ status: "executed" });
    expect(await chat.task()).toMatchObject({ state: "completed" });
    expect(await chat.run()).toBe("skipped");
    expect(await chat.recover()).toBe("skipped");
    expect(x.writes).toEqual([archive]);
    expect(x.fixture.reads).toBe(1);
    if (interruption === "none") vi.setSystemTime(new Date(chat.due));
    await tick();
    await tick();
    expect((await x.row()).status).toBe("woken");
    expect(x.writes).toEqual([archive, wakeUp]);
    expect(x.fixture.reads).toBe(2);
  },
);

it("does not wake when the approving task has been paused", async () => {
  const x = await setup();
  const chat = await approveSnooze(x);
  await chat.run();
  expect((await chat.result()).status).toBe("executed");
  await db.assistantTask.update({
    where: { id: chat.action.taskId! },
    data: { paused: true },
  });
  vi.setSystemTime(new Date(chat.due));
  await tick();
  advance();
  await tick();
  expect(x.writes).toEqual([archive]);
  expect((await x.row()).wokenAt).toBeNull();
});

it("rechecks the account between loading a token and dispatch", async () => {
  const x = await setup();
  const event = await x.create();
  f.token.mockImplementationOnce(async () => {
    await x.rebind();
    return "fictional";
  });
  advance();
  await wake(event);
  await tick();
  expect(f.http).toHaveBeenCalledTimes(2);
  expect(x.writes).toEqual([archive]);
  expect((await x.row()).wokenAt).toBeNull();
});
