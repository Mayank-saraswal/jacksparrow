import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, it, expect, vi } from "vitest";
import { db } from "@/server/db";
import { propose, runApproved, recoverReceipt } from "@/server/agent/approval";
import { permissionReply, question } from "@/server/agent/permission";
import { executeBulk } from "@/server/agent/bulk-receipts";
import { OPERATION_PATH } from "@/lib/pending-kinds";

const f = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (
    !url ||
    !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w+$/.test(url)
  )
    throw Error("Disposable loopback database required");
  process.env.DATABASE_URL = process.env.DIRECT_URL = url;
  const wire = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
  vi.stubGlobal("fetch", wire);
  return {
    send: vi.fn().mockResolvedValue({}),
    connected: true,
    owner: "",
    wire,
    token: vi.fn<() => Promise<string>>(),
    modify: vi.fn<(id: string, body: unknown) => Promise<Response>>(),
    get: vi.fn<(id: string) => Promise<Response>>(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({
  env: { NODE_ENV: "test", APP_URL: "http://localhost" },
}));
vi.mock("@/server/audit", () => ({ audit: vi.fn() }));
vi.mock("@/inngest/client", () => ({ inngest: { send: f.send } }));
vi.mock("@/server/corsair", () => {
  const getTenant = (userId: string) => {
    if (userId !== f.owner) throw Error("Wrong tenant");
    const keys = { get_access_token: f.token };
    return {
      gmail: { keys, api: { threads: { modify: f.modify, get: f.get } } },
      outlook: { keys },
    };
  };
  return {
    getTenant,
    getTenantFor: ({ userId }: { userId: string }) => getTenant(userId),
    getConnectionStatus: async () => ({
      gmail: f.connected ? "connected" : "not_connected",
      outlook: f.connected ? "connected" : "not_connected",
    }),
    tenantId: ({ userId }: { userId: string }) => userId,
    parseTenantId: (userId: string) => ({ kind: "user", userId }),
  };
});
beforeEach(() => {
  f.owner = randomUUID();
  f.connected = true;
  f.token.mockReset().mockResolvedValue("fictional");
  f.modify.mockReset().mockImplementation(async (id) => Response.json({ id }));
  f.get.mockReset().mockImplementation(async (id) => thread(id));
  f.wire.mockReset().mockImplementation(async (input, init) => {
    const url = new URL(input),
      match = /^\/gmail\/v1\/users\/me\/threads\/([a-z0-9]+)(\/modify)?$/.exec(
        url.pathname,
      );
    if (
      url.origin !== "https://gmail.googleapis.com" ||
      !match ||
      init.redirect !== "error" ||
      init.cache !== "no-store" ||
      !init.signal
    )
      throw Error("Unexpected route");
    if (match[2] && init.method === "POST" && typeof init.body === "string")
      return f.modify(match[1]!, JSON.parse(init.body) as unknown);
    if (
      !match[2] &&
      init.method === "GET" &&
      url.search === "?format=minimal&fields=id,messages(id,threadId,labelIds)"
    )
      return f.get(match[1]!);
    throw Error("Unexpected operation");
  });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await db.$disconnect();
});

const thread = (id: string, labelIds = ["Label_1"]) =>
  Response.json({ id, messages: [{ id: "m1", threadId: id, labelIds }] });
type Kind = "bulk_archive" | "bulk_label";
async function approve(
  kind: Kind,
  threadIds = ["aa11", "bb22"],
  plugin = "gmail",
  labels = { addLabels: ["Label_1"], removeLabels: ["UNREAD"] },
  workspace: string | null = null,
) {
  const userId = f.owner,
    account = randomUUID();
  await db.user.create({ data: { id: userId } });
  await db.corsairAccount.create({
    data: {
      id: account,
      tenantId: userId,
      integration: { create: { id: randomUUID(), name: plugin } },
    },
  });
  if (workspace)
    await db.organization.create({
      data: {
        id: workspace,
        name: "Fictional",
        memberships: { create: { userId } },
      },
    });
  const a = await propose({
    workspace,
    data: {
      userId,
      kind,
      channel: "web",
      status: "pending",
      corsairOperationPath: OPERATION_PATH[kind],
      draftPayload: { threadIds, ...(kind === "bulk_label" && labels) },
    },
  });
  const chat = { userId, conversationId: a.conversationId!, workspace };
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
  const request = await message("user", "Review my draft", -3000);
  const preview = await question(chat, request.id, [a.id]);
  const ref = preview.cursor.split("/")[2];
  expect(ref).toBeTruthy();
  const prompt = await message(
    "assistant",
    preview.text,
    -2000,
    preview.cursor,
  );
  const answer = await message(
    "user",
    "yes, " + kind.replaceAll("_", " "),
    -1000,
  );
  expect(
    await permissionReply(chat, answer.id, answer.content, ref, true),
  ).toContain("Approved.");
  return {
    a,
    account,
    prompt,
    userId,
    run: () => runApproved(a.taskId!, userId),
    recover: () => recoverReceipt(a.taskId!, userId),
    due: () =>
      db.assistantTask.update({
        where: { id: a.taskId! },
        data: { leaseUntil: new Date(0) },
      }),
    task: () =>
      db.assistantTask.findUniqueOrThrow({ where: { id: a.taskId! } }),
    phases: async () =>
      (
        await db.$queryRaw<
          { item: string }[]
        >`SELECT ordinal::text||':'||phase AS item FROM assistant_bulk_receipts WHERE action_id=${a.id} ORDER BY ordinal,phase`
      ).map((r) => r.item),
    result: () => db.pendingAction.findUniqueOrThrow({ where: { id: a.id } }),
  };
}

it.each(["bulk_archive", "bulk_label"] as const)(
  "never completes %s on provider failures or dispatches later items",
  async (kind) => {
    const x = await approve(kind);
    f.modify.mockRejectedValue(Error("Unconfirmed"));
    f.get.mockRejectedValue(Error("Unavailable"));
    expect(await x.run()).toBe("uncertain");
    const task = await x.task();
    expect(task.state).toBe("verifying");
    expect(task.result).toContain("0/2");
    expect(await x.recover()).toBe("skipped");
    await x.due();
    expect(await x.recover()).toBe("uncertain");
    const result = await x.result();
    expect({
      writes: f.modify.mock.calls.length,
      status: result.status,
    }).toEqual({ writes: 1, status: "uncertain" });
    expect(await x.run()).toBe("skipped");
    expect(f.modify).toHaveBeenCalledTimes(1);
    expect(f.get).toHaveBeenCalledTimes(2);
    expect(await x.phases()).toEqual(["0:dispatch", "0:uncertain"]);
  },
);

it.each(["bulk_label", "bulk_archive"] as const)(
  "verifies %s once per item via scoped admission and immutable receipts",
  async (kind) => {
    const x = await approve(kind);
    expect(await runApproved(x.a.taskId!, randomUUID())).toBe("skipped");
    await Promise.all([x.run(), x.run()]);
    const result = await x.result();
    expect(result.status).toBe("executed");
    expect(result.outcome).toContain("2 threads");
    const body =
      kind === "bulk_archive"
        ? { addLabelIds: [], removeLabelIds: ["INBOX"] }
        : { addLabelIds: ["Label_1"], removeLabelIds: ["UNREAD"] };
    expect(f.modify.mock.calls).toEqual([
      ["aa11", body],
      ["bb22", body],
    ]);
    expect(f.get.mock.calls).toEqual([["aa11"], ["bb22"]]);
    expect(await x.phases()).toEqual([
      "0:dispatch",
      "0:verified",
      "1:dispatch",
      "1:verified",
    ]);
    const slots = await db.$queryRaw<
      { operation: string }[]
    >`SELECT operation FROM assistant_slots WHERE owner_id=${x.userId} AND root_kind='effect' AND sent AND provider='gmail' ORDER BY started_at`;
    expect(slots.map((r) => r.operation)).toEqual([
      "write",
      "verify",
      "write",
      "verify",
    ]);
    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRaw`UPDATE assistant_bulk_receipts SET ordinal=5 WHERE action_id=${x.a.id} AND ordinal=0`;
      }),
    ).rejects.toThrow(/immutable/);
    expect(await x.recover()).toBe("skipped");
    expect(await x.run()).toBe("skipped");
    expect(f.wire).toHaveBeenCalledTimes(4);
    await db.pendingAction.delete({ where: { id: x.a.id } });
    expect(await x.phases()).toEqual([]);
  },
);

it("reconciles a missing last response after restart without replaying either write", async () => {
  const x = await approve("bulk_label");
  f.modify
    .mockResolvedValueOnce(Response.json({}))
    .mockRejectedValueOnce(Error("Lost response"));
  f.get
    .mockResolvedValueOnce(thread("aa11"))
    .mockRejectedValueOnce(Error("Offline"));
  expect(await x.run()).toBe("uncertain");
  expect((await x.task()).result).toContain("1/2");
  await x.due();
  await db.$disconnect();
  await Promise.all([x.recover(), x.recover(), x.run()]);
  expect(await x.result()).toMatchObject({ status: "executed" });
  expect(f.modify).toHaveBeenCalledTimes(2);
  expect(f.get.mock.calls).toEqual([["aa11"], ["bb22"], ["bb22"]]);
  expect(await x.phases()).toEqual([
    "0:dispatch",
    "0:verified",
    "1:dispatch",
    "1:uncertain",
    "1:verified",
  ]);
});

it("keeps a truthful partial outcome when an earlier thread is verified late but a later thread never ran", async () => {
  const x = await approve("bulk_archive", ["aa11", "bb22", "cc33"]);
  f.get
    .mockResolvedValueOnce(thread("aa11"))
    .mockResolvedValueOnce(thread("bb22", ["INBOX"]));
  expect(await x.run()).toBe("uncertain");
  expect((await x.task()).result).toContain("1/3");
  await x.due();
  expect(await x.recover()).toBe("uncertain");
  const result = await x.result();
  expect(result.status).toBe("uncertain");
  expect(result.outcome).toContain("2/3");
  expect(f.modify.mock.calls.map(([id]) => id)).toEqual(["aa11", "bb22"]);
  expect(f.get.mock.calls).toEqual([["aa11"], ["bb22"], ["bb22"]]);
});

it("fences a late worker after lease takeover even if the dispatched change succeeded", async () => {
  const x = await approve("bulk_archive");
  let recovered = false;
  f.modify.mockImplementationOnce(async () => {
    await x.due();
    await x.recover();
    recovered = true;
    return Response.json({ id: "aa11" });
  });
  await x.run();
  expect(recovered).toBe(true);
  expect(await x.task()).toMatchObject({ state: "failed", attempts: 2 });
  const result = await x.result();
  expect(result.status).toBe("uncertain");
  expect(result.outcome).toContain("1/2");
  expect(f.modify).toHaveBeenCalledTimes(1);
  expect(f.get).toHaveBeenCalledTimes(1);
  expect(await x.phases()).toEqual(["0:dispatch", "0:verified"]);
});

it.each([
  "account",
  "disconnected",
  "deletion epoch",
  "preview",
  "membership",
  "revision",
  "expiry",
  "cancel",
])(
  "rechecks %s after dispatch and before provider reads, further writes and recovery",
  async (change) => {
    const orgId = randomUUID();
    const x = await approve("bulk_label", undefined, "gmail", undefined, orgId);
    f.modify.mockImplementationOnce(async (id) => {
      if (change === "account")
        await db.corsairAccount.update({
          where: { id: x.account },
          data: { updatedAt: new Date(Date.now() + 1000) },
        });
      if (change === "disconnected") f.connected = false;
      // Isolate the canceled-deletion epoch from the independent pause/version
      // fences so a restored worker cannot inherit the old proof.
      if (change === "deletion epoch")
        await db.$executeRaw`UPDATE users SET deletion_version=gen_random_uuid() WHERE id=${x.userId}`;
      if (change === "membership")
        await db.membership.update({
          where: { orgId_userId: { orgId, userId: x.userId } },
          data: { role: "admin" },
        });
      if (change === "preview")
        await db.chatMessage.update({
          where: { id: x.prompt.id },
          data: { content: "Changed" },
        });
      if (change === "revision")
        await db.assistantTask.update({
          where: { id: x.a.taskId! },
          data: { version: { increment: 1 } },
        });
      if (change === "expiry")
        await db.assistantTask.update({
          where: { id: x.a.taskId! },
          data: { expiresAt: new Date(0) },
        });
      if (change === "cancel")
        await db.assistantTask.update({
          where: { id: x.a.taskId! },
          data: { state: "canceled", version: { increment: 1 } },
        });
      return Response.json({ id });
    });
    await x.run();
    await x.due();
    await x.recover();
    expect(f.modify).toHaveBeenCalledTimes(1);
    expect(f.get).not.toHaveBeenCalled();
    expect((await x.result()).status).not.toBe("executed");
    expect(await x.phases()).not.toContain("0:verified");
  },
);

it("rejects wrong-scope handler calls and token acquisition racing with grant revocation before the first write", async () => {
  const x = await approve("bulk_archive");
  await expect(
    executeBulk(
      x.userId,
      x.a.kind,
      x.a.draftPayload,
      x.a.id,
      x.a.binding!,
      x.a.expiresAt!,
    ),
  ).rejects.toThrow();
  f.token.mockImplementationOnce(async () => {
    f.connected = false;
    return "fictional";
  });
  expect(await x.run()).toBe("blocked");
  expect(await x.phases()).toEqual([]);
  expect(f.wire).not.toHaveBeenCalled();
});

it.each([
  "missing labels",
  "wrong thread",
  "empty",
  "duplicate",
  "partial",
  "truncated",
])("rejects %s instead of trusting HTTP success", async (fault) => {
  const x = await approve("bulk_label", ["aa11"]);
  const m = { id: "m1", threadId: "aa11", labelIds: ["Label_1"] };
  const messages =
    fault === "missing labels"
      ? [{ id: "m1", threadId: "aa11" }]
      : fault === "wrong thread"
        ? [{ ...m, threadId: "other" }]
        : fault === "empty"
          ? []
          : fault === "duplicate"
            ? [m, m]
            : fault === "partial"
              ? [m, { ...m, id: "m2", labelIds: ["UNREAD"] }]
              : [m];
  f.get.mockImplementation(async () =>
    Response.json({
      id: "aa11",
      messages,
      ...(fault === "truncated" && { nextPageToken: "more" }),
    }),
  );
  expect(await x.run()).toBe("uncertain");
  expect(await x.phases()).toEqual(["0:dispatch", "0:uncertain"]);
});

it.each([
  ["gmail", 18],
  ["outlook", 12],
  ["gmail", 0],
] as const)(
  "rejects invalid %s batch %d before approval",
  async (plugin, n) => {
    const ids = n ? Array.from({ length: n }, (_, i) => "t" + i) : ["a", "a"];
    await expect(approve("bulk_archive", ids, plugin)).rejects.toThrow(
      /distinct threads/,
    );
    expect(f.wire).not.toHaveBeenCalled();
  },
);

it("rejects trash or spam as evidence that a thread was archived", async () => {
  const x = await approve("bulk_archive", ["aa11"]);
  f.get
    .mockResolvedValueOnce(thread("aa11", ["TRASH"]))
    .mockResolvedValueOnce(thread("aa11", ["SPAM"]));
  expect(await x.run()).toBe("uncertain");
  await x.due();
  expect(await x.recover()).toBe("uncertain");
  expect(f.modify).toHaveBeenCalledTimes(1);
  expect(await x.phases()).toEqual(["0:dispatch", "0:uncertain"]);
});

it.each(["../path", "a'b", "bad\nvalue"])(
  "fails closed on unscoped targets %j",
  async (id) => {
    const x = await approve("bulk_archive", [id]);
    expect(await x.run()).toBe("blocked");
    expect(f.token).not.toHaveBeenCalled();
    expect(f.wire).not.toHaveBeenCalled();
  },
);
it.each(["TRASH", "SPAM", "UNREAD"])(
  "refuses destructive or contradictory label changes %s",
  async (label) => {
    const x = await approve("bulk_label", ["aa11"], "gmail", {
      addLabels: [label],
      removeLabels: ["UNREAD"],
    });
    expect(await x.run()).toBe("blocked");
    expect(f.wire).not.toHaveBeenCalled();
  },
);

const row = {
  id: "X1",
  conversationId: "aa11",
  parentFolderId: "inbox",
  categories: ["Keep", "UNREAD"],
  "@odata.etag": 'W/"abc"',
};
it.each(["bulk_archive", "bulk_label"] as const)(
  "verifies Outlook %s by matching exact immutable IDs and desired state, not batch status",
  async (kind) => {
    const x = await approve(kind, ["aa11"], "outlook");
    const archive = kind === "bulk_archive",
      target = archive
        ? { ...row, parentFolderId: "archive-id" }
        : { ...row, categories: ["Keep", "Label_1"] };
    f.wire.mockResolvedValueOnce(Response.json({ value: [row] }));
    if (archive)
      f.wire.mockResolvedValueOnce(Response.json({ id: "archive-id" }));
    f.wire
      .mockRejectedValueOnce(Error("Dropped batch response"))
      .mockResolvedValueOnce(Response.json({ value: [target] }));
    expect(await x.run()).toMatchObject({ ok: true });
    expect(await x.phases()).toEqual(["0:dispatch", "0:verified"]);
    const actions = f.wire.mock.calls.filter(
      ([, init]) => init.method === "POST",
    );
    expect(actions).toHaveLength(1);
    expect(actions[0]![0]).toBe("https://graph.microsoft.com/v1.0/$batch");
    const body = actions[0]![1].body;
    if (typeof body !== "string") throw Error("Missing batch");
    expect(JSON.parse(body)).toMatchObject({
      requests: [
        {
          headers: {
            "If-Match": row["@odata.etag"],
            Prefer: 'IdType="ImmutableId"',
          },
          body: archive
            ? { destinationId: "archive-id" }
            : { categories: ["Keep", "Label_1"] },
        },
      ],
    });
  },
);

it.each(["paged", "wrong thread", "no items", "too many", "missing etag"])(
  "denies Outlook %s before any mutation",
  async (invalid) => {
    const x = await approve("bulk_archive", ["aa11"], "outlook");
    const value =
      invalid === "wrong thread"
        ? [{ ...row, conversationId: "other" }]
        : invalid === "no items"
          ? []
          : invalid === "too many"
            ? Array.from({ length: 21 }, (_, i) => ({ ...row, id: "m" + i }))
            : invalid === "missing etag"
              ? [{ ...row, "@odata.etag": undefined }]
              : [row];
    f.wire.mockResolvedValueOnce(
      Response.json({
        value,
        ...(invalid === "paged" && { "@odata.nextLink": "more" }),
      }),
    );
    expect(await x.run()).toBe("blocked");
    expect(f.wire.mock.calls.map(([, init]) => init.method)).toEqual(["GET"]);
    expect(await x.phases()).toEqual([]);
  },
);

it("never infers an Outlook receipt from a changed set of messages, even with the desired categories", async () => {
  const x = await approve("bulk_label", ["aa11"], "outlook");
  f.wire
    .mockResolvedValueOnce(Response.json({ value: [row] }))
    .mockResolvedValueOnce(Response.json({ responses: [{ status: 200 }] }))
    .mockImplementation(async () =>
      Response.json({
        value: [{ ...row, id: "X2", categories: ["Keep", "Label_1"] }],
      }),
    );
  expect(await x.run()).toBe("uncertain");
  await x.due();
  expect(await x.recover()).toBe("uncertain");
  expect(f.wire.mock.calls.map(([, init]) => init.method)).toEqual([
    "GET",
    "POST",
    "GET",
    "GET",
  ]);
});
