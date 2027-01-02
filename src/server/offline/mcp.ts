import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { z } from "zod";
import { assertMember } from "@/server/authz";
import { db } from "@/server/db";
import type { Prisma } from "../../../generated/prisma";
import { offlineOnly } from "./guard";
import {
  protocol,
  toolName,
  schemaDigest,
  listRequest,
  callRequest,
  verifyList,
  readResult,
  type Reply,
  type Rpc,
} from "./wire";

// A closed, test-only set of exact URL / public-address pairs. No DNS library,
// fetch, raw sockets, shell, ambient headers, user tokens or dynamic discovery.
const catalog = [
  {
    resource: "https://catalog.invalid/mcp",
    host: "catalog.invalid",
    address: "93.184.216.34",
  },
  {
    resource: "https://inventory.invalid/mcp",
    host: "inventory.invalid",
    address: "2606:2800:220:1:248:1893:25c8:1946",
  },
] as const;
const issuer = "https://issuer.invalid";
const client = "hedwigs-offline";
const permission = "stock:read";
const id = z.uuid().toLowerCase();
const identity = z.string().regex(/^[a-z0-9_-]{1,128}$/i);
const principal = z.strictObject({
  owner: identity,
  workspace: identity,
  epoch: id,
  bot: id,
  room: z.string().regex(/^bot-[a-f0-9-]{36}$/),
});
const input = z.strictObject({
  request: id,
  grant: id,
  version: z.int().positive(),
  resource: z.string().max(128),
  tool: z.literal(toolName),
  protocol: z.literal(protocol),
  schema: z.literal(schemaDigest),
  arguments: z.strictObject({
    sku: z
      .string()
      .length(6)
      .regex(/^P-[0-9]{4}$/),
  }),
});
const proof = z.strictObject({
  confirm: z.literal(true),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
});
type Tx = Prisma.TransactionClient;
type Bound = { account: string; botVersion: number; audience: number };
type Phase = "listing" | "calling";
const hash = (...fields: unknown[]) =>
  createHash("sha256").update(JSON.stringify(fields)).digest("hex");
function deny(): never {
  throw Error("Offline read unavailable");
}
function parse<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : deny();
}
async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    offlineOnly();
    return await work();
  } catch {
    return deny();
  }
}

// Trusted in-process simulator. Opening the synthetic channel has no tool
// payload. Only a checked peer receives the strictly projected RPC body.
export type MockBinding = {
  answers: (host: string, signal: AbortSignal) => Promise<string[]>;
  open: (
    destination: {
      address: string;
      serverName: string;
      resource: string;
      redirect: "error";
    },
    signal: AbortSignal,
  ) => Promise<{
    peer: string;
    certificateFor: string;
    verified: boolean;
    exchange: (rpc: Rpc, signal: AbortSignal) => Promise<Reply>;
  }>;
};

function intent(who: unknown, raw: unknown) {
  const a = parse(principal, who),
    q = parse(input, raw);
  const site = catalog.find((x) => x.resource === q.resource) ?? deny();
  const digest = (g: Bound) =>
    hash(
      "review-read/v1",
      a,
      q,
      site.address,
      g.account,
      g.botVersion,
      g.audience,
      client,
      issuer,
      permission,
    );
  async function authorize(tx: Tx) {
    offlineOnly();
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock_shared(hashtextextended(${a.owner},529))`;
    const [grant] = await tx.$queryRaw<Bound[]>`
    SELECT g.account,g.bot_version AS "botVersion",g.audience
    FROM offline_mcp_grants g
    JOIN users u ON u.id=g.owner_id AND u.deletion_version=g.owner_epoch
    JOIN memberships m ON m.user_id=u.id AND m.org_id=g.workspace AND m.access_key=g.epoch
    JOIN bot_profiles b ON b.id=g.bot AND b.scope=m.org_id AND b.owner_id=u.id AND b.enabled
    JOIN bot_rooms r ON r.id=g.room AND r.scope=m.org_id AND r.owner_id=u.id AND r.lead=b.id
    JOIN chat_conversations c ON c.id=r.id AND c.workspace=r.scope AND c.user_id=u.id
    WHERE g.id=${q.grant}::uuid AND g.version=${q.version} AND NOT g.revoked
     AND u.deletion_scheduled_at IS NULL AND u.id=${a.owner} AND g.subject_id=u.id AND g.workspace=${a.workspace} AND m.access_key=${a.epoch}::uuid
     AND m.role IN ('admin','member') AND b.id=${a.bot} AND b.role='analyst' AND b.revision=g.bot_version
     AND r.id=${a.room} AND r.kind='direct' AND r.revision=g.audience AND bot_room_open(r)
     AND privacy_valid(u.id,g.workspace,b.created_at) AND g.expires>clock_timestamp()
     AND g.resource=${site.resource} AND g.client_name=${client} AND g.issuer=${issuer}
     AND g.permission=${permission} AND g.policy=${schemaDigest}
    FOR SHARE OF g,m,u,b,r,c NOWAIT`;
    return grant ? digest(grant) : deny();
  }
  async function lockCapacity(tx: Tx) {
    // Serialize short quota changes across processes. No transport waits here.
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${a.workspace},871))`;
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${a.owner},872))`;
  }
  async function checkMember() {
    await assertMember(a.workspace, a.owner);
  }
  return { a, q, site, authorize, lockCapacity, checkMember };
}

// Owner-only review. A stored broker enrollment is necessary, never sufficient.
// The caller supplies an authenticated session and the active direct Bot room.
export function previewRead(who: unknown, raw: unknown) {
  return guarded(async () => {
    const { a, q, authorize, lockCapacity, checkMember } = intent(who, raw);
    await checkMember();
    return db.$transaction(async (tx) => {
      await lockCapacity(tx);
      const digest = await authorize(tx);
      const n = await tx.$executeRaw`
    INSERT INTO offline_mcp_reads(id,grant_id,digest,expires)
    SELECT ${q.request}::uuid,${q.grant}::uuid,${digest},least(clock_timestamp()+interval '30 seconds',(SELECT expires FROM offline_mcp_grants WHERE id=${q.grant}::uuid))
    WHERE (SELECT count(*) FROM offline_mcp_reads r JOIN offline_mcp_grants g ON g.id=r.grant_id
      WHERE g.owner_id=${a.owner} AND r.created>clock_timestamp()-interval '60 seconds')<8
    ON CONFLICT DO NOTHING`;
      if (n !== 1) deny();
      return {
        digest,
        bot: a.bot,
        workspace: a.workspace,
        enrollment: q.grant.slice(-8),
        tool: q.tool,
        schema: q.schema,
        version: q.version,
        resource: q.resource,
        sku: q.arguments.sku,
        access: "Read once" as const,
      };
    });
  });
}
export function approveRead(who: unknown, raw: unknown, decision: unknown) {
  return guarded(async () => {
    const { q, authorize, checkMember } = intent(who, raw),
      choice = parse(proof, decision);
    await checkMember();
    await db.$transaction(async (tx) => {
      const digest = await authorize(tx);
      if (choice.digest !== digest) deny();
      const n =
        await tx.$executeRaw`UPDATE offline_mcp_reads SET phase='approved'
     WHERE id=${q.request}::uuid AND grant_id=${q.grant}::uuid AND digest=${digest}
     AND phase='preview' AND expires>clock_timestamp()`;
      if (n !== 1) deny();
    });
  });
}
export function stopRead(who: unknown, raw: unknown) {
  return guarded(async () => {
    const { q, authorize, checkMember } = intent(who, raw);
    await checkMember();
    const { status, key } = await db.$transaction(async (tx) => {
      const digest = await authorize(tx);
      const [r] = await tx.$queryRaw<
        { calls: number }[]
      >`UPDATE offline_mcp_reads
      SET phase='stopped',finished=clock_timestamp()
      WHERE id=${q.request}::uuid AND grant_id=${q.grant}::uuid AND digest=${digest}
      AND finished IS NULL RETURNING calls`;
      if (!r) deny();
      return {
        status: r.calls === 2 ? "result withheld" : "stopped",
        key: digest,
      };
    });
    running.get(key)?.abort();
    return status;
  });
}
const running = new Map<string, AbortController>();
// Withdrawal is independent of the current Bot version, so loss of the
// original room cannot prevent the owner from withdrawing the enrollment.
export function revokeRead(who: unknown, key: unknown) {
  return guarded(async () => {
    const a = parse(principal, who),
      grant = parse(id, key);
    await assertMember(a.workspace, a.owner);
    const retired = await db.$transaction(async (tx) => {
      const n =
        await tx.$executeRaw`UPDATE offline_mcp_grants g SET revoked=true
     FROM memberships m WHERE g.id=${grant}::uuid AND g.owner_id=${a.owner} AND g.workspace=${a.workspace}
     AND m.org_id=g.workspace AND m.user_id=g.owner_id AND m.access_key=${a.epoch}::uuid AND NOT g.revoked`;
      if (n !== 1) deny();
      return tx.$queryRaw<
        { digest: string }[]
      >`UPDATE offline_mcp_reads SET phase='stopped',finished=clock_timestamp()
     WHERE grant_id=${grant}::uuid AND finished IS NULL RETURNING digest`;
    });
    for (const r of retired) running.get(r.digest)?.abort();
  });
}
// Trusted maintenance only. A missing receipt has no safely recoverable
// observation. Close the claim, never resend an RPC or invent a result.
// Expiry, not process liveness, fences admission and the final advance.
export function reconcileAbandonedReads() {
  return guarded(
    async () => db.$executeRaw`
    WITH expired AS (
      SELECT id FROM offline_mcp_reads
      WHERE finished IS NULL AND COALESCE(deadline,expires)<=statement_timestamp()
      ORDER BY COALESCE(deadline,expires),id LIMIT 32 FOR UPDATE SKIP LOCKED
    )
    UPDATE offline_mcp_reads r SET phase='failed',abandoned=true,finished=clock_timestamp()
    FROM expired e WHERE r.id=e.id AND r.finished IS NULL
      AND COALESCE(r.deadline,r.expires)<=statement_timestamp()`,
  );
}

// No stored data replay. Even a disposition requires the current principal,
// exact request and an unchanged, unexpired binding and room.
export function readStatus(who: unknown, raw: unknown) {
  return guarded(async () => {
    const { q, authorize, checkMember } = intent(who, raw);
    await checkMember();
    return db.$transaction(async (tx) => {
      const digest = await authorize(tx);
      const [row] = await tx.$queryRaw<
        { phase: string; expired: boolean; calls: number; abandoned: boolean }[]
      >`
      SELECT phase,abandoned,calls,COALESCE(deadline,expires)<=clock_timestamp() AS expired
      FROM offline_mcp_reads WHERE id=${q.request}::uuid AND grant_id=${q.grant}::uuid AND digest=${digest}
      FOR SHARE NOWAIT`;
      if (!row) return deny();
      if (row.phase === "done") return "response verified";
      if (row.phase === "stopped")
        return row.calls === 2 ? "result withheld" : "stopped";
      if (row.phase === "failed" || row.expired) {
        if (row.calls === 2) return "result unknown";
        return row.abandoned || row.phase !== "failed"
          ? "expired before tool"
          : "failed before tool";
      }
      return "pending";
    });
  });
}

const budgetMs = 2000;

// One admitted operation can spend one list and one read. A lost claim
// never returns to 'approved'. No automatic retry even after expiry.
export function executeRead(who: unknown, raw: unknown, mock: MockBinding) {
  return guarded(async () => {
    const { a, q, site, authorize, lockCapacity, checkMember } = intent(
      who,
      raw,
    );
    await checkMember();
    const started = performance.now();
    const digest = await db.$transaction(async (tx) => {
      await lockCapacity(tx);
      const key = await authorize(tx);
      const changed =
        await tx.$executeRaw`UPDATE offline_mcp_reads SET phase='listing',started=clock_timestamp(),
     deadline=least(expires,clock_timestamp()+interval '2 seconds')
     WHERE id=${q.request}::uuid AND digest=${key} AND grant_id=${q.grant}::uuid
     AND phase='approved' AND expires>clock_timestamp()
     AND NOT EXISTS (SELECT FROM offline_mcp_reads r JOIN offline_mcp_grants g ON g.id=r.grant_id
       WHERE g.owner_id=${a.owner} AND r.deadline>clock_timestamp() AND r.phase<>'done')
     AND (SELECT count(*) FROM offline_mcp_reads r JOIN offline_mcp_grants g ON g.id=r.grant_id
       WHERE g.workspace=${a.workspace} AND r.deadline>clock_timestamp() AND r.phase<>'done')<2`;
      if (changed !== 1) deny();
      return key;
    });
    // Reservations survive an abort through the original deadline.
    // The local controller is a latency optimization, never the fence.
    const controller = new AbortController();
    const { signal } = controller;
    running.set(digest, controller);
    function current() {
      offlineOnly();
      if (
        signal.aborted ||
        performance.now() - started >= budgetMs ||
        process.env.HEDWIGS_DRAIN === "1"
      )
        deny();
    }
    async function advance(
      phase: Phase,
      calls: number,
      receipt?: string,
      inspect = false,
    ) {
      current();
      await db.$transaction(async (tx) => {
        if ((await authorize(tx)) !== digest) deny();
        // No waiting on the receipt after checking an expiring grant.
        const [row] = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM offline_mcp_reads
       WHERE id=${q.request}::uuid AND grant_id=${q.grant}::uuid AND digest=${digest} AND phase=${phase}
       AND calls=${calls} AND deadline>clock_timestamp() FOR UPDATE NOWAIT`;
        if (!row) deny();
        current();
        if (inspect) return;
        const n = await tx.$executeRaw`UPDATE offline_mcp_reads
       SET phase=${receipt ? "done" : calls ? "calling" : "listing"},calls=${receipt ? 2 : calls + 1},
       receipt=${receipt ?? null},finished=CASE WHEN ${!!receipt} THEN clock_timestamp() END
       WHERE id=${q.request}::uuid AND grant_id=${q.grant}::uuid AND digest=${digest} AND phase=${phase}
       AND calls=${calls} AND deadline>clock_timestamp()`;
        if (n !== 1) deny();
      });
      current();
    }
    async function exchange(rpc: Rpc, phase: Phase, calls: number) {
      current();
      await advance(phase, calls, undefined, true);
      const answers = await mock.answers(site.host, signal);
      if (
        !Array.isArray(answers) ||
        answers.length !== 1 ||
        answers[0] !== site.address
      )
        deny();
      current();
      const channel = await mock.open(
        {
          address: site.address,
          serverName: site.host,
          resource: site.resource,
          redirect: "error",
        },
        signal,
      );
      if (
        channel.verified !== true ||
        channel.certificateFor !== site.host ||
        channel.peer !== site.address
      )
        deny();
      await advance(phase, calls);
      return channel.exchange(rpc, signal);
    }
    async function read() {
      const list = randomUUID(),
        call = randomUUID(),
        sku = q.arguments.sku;
      verifyList(await exchange(listRequest(list), "listing", 0), list);
      const data = readResult(
        await exchange(callRequest(call, sku), "listing", 1),
        call,
        sku,
      );
      const receipt = hash(
        "offline-stock-observation/v1",
        digest,
        list,
        call,
        data,
      );
      await advance("calling", 2, receipt);
      return {
        kind: "untrusted-observation" as const,
        tool: toolName,
        receipt,
        data,
      };
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        new Promise<never>((_, reject) => {
          signal.addEventListener("abort", () => reject(Error("Stopped")), {
            once: true,
          });
          timer = setTimeout(
            () => {
              controller.abort();
            },
            Math.max(0, budgetMs - (performance.now() - started)),
          );
        }),
        read(),
      ]);
    } catch {
      controller.abort();
      await db.$executeRaw`UPDATE offline_mcp_reads SET phase='failed',finished=clock_timestamp()
     WHERE id IN (SELECT id FROM offline_mcp_reads WHERE id=${q.request}::uuid AND digest=${digest}
      AND phase IN ('listing','calling') FOR UPDATE SKIP LOCKED)`;
      return deny();
    } finally {
      running.delete(digest);
      clearTimeout(timer);
      controller.abort();
    }
  });
}
