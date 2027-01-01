import { afterAll, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db";
import { accountRouter } from "@/server/api/routers/account";
import { GET, POST } from "@/app/api/account/export/route";
import { editMemory, forget } from "@/server/memory/records";
import {
  accountDelete,
  accountExport,
  accountDeletionSweep,
  maintainExports,
} from "@/inngest/jobs/gdpr";
const f = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (
    !url ||
    !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w+$/.test(url)
  )
    throw Error("Use a disposable test database");
  process.env.DATABASE_URL = process.env.DIRECT_URL = url;
  return {
    tenant: vi.fn(),
    org: null as string | null,
    hint: vi.fn(),
    generate: vi.fn(),
    detail: vi.fn(),
    legacy: vi.fn().mockResolvedValue(undefined),
    verified: vi.fn(),
    embed: vi.fn(),
    objects: new Map<string, string>(),
    absent: new Set<string>(),
    actor: "",
    session: "fictional-export-session",
    impersonator: undefined as object | undefined,
    mail: "owner@example.test",
    drop: vi.fn(),
    send: vi.fn().mockResolvedValue({}),
    audit: vi.fn(),
    upload: vi.fn(),
    read: vi.fn(),
    remove: vi.fn(),
  };
});
vi.mock("@clerk/nextjs/webhooks", () => ({ verifyWebhook: f.verified }));
vi.mock("@/server/billing/entitlements", () => ({
  ownerForContext: () => ({}),
  assertWithinLimit: vi.fn(),
  incrementUsage: vi.fn(),
}));
vi.mock("@/server/embeddings", () => ({
  embedText: f.embed,
  embedBatch: f.embed,
  toVectorLiteral: (v: number[]) => JSON.stringify(v),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({
  env: { NODE_ENV: "test", APP_URL: "http://localhost" },
}));
vi.mock("@/server/audit", () => ({ audit: f.audit, auditSystem: f.audit }));
vi.mock("@/server/corsair", () => ({
  getTenant: vi.fn(),
  getTenantFor: f.tenant,
}));
vi.mock("@/server/models", () => ({
  aiAvailable: false,
  SUMMARY_MODEL: "fixture",
}));
vi.mock("@/server/summary", () => ({
  generateThreadSummary: f.generate,
  getThreadEntityVersion: async () => "v1",
}));
vi.mock("@/server/mail/provider", () => ({
  resolveMailPlugin: async () => "gmail",
  getMailProvider: () => ({ getThreadDetail: f.detail }),
}));
vi.mock("@/server/live", () => ({
  subscribe: (cb: () => void) => {
    f.hint.mockImplementation(cb);
    return () => f.hint.mockReset();
  },
}));
vi.mock("@/server/observability/sentry", () => ({ captureException: vi.fn() }));
vi.mock("@/server/observability/pagerduty", () => ({ pageOnCall: vi.fn() }));
vi.mock("@/server/gmail", async (original) => ({
  ...(await original<typeof import("@/server/gmail")>()),
  threadPreview: vi.fn(),
}));
vi.mock("@/server/storage", () => ({
  storePart: f.upload,
  getPart: f.read,
  purgeParts: f.remove,
  purgeLegacyExports: f.legacy,
}));
vi.mock("@clerk/nextjs/server", () => ({
  auth: () => ({
    userId: f.actor,
    orgId: f.org,
    sessionId: f.session,
    actor: f.impersonator,
  }),
  clerkClient: () => ({
    users: {
      getUser: async (id: string) => {
        if (f.absent.has(id))
          throw { status: 404, errors: [{ code: "resource_not_found" }] };
        return {
          id,
          primaryEmailAddressId: "primary",
          emailAddresses: [
            {
              id: "primary",
              emailAddress: f.mail,
              verification: { status: "verified" },
            },
          ],
        };
      },
      deleteUser: f.drop,
    },
  }),
}));
vi.mock("@/inngest/client", () => ({
  inngest: {
    send: f.send,
    createFunction: (_: unknown, handler: unknown) => handler,
  },
}));
const caller = (userId: string) =>
  accountRouter.createCaller({
    userId,
    db,
    orgId: null,
    orgRole: null,
    strategy: null,
    ip: null,
    userAgent: null,
    headers: new Headers(),
  });
const run = async (job: unknown, data: unknown, history: unknown[] = []) => {
  const step = {
    run: async (_: string, fn: () => Promise<unknown>) => {
      const v = await fn();
      history.push(v);
      return v;
    },
    sendEvent: (_: string, event: unknown) => f.send(event),
  };
  return (job as (arg: unknown) => Promise<unknown>)({ event: { data }, step });
};
async function owner() {
  const id = randomUUID();
  await db.user.create({ data: { id } });
  return id;
}
afterAll(async () => {
  await db.$disconnect();
});
f.upload.mockImplementation(async (k: string, v: string) => {
  f.objects.set(k, v);
});
f.read.mockImplementation(async (k: string) => f.objects.get(k));
f.remove.mockImplementation(async (dir: string) => {
  for (const k of f.objects.keys())
    if (k.startsWith(dir + "/")) f.objects.delete(k);
});
f.drop.mockImplementation(async (id: string) => {
  f.absent.add(id);
});
const get = (id: string, suffix = "") =>
  GET(new Request("http://localhost/api/account/export?ticket=" + id + suffix));
async function due(userId: string, ticket: string) {
  await db.user.update({
    where: { id: userId },
    data: { deletionScheduledAt: new Date(0) },
  });
  await db.$executeRaw`UPDATE privacy_erasure SET due=to_timestamp(0),retry_at=now() WHERE ticket=${ticket}::uuid`;
}
const retry = (ticket: string) =>
  db.$executeRaw`UPDATE privacy_erasure SET retry_at=now() WHERE ticket=${ticket}::uuid`;
it("M3 export keeps personal text out of durable job history, exceeds both historical caps and enforces scoped HTTP pages", async () => {
  const userId = await owner(),
    foreign = await owner();
  await db.$executeRaw`INSERT INTO thread_summaries(id,user_id,thread_id,entity_version,summary)
 SELECT gen_random_uuid()::text,${userId},i::text,'v1','synthetic-private-text' FROM generate_series(1,5001)i`;
  await db.$executeRaw`INSERT INTO audit_logs(id,actor_user_id,action,target_type,meta)
 SELECT gen_random_uuid()::text,${userId},'account.read','account','{"token":"synthetic-private-text"}'::jsonb FROM generate_series(1,10001)i`;
  await db.auditLog.create({
    data: {
      actorUserId: userId,
      orgId: randomUUID(),
      action: "workspace-only",
      targetType: "org",
    },
  });
  await db.chatConversation.create({
    data: {
      userId: foreign,
      title: "other",
      messages: { create: { role: "user", content: "foreign" } },
    },
  });
  await db.chatConversation.create({
    data: {
      userId,
      workspace: randomUUID(),
      title: "org",
      messages: { create: { role: "user", content: "foreign" } },
    },
  });
  await db.chatConversation.create({
    data: {
      userId,
      title: "test",
      messages: {
        create: { role: "user", content: "password=synthetic-private-text" },
      },
    },
  });
  const note = await db.assistantMemory.create({
    data: {
      userId,
      kind: "fact",
      source: "test",
      text: "synthetic-private-text",
    },
  });
  const { ticket } = await caller(userId).exportData();
  const data = f.send.mock.calls.at(-1)?.[0].data;
  expect(data).toEqual({ ticket });
  const h: unknown[] = [];
  expect(await run(accountExport, data, h)).toEqual({ state: "ready" });
  expect(JSON.stringify(h)).not.toMatch(
    /synthetic-private-text|owner@example|account.read|https:/,
  );
  expect(JSON.stringify(h).length).toBeLessThan(2000);
  f.actor = foreign;
  expect((await get(ticket)).status).toBe(404);
  f.actor = userId;
  expect((await get(ticket, "&page=-1")).status).toBe(400);
  expect((await get(ticket, "&page=1")).status).toBe(200);
  const r = await get(ticket);
  expect(r.headers.get("Cache-Control")).toContain("no-store");
  const text = await r.text();
  expect(text).not.toMatch(/synthetic-private-text|workspace-only|foreign/);
  const pages = JSON.parse(text) as { kind: string; records: unknown[] }[];
  const rows = (k: string) =>
    pages.filter((p) => p.kind === k).flatMap((p) => p.records);
  expect(rows("audit")).toHaveLength(10001);
  expect(rows("summaries")).toHaveLength(5001);
  expect(rows("messages")).toHaveLength(1);
  expect(rows("memory")).toHaveLength(1);
  expect(pages.every((p) => p.records.length <= 250)).toBe(true);
  f.read.mockResolvedValueOnce("tampered");
  expect((await get(ticket)).status).toBe(404);
  f.read.mockImplementationOnce(async (k: string) => {
    await db.assistantMemory.delete({ where: { id: note.id } });
    return f.objects.get(k);
  });
  expect((await get(ticket)).status).toBe(404);
  expect((await caller(userId).exportStatus())?.state).toBe("expired");
  await maintainExports();
  expect(f.objects.size).toBe(0);
}, 60000);
it("M3 never reports deletion when a local FK or identity service fails", async () => {
  const userId = await owner();
  const { ticket } = await caller(userId).requestDeletion({
    version: (await caller(userId).deletionStatus()).version!,
    confirmEmail: f.mail,
  });
  await due(userId, ticket);
  await db.$executeRawUnsafe(
    "CREATE TABLE m3_guard(owner text REFERENCES users(id))",
  );
  await db.$executeRaw`INSERT INTO m3_guard VALUES(${userId})`;
  try {
    expect(await run(accountDelete, { userId })).toEqual({ state: "inactive" });
    expect(await run(accountDelete, { ticket })).toEqual({ state: "partial" });
    expect(await caller(userId).deletionStatus()).toMatchObject({
      stage: "local",
      reason: "local",
    });
    expect(f.drop).not.toHaveBeenCalled();
    expect(await db.user.count({ where: { id: userId } })).toBe(1);
  } finally {
    await db.$executeRawUnsafe("DROP TABLE m3_guard");
  }
  await retry(ticket);
  f.drop.mockRejectedValueOnce(Error("lost before acceptance"));
  expect(await run(accountDelete, { ticket })).toEqual({ state: "partial" });
  expect(await caller(userId).deletionStatus()).toMatchObject({
    stage: "identity",
    reason: "identity",
  });
  expect(await db.user.count({ where: { id: userId } })).toBe(0);
  await expect(
    db.user.upsert({
      where: { id: userId },
      update: {},
      create: { id: userId },
    }),
  ).rejects.toThrow();
  await expect(
    db.linkCode.create({
      data: {
        userId,
        code: randomUUID(),
        channel: "telegram",
        expiresAt: new Date(),
      },
    }),
  ).rejects.toThrow();
  await retry(ticket);
  f.drop.mockImplementationOnce(async (id: string) => {
    f.absent.add(id);
    throw Error("lost after acceptance");
  });
  const states = await Promise.all([
    run(accountDelete, { ticket }),
    run(accountDelete, { ticket }),
  ]);
  expect(states).toContainEqual({ state: "done" });
  expect(states).toContainEqual({ state: "inactive" });
  expect(await run(accountDelete, { ticket })).toEqual({ state: "inactive" });
  expect(f.drop).toHaveBeenCalledTimes(2);
  await expect(db.user.create({ data: { id: userId } })).rejects.toThrow();
});
it("M3 verified email, grace, cancellation, stale wake and local-only cleanup", async () => {
  const u = await owner(),
    other = await owner(),
    orgId = randomUUID();
  const a = caller(u);
  await db.organization.create({
    data: {
      id: orgId,
      name: "Test",
      memberships: { create: [{ userId: u }, { userId: other }] },
    },
  });
  const fixture = (tenantId: string) =>
    db.corsairAccount.create({
      data: {
        id: randomUUID(),
        tenantId,
        integration: { create: { id: randomUUID(), name: "gmail" } },
      },
    });
  await fixture(u);
  await fixture("org:" + orgId);
  await expect(
    a.requestDeletion({
      version: (await a.deletionStatus()).version!,
      confirmEmail: "someone@example.test",
    }),
  ).rejects.toThrow();
  const request = {
    version: (await a.deletionStatus()).version!,
    confirmEmail: f.mail,
  };
  const one = await a.requestDeletion(request);
  expect(await run(accountDelete, { ticket: one.ticket })).toEqual({
    state: "inactive",
  });
  await expect(
    caller(other).cancelDeletion({ ticket: one.ticket }),
  ).rejects.toThrow();
  await a.cancelDeletion({ ticket: one.ticket });
  await expect(a.requestDeletion(request)).rejects.toThrow();
  const two = await a.requestDeletion({
    version: (await a.deletionStatus()).version!,
    confirmEmail: f.mail,
  });
  await expect(a.cancelDeletion({ ticket: one.ticket })).rejects.toThrow();
  await due(u, two.ticket);
  await expect(a.cancelDeletion({ ticket: two.ticket })).rejects.toThrow();
  await run(accountDeletionSweep, {});
  expect(f.send).toHaveBeenCalledWith({
    name: "account/delete.execute",
    data: { ticket: two.ticket },
  });
  expect(await run(accountDelete, { ticket: one.ticket })).toEqual({
    state: "inactive",
  });
  expect(await run(accountDelete, { ticket: two.ticket })).toEqual({
    state: "done",
  });
  expect(await db.membership.count({ where: { orgId, userId: other } })).toBe(
    1,
  );
  expect(await db.corsairAccount.count({ where: { tenantId: u } })).toBe(0);
  expect(
    await db.corsairAccount.count({ where: { tenantId: "org:" + orgId } }),
  ).toBe(1);
});
it("M3 failed private storage stays unavailable and blocks identity erasure until cleanup", async () => {
  const u = await owner(),
    a = caller(u);
  f.upload.mockRejectedValueOnce(Error("private body"));
  const exp = await a.exportData();
  expect(
    await run(accountExport, exp.ticket ? { ticket: exp.ticket } : {}),
  ).toEqual({ state: "failed" });
  f.actor = u;
  expect((await get(exp.ticket)).status).toBe(404);
  const { ticket } = await a.requestDeletion({
    version: (await a.deletionStatus()).version!,
    confirmEmail: f.mail,
  });
  await due(u, ticket);
  f.remove.mockRejectedValueOnce(Error("private failure"));
  expect(await run(accountDelete, { ticket })).toEqual({ state: "partial" });
  expect(await a.deletionStatus()).toMatchObject({
    reason: "storage",
    stage: "local",
  });
  expect(f.absent.has(u)).toBe(false);
  await retry(ticket);
  expect(await run(accountDelete, { ticket })).toEqual({ state: "done" });
});
it("M3 signed webhook entry drops stale member events and ignores delayed offboarding on rejoin", async () => {
  const { POST } = await import("@/app/api/webhooks/clerk/route");
  const { clerkMembershipSync } = await import("@/inngest/jobs/orgs");
  const { memberOffboarding } = await import("@/inngest/jobs/offboarding");
  const { NextRequest } = await import("next/server");
  const { liveSession } = await import("@/server/privacy/access");
  const userId = await owner(),
    orgId = randomUUID();
  const req = () =>
    new NextRequest("http://localhost/api/webhooks/clerk", { method: "POST" });
  const webhook = (
    event: string,
    at: number,
    source = "first",
    role = "org:member",
    revision = at,
  ) => {
    f.verified.mockResolvedValueOnce({
      type: "organizationMembership." + event,
      timestamp: at,
      data: {
        organization: { id: orgId },
        public_user_data: { user_id: userId },
        id: source,
        role,
        updated_at: revision,
      },
    });
    return POST(req());
  };
  f.verified.mockRejectedValueOnce(Error("invalid"));
  expect((await POST(req())).status).toBe(400);
  f.send.mockRejectedValueOnce(Error("transport"));
  expect((await webhook("created", 100)).status).toBe(503);
  const before = await liveSession(userId, orgId);
  expect(before).toBeTruthy();
  expect((await webhook("created", 100)).status).toBe(200);
  expect(await liveSession(userId, orgId)).toBe(before);
  await webhook("updated", 110, "first", "org:admin");
  const admin = await liveSession(userId, orgId);
  expect(admin).not.toBe(before);
  await webhook("updated", 130, "first", "org:member", 101);
  expect(await liveSession(userId, orgId)).toBe(admin);
  await webhook("deleted", 140);
  const removal = f.send.mock.calls.at(-1)![0].data;
  await webhook("created", 120);
  expect(await liveSession(userId, orgId)).toBeUndefined();
  await webhook("created", 150, "new", "org:notadmin");
  await webhook("deleted", 160, "first");
  expect(
    (await db.membership.findFirstOrThrow({ where: { userId, orgId } })).role,
  ).toBe("member");
  expect(await run(clerkMembershipSync, removal)).toEqual({ skipped: true });
  expect(await run(memberOffboarding, removal)).toHaveProperty("skipped");
  expect(await liveSession(userId, orgId)).not.toEqual(admin);
});
it.each(["delete", "rotate", "edit", "clean"] as const)(
  "M3 reindex %s while embedding with a private pointer-only checkpoint",
  async (mode) => {
    const { searchEmbeddingsBackfill } = await import("@/inngest/jobs/search");
    const u = await owner();
    const a = await db.corsairAccount.create({
      data: {
        id: randomUUID(),
        tenantId: u,
        integration: { create: { id: randomUUID(), name: "gmail" } },
      },
    });
    const entity = await db.corsairEntity.create({
      data: {
        id: randomUUID(),
        accountId: a.id,
        entityId: "synthetic",
        entityType: "threads",
        version: "one",
        data: { snippet: "synthetic-private-text" },
      },
    });
    f.embed.mockImplementationOnce(async () => {
      if (mode === "rotate")
        await db.corsairAccount.update({
          where: { id: a.id },
          data: { updatedAt: new Date(0) },
        });
      if (mode === "edit")
        await db.corsairEntity.update({
          where: { id: entity.id },
          data: { version: "new" },
        });
      if (mode === "delete") {
        const { ticket } = await caller(u).requestDeletion({
          version: (await caller(u).deletionStatus()).version!,
          confirmEmail: f.mail,
        });
        await due(u, ticket);
        expect(await run(accountDelete, { ticket })).toEqual({ state: "done" });
      }
      return Array(1536).fill(0) as number[];
    });
    const log: unknown[] = [];
    expect(
      await run(searchEmbeddingsBackfill, { clerkUserId: u }, log),
    ).toMatchObject({ indexed: mode === "clean" ? 1 : 0 });
    expect(JSON.stringify(log)).not.toContain("synthetic-private-text");
    expect(await db.emailEmbedding.count({ where: { userId: u } })).toBe(
      mode === "clean" ? 1 : 0,
    );
    if (mode === "delete") {
      expect(await run(searchEmbeddingsBackfill, { clerkUserId: u })).toEqual({
        indexed: 0,
        total: 0,
      });
      expect(await db.user.count({ where: { id: u } })).toBe(0);
    }
    if (mode === "clean") {
      await db.threadSummary.create({
        data: {
          userId: u,
          threadId: "one",
          entityVersion: "one",
          summary: "old",
        },
      });
      await db.corsairEntity.delete({ where: { id: entity.id } });
      await db.corsairAccount.delete({ where: { id: a.id } });
      expect(await db.threadSummary.count({ where: { userId: u } })).toBe(0);
      expect(await db.emailEmbedding.count({ where: { userId: u } })).toBe(0);
    }
  },
);
it("M3 a read after private storage expiry and a duplicate export wake never deliver a second archive", async () => {
  const u = await owner();
  f.actor = u;
  const a = caller(u),
    { ticket } = await a.exportData();
  const results = await Promise.all([
    run(accountExport, { ticket }),
    run(accountExport, { ticket }),
  ]);
  expect(results).toContainEqual({ state: "ready" });
  const pages = (await a.exportStatus())!.pages;
  expect(await a.exportData()).toEqual({ ok: true, ticket });
  expect((await a.exportStatus())?.pages).toBe(pages);
  await db.$executeRaw`UPDATE privacy_exports SET expires=now() WHERE ticket=${ticket}::uuid`;
  expect((await get(ticket)).status).toBe(404);
  expect(await run(accountExport, { ticket })).toEqual({ state: "inactive" });
  await maintainExports();
  expect(await a.exportStatus()).toBeNull();
});
it("M3 active organization hold preserves the local account and the completion fence", async () => {
  const userId = await owner(),
    orgId = randomUUID();
  await db.organization.create({
    data: { id: orgId, name: "Hold", memberships: { create: { userId } } },
  });
  await db.legalHold.create({
    data: { orgId, name: "synthetic", createdByUserId: userId },
  });
  const a = caller(userId),
    { ticket } = await a.requestDeletion({
      version: (await a.deletionStatus()).version!,
      confirmEmail: f.mail,
    });
  await due(userId, ticket);
  expect(await run(accountDelete, { ticket })).toEqual({ state: "partial" });
  expect(await a.deletionStatus()).toMatchObject({
    stage: "local",
    reason: "hold",
  });
  expect(await db.user.count({ where: { id: userId } })).toBe(1);
  expect(f.absent.has(userId)).toBe(false);
});

it("M3 live subscription closes on same-ID rejoin before the next hint", async () => {
  const { GET: subscribe } = await import("@/app/api/live/route");
  const orgId = randomUUID(),
    userId = await owner();
  await db.organization.create({ data: { id: orgId, name: "Fixture" } });
  const data = { id: randomUUID(), userId, orgId };
  await db.membership.create({ data });
  f.actor = userId;
  f.org = orgId;
  const reader = (
    await subscribe(new Request("http://localhost/api/live"))
  ).body!.getReader();
  try {
    expect(new TextDecoder().decode((await reader.read()).value)).toContain(
      "retry:",
    );
    await db.membership.delete({ where: { id: data.id } });
    await db.membership.create({ data });
    f.hint("org:" + orgId, "assistant");
    expect((await reader.read()).done).toBe(true);
  } finally {
    await reader.cancel();
    f.org = null;
  }
});
it("M3 auto summary drops revoked model output and skips replay before a new provider read", async () => {
  const { autoSummarizeThread } = await import("@/inngest/jobs/summarize");
  const { providerEpoch } = await import("@/server/privacy/derived");
  const u = await owner();
  const a = await db.corsairAccount.create({
    data: {
      id: randomUUID(),
      tenantId: u,
      integration: { create: { id: randomUUID(), name: "gmail" } },
    },
  });
  const data = {
    userId: u,
    orgId: null,
    threadId: "fixture",
    grant: await providerEpoch(u, "gmail"),
  };
  f.detail.mockResolvedValue({});
  f.generate.mockImplementationOnce(async () => {
    await db.corsairAccount.update({
      where: { id: a.id },
      data: { updatedAt: new Date(0) },
    });
    return {
      tldr: "private",
      keyPoints: [],
      actionItems: [],
      unansweredQuestions: [],
    };
  });
  for (let i = 0; i < 2; i++)
    expect(await run(autoSummarizeThread, data)).toEqual({
      outcome: "skipped",
      reason: "grant",
    });
  expect(f.detail).toHaveBeenCalledTimes(1);
  expect(f.generate).toHaveBeenCalledTimes(1);
  expect(await db.threadSummary.count({ where: { userId: u } })).toBe(0);
});

it("M3 stale OAuth audience cannot start a backfill after same-identity admin rejoin", async () => {
  const { beginConnection, connectionGrant, connectionProof } =
    await import("@/server/privacy/connection");
  const { backfillIntegration } = await import("@/inngest/jobs/backfill");
  const userId = randomUUID(),
    orgId = randomUUID();
  expect(await beginConnection(userId, null)).toBeTruthy();
  await db.organization.create({ data: { id: orgId, name: "Fixture" } });
  const data = { id: randomUUID(), userId, orgId, role: "admin" as const };
  await db.membership.create({ data });
  const tenantId = "org:" + orgId;
  await db.corsairAccount.create({
    data: {
      id: randomUUID(),
      tenantId,
      integration: { create: { id: randomUUID(), name: "gmail" } },
    },
  });
  const proof = await connectionProof(userId, orgId, "callback");
  expect(proof).toBeTruthy();
  expect(await connectionProof(userId, orgId, "callback", "changed")).not.toBe(
    proof,
  );
  const grant = await connectionGrant(userId, orgId, "gmail");
  const input = {
    plugin: "gmail",
    clerkUserId: userId,
    tenantKind: "org",
    orgId,
    grant,
  };
  await db.membership.delete({ where: { id: data.id } });
  expect(await connectionProof(userId, orgId, "callback")).toBeUndefined();
  await db.membership.create({ data });
  expect(await connectionProof(userId, orgId, "callback")).not.toBe(proof);
  await expect(run(backfillIntegration, input)).rejects.toThrow(
    "authorization expired",
  );
  expect(f.tenant).not.toHaveBeenCalled();
  const list = vi.fn().mockResolvedValue({ threads: [] });
  f.tenant.mockReturnValue({ gmail: { api: { threads: { list } } } });
  await run(backfillIntegration, {
    ...input,
    grant: await connectionGrant(userId, orgId, "gmail"),
  });
  expect(list).toHaveBeenCalledOnce();
});

it("M3 style generation never checkpoints private samples", async () => {
  const userId = await owner();
  await db.corsairAccount.create({
    data: {
      id: randomUUID(),
      tenantId: userId,
      integration: { create: { id: randomUUID(), name: "gmail" } },
    },
  });
  await db.sentMessageSample.create({
    data: {
      userId,
      corsairEntityId: "fiction",
      threadId: "thread",
      bodyText: "fictional private sample",
      wordCount: 3,
      toDomain: "example.test",
    },
  });
  const { styleProfileRegenerate } = await import("@/inngest/jobs/style");
  const history: unknown[] = [];
  const { styleGrant } = await import("@/server/privacy/derived");
  const grant = (await styleGrant(userId))!;
  expect(await run(styleProfileRegenerate, { userId, grant }, history)).toEqual(
    { skipped: "no-llm" },
  );
  expect(JSON.stringify(history)).not.toContain("fictional private sample");
});

it("M3 delete style data wins against in-flight embedding, delayed regeneration and a queued backfill", async () => {
  const userId = await owner();
  await db.corsairAccount.create({
    data: {
      id: randomUUID(),
      tenantId: userId,
      integration: { create: { id: randomUUID(), name: "gmail" } },
    },
  });
  const { styleGrant } = await import("@/server/privacy/derived");
  const grant = (await styleGrant(userId))!;
  const { draftsRouter } = await import("@/server/api/routers/drafts");
  const api = draftsRouter.createCaller({
    userId,
    db,
    orgId: null,
    orgRole: null,
    strategy: null,
    ip: null,
    userAgent: null,
    headers: new Headers(),
  });
  const { persistSamples } = await import("@/server/style");
  const { styleBackfill, styleProfileRegenerate } =
    await import("@/inngest/jobs/style");
  const records = [
    {
      messageId: "fixture",
      threadId: "fixture",
      toDomain: "example.test",
      bodyText: "fictional words",
      wordCount: 2,
    },
  ];
  f.embed.mockImplementationOnce(async () => {
    await api.deleteStyleData();
    return null;
  });
  expect(await persistSamples(userId, records, grant)).toBe(0);
  expect(await styleGrant(userId)).toBeUndefined();
  await api.runBackfill();
  const next = (await styleGrant(userId))!;
  expect(next).toBeTruthy();
  expect(next).not.toBe(grant);
  for (const job of [styleBackfill, styleProfileRegenerate])
    expect(await run(job, { userId, grant })).toEqual({
      skipped: "stale-grant",
    });
  expect(await db.sentMessageSample.count({ where: { userId } })).toBe(0);
  f.embed.mockResolvedValueOnce(null);
  expect(await persistSamples(userId, records, next)).toBe(1);
});

const personal = (body: object, origin = "http://localhost") =>
  POST(
    new Request("http://localhost/api/account/export", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ version: 2, ...body }),
    }),
  );
const preview = async (u: string) => {
  f.actor = u;
  const r = await personal({ action: "preview" });
  expect(r.status).toBe(200);
  expect(r.headers.get("cache-control")).toContain("no-store");
  return (await r.json()) as {
    ticket: string;
    counts: Record<string, number>;
    bytes: number;
    redacted: number;
    total: number;
    pageCount: number;
  };
};
const download = (ticket: string) =>
  personal({ action: "download", ticket, confirm: "EXPORT_PERSONAL_DATA" });
async function inputs(
  userId: string,
  texts: string[],
  opts: {
    workspace?: string;
    bot?: boolean;
    linked?: boolean;
    actor?: string;
  } = {},
) {
  const c = await db.chatConversation.create({
    data: {
      userId,
      workspace: opts.workspace,
      title: "untrusted-title",
      id: opts.bot ? "bot-" + randomUUID() : randomUUID(),
    },
  });
  await db.$executeRaw`WITH raw AS MATERIALIZED (
 SELECT gen_random_uuid()::text AS id,body FROM unnest(${texts}::text[]) body
 ), admission AS (
 INSERT INTO assistant_intents(id,owner_id,workspace,conversation,channel,link_id,digest,grants,input)
 SELECT id,${opts.actor ?? userId},${opts.workspace ?? null},${c.id},${opts.linked ? "telegram" : "web"},${opts.linked ? "private-link" : null},'test','', '{"attachment":"untrusted-attachment"}'::jsonb FROM raw RETURNING id)
 INSERT INTO chat_messages(id,conversation_id,role,content)
 SELECT 'in-'||raw.id,${c.id},'user',body FROM raw JOIN admission USING(id)`;
  return c;
}

it("M3 personal export v2 accounts for every in-scope key across pages without disclosing provider or other audience data", async () => {
  const userId = await owner(),
    foreign = await owner();
  const clean = Array.from(
    { length: 201 },
    (_, i) => "कल meeting ki list " + i,
  );
  const risky = [
    "pass\u200Bword is sentinel",
    "API_KEY=sentinel",
    "Bearer sentinel",
    "https://example.test/sentinel",
    "sentinel@example.test",
    "From: sentinel",
    "नया पासवर्ड sentinel",
    "OTP ४५६७ sentinel",
    "sentinel" + "x".repeat(16000),
  ];
  const c = await inputs(userId, [...clean, ...risky]);
  await inputs(foreign, ["untrusted-foreign"]);
  await inputs(userId, ["untrusted-workspace"], { workspace: randomUUID() });
  await inputs(userId, ["untrusted-linked"], { linked: true });
  await inputs(userId, ["untrusted-group"], { bot: true });
  await inputs(userId, ["untrusted-impersonation"], { actor: foreign });
  await db.chatMessage.createMany({
    data: ["user", "tool", "assistant", "data", "system"].map((role) => ({
      role,
      content: "untrusted-" + role,
      conversationId: c.id,
    })),
  });
  await db.userPreference.create({
    data: {
      userId,
      timeZone: "Asia/Kolkata",
      notify: false,
      followUpDays: 4,
      splitInboxRules: { body: "untrusted-connector" },
      quietSummary: "hi",
      quietStart: 60,
      quietEnd: 360,
      quietZone: "Asia/Kolkata",
      primaryMailPlugin: "untrusted-plugin",
    },
  });
  await db.assistantMemory.createMany({
    data: [
      {
        userId,
        kind: "preference",
        source: "settings",
        text: "I like mornings",
      },
      { userId, kind: "fact", source: "connector", text: "untrusted-remote" },
    ],
  });
  await editMemory(
    { userId, workspace: null },
    { kind: "preference", text: "Use short answers" },
  );
  await editMemory(
    { userId, workspace: null },
    { kind: "interest", text: "untrusted tentative", candidate: true },
  );
  await editMemory(
    { userId, workspace: null },
    { kind: "fact", text: "untrusted shared", audience: "shared" },
  );
  await editMemory(
    { userId: foreign, workspace: null },
    { kind: "preference", text: "untrusted foreign" },
  );
  const expired = await editMemory(
    { userId, workspace: null },
    { kind: "fact", text: "untrusted expired" },
  );
  await db.$executeRaw`UPDATE memory_index SET expires_at=now()-interval '1 second' WHERE id=${expired.id}`;
  const task = {
    userId,
    goal: "untrusted-goal",
    kind: "reminder",
    expiresAt: new Date(),
    result: "untrusted-result",
    scope: { cadence: "weekdays", token: "untrusted-token" },
    state: "completed" as const,
  };
  const taskId = randomUUID();
  await db.assistantTask.createMany({
    data: [
      { ...task, id: taskId },
      { ...task, workspace: randomUUID() },
      { ...task, userId: foreign },
    ],
  });
  await db.assistantRun.create({
    data: {
      taskId,
      attempt: 1,
      state: "completed",
      session: { input: "untrusted-session" },
    },
  });
  const calls = f.send.mock.calls.length,
    objects = f.objects.size;
  const p = await preview(userId);
  expect(p.counts).toEqual({
    settings: 1,
    messages: 210,
    memory: 2,
    preferences: 1,
    tasks: 1,
    runs: 1,
  });
  expect(p.redacted).toBe(risky.length + 1);
  expect(JSON.stringify(p)).not.toMatch(
    /untrusted|sentinel|short answers|mornings|meeting/,
  );
  const r = await download(p.ticket);
  expect(r.status).toBe(200);
  expect(r.headers.get("content-disposition")).toContain("attachment");
  expect(r.headers.get("cache-control")).toContain("no-store");
  const text = await r.text();
  expect(Buffer.byteLength(text)).toBe(p.bytes);
  expect(text).not.toMatch(/untrusted|sentinel|private-link|owner@example/);
  for (const secret of [p.ticket, f.session, userId, foreign, c.id, expired.id])
    expect(text).not.toContain(secret);
  const file = JSON.parse(text) as {
    version: number;
    pages: { kind: string; records: { key: string; body?: string | null }[] }[];
  };
  const rows = (kind: string) =>
    file.pages.filter((x) => x.kind === kind).flatMap((x) => x.records);
  expect(file.version).toBe(2);
  expect(file.pages).toHaveLength(p.pageCount);
  expect(file.pages.every((x) => x.records.length <= 100)).toBe(true);
  for (const [kind, count] of Object.entries(p.counts)) {
    expect(rows(kind)).toHaveLength(count);
    expect(new Set(rows(kind).map((x) => x.key)).size).toBe(count);
  }
  expect(file.pages.flatMap((x) => x.records)).toHaveLength(p.total);
  expect(
    rows("messages")
      .map((x) => x.body)
      .filter(Boolean)
      .sort(),
  ).toEqual([...clean].sort());
  expect(rows("settings")[0]).toMatchObject({
    notify: false,
    follow_up_days: 4,
    quiet_summary: "hi",
    primary_mail: null,
  });
  expect(rows("preferences")[0]).toMatchObject({
    body: "I like mornings",
    source: "settings",
  });
  expect(rows("memory")).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        body: "Use short answers",
        version: 1,
        status: "confirmed",
        source: "settings",
      }),
      expect.objectContaining({ body: null, status: "candidate" }),
    ]),
  );
  expect(rows("runs")[0]).toMatchObject({
    outcome: "completed",
    parent: rows("tasks")[0]!.key,
    attempt: 1,
  });
  expect(rows("tasks")[0]).toMatchObject({
    cadence: "weekdays",
    outcome: "completed",
    has_result: true,
  });
  expect(f.send.mock.calls).toHaveLength(calls);
  expect(f.objects.size).toBe(objects);
  console.log(
    "Personal export v2",
    JSON.stringify({
      counts: p.counts,
      redacted: p.redacted,
      total: p.total,
      pages: p.pageCount,
      bytes: p.bytes,
    }),
  );
});

it("M3 personal export v2 requires personal session, same origin, explicit confirmation and a single live ticket", async () => {
  const u = await owner();
  const { ticket } = await preview(u);
  expect((await personal({ action: "download", ticket })).status).toBe(400);
  expect(
    (await personal({ action: "download", ticket, confirm: "yes" })).status,
  ).toBe(400);
  expect((await personal({ action: "preview", userId: u })).status).toBe(400);
  expect((await personal({ action: "preview", version: 1 })).status).toBe(400);
  expect(
    (await personal({ action: "preview", pad: "x".repeat(1024) })).status,
  ).toBe(400);
  expect(
    (await personal({ action: "preview" }, "https://other.test")).status,
  ).toBe(403);
  expect((await get(ticket)).status).toBe(404);
  f.actor = "";
  expect((await download(ticket)).status).toBe(401);
  f.actor = await owner();
  expect((await download(ticket)).status).toBe(409);
  f.actor = u;
  f.org = randomUUID();
  expect((await download(ticket)).status).toBe(403);
  f.org = null;
  f.impersonator = { sub: "impersonation" };
  expect((await download(ticket)).status).toBe(403);
  f.impersonator = undefined;
  const session = f.session;
  f.session = "foreign-session";
  expect((await download(ticket)).status).toBe(409);
  f.session = session;
  const replacement = await preview(u);
  expect((await download(ticket)).status).toBe(409);
  await db.$executeRaw`UPDATE users SET personal_export_until=now() WHERE id=${u}`;
  expect((await download(replacement.ticket)).status).toBe(409);
  const current = await preview(u);
  const pair = await Promise.all([
    download(current.ticket),
    download(current.ticket),
  ]);
  expect(pair.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await pair.find((r) => !r.ok)!.text()).toBe("");
  expect((await download(current.ticket)).status).toBe(409);
});

it("M3 personal export v2 invalidates old content after forget, revoked proof, expiry, edits and deletion even after cancellation", async () => {
  const userId = await owner();
  const c = await inputs(userId, ["My own sentence"]);
  const m = await editMemory(
    { userId, workspace: null },
    { text: "Blue sky", kind: "preference" },
  );
  let p = await preview(userId);
  await editMemory(
    { userId, workspace: null },
    { id: m.id, version: 1, text: "Red sky", kind: "preference" },
  );
  expect((await download(p.ticket)).status).toBe(409);
  p = await preview(userId);
  expect(await forget({ userId, workspace: null }, m.id, 2)).toEqual({
    count: 1,
  });
  expect((await download(p.ticket)).status).toBe(409);
  p = await preview(userId);
  expect(p.counts.memory).toBe(0);
  await db.$executeRaw`DELETE FROM assistant_intents WHERE conversation=${c.id}`;
  expect((await download(p.ticket)).status).toBe(409);
  const expires = await editMemory(
    { userId, workspace: null },
    { text: "Fictional note", kind: "fact", days: 1 },
  );
  p = await preview(userId);
  expect(p.counts.messages).toBe(0);
  await db.$executeRaw`UPDATE memory_index SET expires_at=now() WHERE id=${expires.id}`;
  expect((await download(p.ticket)).status).toBe(409);
  p = await preview(userId);
  const { ticket } = await caller(userId).requestDeletion({
    version: (await caller(userId).deletionStatus()).version!,
    confirmEmail: f.mail,
  });
  expect((await download(p.ticket)).status).toBe(409);
  await caller(userId).cancelDeletion({ ticket });
  expect((await download(p.ticket)).status).toBe(409);
  const clean = await preview(userId);
  expect(clean.total).toBe(0);
  expect((await download(clean.ticket)).status).toBe(200);
});

it("M3 personal export v2 cannot publish a chat deleted while a confirmed snapshot waits on its row", async () => {
  const u = await owner(),
    c = await inputs(u, ["Withdrawn chat"]);
  const p = await preview(u);
  let response!: Promise<Response>;
  await db.$transaction(
    async (tx) => {
      await tx.chatConversation.delete({ where: { id: c.id } });
      response = download(p.ticket);
      await vi.waitFor(
        async () => {
          const [r] = await tx.$queryRaw<
            { blocked: boolean }[]
          >`SELECT EXISTS(SELECT FROM pg_locks WHERE NOT granted AND pg_backend_pid()=ANY(pg_blocking_pids(pid))) AS blocked`;
          expect(r?.blocked).toBe(true);
        },
        { timeout: 4000 },
      );
    },
    { timeout: 7000 },
  );
  const result = await response;
  expect(result.status).toBe(409);
  expect(await result.text()).toBe("");
  expect((await download(p.ticket)).status).toBe(409);
});

it("M3 personal export v2 fails as a whole on file overflow", async () => {
  const userId = await owner();
  await inputs(userId, Array(600).fill("calm ".repeat(3000)));
  f.actor = userId;
  const r = await personal({ action: "preview" });
  expect(r.status).toBe(413);
  expect(await r.text()).toBe("");
}, 30000);

if (process.env.HEDWIGS_EXPORT_UI === "loopback")
  it("M3 personal export v2 in Chromium reaches the authenticated POST and PostgreSQL", async () => {
    f.actor = await owner();
    await inputs(f.actor, [
      "Fictional personal message",
      "password is sentinel",
    ]);
    const { runPrivacyBrowser } = await import("./privacy-ui.mjs");
    await runPrivacyBrowser(POST);
  }, 60000);

it("M3 personal export v2 serves the exact record limit once each and refuses the next row", async () => {
  const userId = await owner();
  const task = await db.assistantTask.create({
    data: {
      userId,
      kind: "reminder",
      goal: "private goal",
      expiresAt: new Date(),
      state: "completed",
    },
  });
  await db.$executeRaw`INSERT INTO assistant_runs(id,"taskId",attempt,state,"startedAt","endedAt")
 SELECT gen_random_uuid()::text,${task.id},i,'completed',now(),now() FROM generate_series(1,9999)i`;
  const p = await preview(userId);
  expect(p.total).toBe(10000);
  expect(p.pageCount).toBe(101);
  const response = await download(p.ticket);
  expect(response.status).toBe(200);
  const file = (await response.json()) as {
    pages: { kind: string; records: { attempt: number }[] }[];
  };
  const attempts = file.pages
    .filter((x) => x.kind === "runs")
    .flatMap((x) => x.records.map((r) => r.attempt));
  expect(attempts.sort((a, b) => a - b)).toEqual(
    Array.from({ length: 9999 }, (_, i) => i + 1),
  );
  await db.assistantRun.create({
    data: { taskId: task.id, attempt: 10000, state: "failed" },
  });
  const overflow = await personal({ action: "preview" });
  expect(overflow.status).toBe(413);
  expect(await overflow.text()).toBe("");
  console.log(
    "Personal export limit",
    JSON.stringify({
      total: p.total,
      bytes: p.bytes,
      pages: p.pageCount,
      extra: overflow.status,
    }),
  );
}, 60000);

it("M5 gateway meters a full style batch without silently dropping parallel reads", async () => {
  const userId = await owner();
  await db.corsairAccount.create({
    data: {
      id: randomUUID(),
      tenantId: userId,
      integration: { create: { id: randomUUID(), name: "gmail" } },
    },
  });
  const { styleBackfill } = await import("@/inngest/jobs/style");
  const { styleGrant } = await import("@/server/privacy/derived");
  const { getTenant } = await import("@/server/corsair");
  let active = 0,
    peak = 0;
  const get = vi.fn(async ({ id }: { id: string }) => {
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => setTimeout(resolve, 8));
    active--;
    return { id, payload: {} };
  });
  const messages = Array.from({ length: 12 }, () => ({ id: randomUUID() }));
  const list = vi.fn().mockResolvedValue({ messages });
  vi.mocked(getTenant).mockReturnValueOnce({
    gmail: { api: { messages: { get, list } } },
  } as unknown as ReturnType<typeof getTenant>);
  await run(styleBackfill, { userId, grant: await styleGrant(userId) });
  expect(peak).toBeLessThanOrEqual(2);
  expect(get.mock.calls.map(([{ id }]) => id).sort()).toEqual(
    messages.map((m) => m.id).sort(),
  );
  const rows = await db.$queryRaw<
    { n: number }[]
  >`SELECT count(*)::int n FROM assistant_slots WHERE owner_id=${userId}
    AND provider='gmail' AND outcome='ok' AND operation='read'`;
  expect(rows[0]?.n).toBe(13);
});
