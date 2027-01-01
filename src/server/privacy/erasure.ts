import type { Prisma } from "../../../generated/prisma";
import "server-only";
import { db } from "@/server/db";
import { purgeLegacyExports } from "@/server/storage";
import { purgeExport } from "./export";

export async function deletionStatus(userId: string) {
  const [record] = await db.$queryRaw<
    {
      ticket: string;
      stage: string;
      reason: string | null;
      due: Date;
      cancelable: boolean;
    }[]
  >`
 SELECT ticket::text,stage,reason,due,stage='grace' AND due>clock_timestamp() AS cancelable
 FROM privacy_erasure WHERE subject=privacy_subject(${userId})`;
  return record
    ? { ...record, deletionScheduledAt: record.due.toISOString() }
    : null;
}
// A canceled request must not be re-created by a delayed HTTP retry.
export async function deletionVersion(userId: string) {
  const [r] = await db.$queryRaw<
    { version: string }[]
  >`SELECT deletion_version::text AS version FROM users WHERE id=${userId}`;
  return r?.version ?? "initial";
}
export async function scheduleDeletion(userId: string, version: string) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${userId},529))`;
    if (version === "initial") await tx.user.create({ data: { id: userId } });
    const [record] = await tx.$queryRaw<
      { ticket: string; due: Date }[]
    >`INSERT INTO privacy_erasure(subject,actor,due,stage)
   SELECT privacy_subject(id),id,date_trunc('milliseconds',clock_timestamp())+interval '7 days','grace' FROM users WHERE id=${userId}
   AND (${version} = 'initial' OR deletion_version::text=${version})
   ON CONFLICT DO NOTHING RETURNING ticket::text,due`;
    if (!record) throw Error("Refresh your account status.");
    await tx.user.update({
      where: { id: userId },
      data: { deletionScheduledAt: record.due },
    });
    // Stop in-flight sessions. Canceling deletion must never revive a stale turn.
    await tx.$executeRaw`UPDATE assistant_intents SET state=CASE WHEN phase IN ('delivery','tool') THEN 'review' ELSE 'canceled' END,
  ended_at=now(),reason='account',version=version+1,input=NULL WHERE owner_id=${userId} AND ended_at IS NULL`;
    await tx.$executeRaw`DELETE FROM memory_sessions WHERE owner_id=${userId}`;
    await tx.$executeRaw`UPDATE privacy_exports SET state='expired' WHERE owner_id=${userId}`;
    await tx.$executeRaw`UPDATE assistant_tasks SET paused=true,version=version+1
    WHERE user_id=${userId} AND state IN ('waiting_for_approval','queued','running','verifying','waiting_for_event')`;
    await tx.scheduledEmail.updateMany({
      where: { userId, status: "scheduled" },
      data: { status: "canceled" },
    });
    return { ticket: record.ticket, scheduledAt: record.due.toISOString() };
  });
}
export async function cancelDeletion(userId: string, ticket: string) {
  return db.$transaction(async (tx) => {
    const n =
      await tx.$executeRaw`DELETE FROM privacy_erasure WHERE subject=privacy_subject(${userId})
     AND ticket=${ticket}::uuid AND stage='grace' AND due>clock_timestamp()`;
    if (!n) throw Error("This deletion can no longer be canceled.");
    await tx.$executeRaw`UPDATE users SET deletion_scheduled_at=NULL,deletion_version=gen_random_uuid() WHERE id=${userId}`;
    return { ok: true };
  });
}
type Claim = {
  ticket: string;
  actor: string;
  stage: "local" | "identity";
  fence: number;
};
class Hold extends Error {}
async function assertNoHold(tx: Prisma.TransactionClient, u: string) {
  const [hold] = await tx.$queryRaw<
    unknown[]
  >`SELECT 1 FROM legal_holds h WHERE h.active AND (EXISTS(
    SELECT FROM memberships m WHERE m.org_id=h.org_id AND m.user_id=${u})
    OR EXISTS(SELECT FROM assistant_tasks t WHERE t.workspace=h.org_id AND t.user_id=${u})
    OR EXISTS(SELECT FROM chat_conversations c WHERE c.workspace=h.org_id AND c.user_id=${u})
    OR h.scope->'userIds' ? ${u}) LIMIT 1`;
  if (hold) throw new Hold();
}
async function purgeLocal({ ticket, actor: u, fence }: Claim) {
  return db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${u},529))`;
      const [row] = await tx.$queryRaw<
        unknown[]
      >`SELECT 1 FROM privacy_erasure WHERE actor=${u} AND ticket=${ticket}::uuid
    AND stage='local' AND fence=${fence} AND lease>clock_timestamp() FOR UPDATE`;
      if (!row) throw Error("Lease changed");
      await assertNoHold(tx, u);
      // Preserve organization records. Only personal caches and the personal
      // Corsair tenant are removed. Shared conversations belong to the org.
      await tx.threadAssignment.updateMany({
        where: { assigneeUserId: u },
        data: { assigneeUserId: null, updatedByUserId: "system" },
      });
      await tx.membership.deleteMany({ where: { userId: u } });
      await tx.syncItem.deleteMany({
        where: { userId: u, orgId: null, sharedInboxId: null },
      });
      await tx.linkCode.deleteMany({ where: { userId: u } });
      await tx.$executeRaw`DELETE FROM assistant_capacity WHERE tenant=${"user:" + u}`;
      const accounts = await tx.corsairAccount.findMany({
        where: { tenantId: u },
        select: { id: true },
      });
      const accountId = { in: accounts.map((a) => a.id) };
      await tx.corsairEntity.deleteMany({ where: { accountId } });
      await tx.corsairEvent.deleteMany({ where: { accountId } });
      await tx.corsairAccount.deleteMany({ where: { tenantId: u } });
      // Includes Bot work, grant-bound drafts and memory via FK cascades. A failed
      // FK leaves the entire local stage retryable, including the connectors.
      await tx.user.deleteMany({ where: { id: u } });
      const [left] = await tx.$queryRaw<
        unknown[]
      >`SELECT 1 WHERE EXISTS(SELECT FROM users WHERE id=${u})
   OR EXISTS(SELECT FROM privacy_exports WHERE owner_id=${u})
   OR EXISTS(SELECT FROM memberships WHERE user_id=${u})
   OR EXISTS(SELECT FROM link_codes WHERE user_id=${u})
   OR EXISTS(SELECT FROM sync_items WHERE user_id=${u} AND org_id IS NULL AND shared_inbox_id IS NULL)
   OR EXISTS(SELECT FROM corsair_accounts WHERE tenant_id=${u})
   OR EXISTS(SELECT FROM assistant_intents WHERE owner_id=${u})
   OR EXISTS(SELECT FROM assistant_tasks WHERE user_id=${u})
   OR EXISTS(SELECT FROM chat_conversations WHERE user_id=${u})
   OR EXISTS(SELECT FROM bot_profiles WHERE owner_id=${u})
   OR EXISTS(SELECT FROM memory_index WHERE owner_id=${u})
   OR EXISTS(SELECT FROM email_embeddings WHERE user_id=${u})`;
      if (left) throw Error("Local verification failed");
      await tx.$executeRaw`UPDATE privacy_erasure SET stage='identity' WHERE ticket=${ticket}::uuid AND fence=${fence}`;
    },
    { timeout: 30000 },
  );
}
async function removeIdentity(u: string) {
  const { clerkClient } = await import("@clerk/nextjs/server");
  const client = await clerkClient();
  const absent = (e: unknown) =>
    typeof e === "object" &&
    e !== null &&
    "status" in e &&
    e.status === 404 &&
    "errors" in e &&
    Array.isArray(e.errors) &&
    e.errors.some(
      (detail: unknown) =>
        typeof detail === "object" &&
        detail !== null &&
        "code" in detail &&
        detail.code === "resource_not_found",
    );
  // A previously committed delete may have lost its response.
  try {
    const user = await client.users.getUser(u);
    if (user.id !== u) throw Error("Identity mismatch");
  } catch (e) {
    if (absent(e)) return;
    throw e;
  }
  try {
    await client.users.deleteUser(u);
  } catch {
    /* Always verify absence before any retry. */
  }
  try {
    await client.users.getUser(u);
  } catch (e) {
    if (absent(e)) return;
    throw e;
  }
  throw Error("Identity deletion unverified");
}
export async function erase(ticket: string) {
  const [claim] = await db.$queryRaw<
    Claim[]
  >`UPDATE privacy_erasure p SET stage=CASE WHEN stage='grace' THEN 'local' ELSE stage END,
   attempts=attempts+1,fence=fence+1,lease=clock_timestamp()+interval '5 minutes'
   WHERE ticket=${ticket}::uuid AND stage<>'done' AND due<=clock_timestamp() AND retry_at<=clock_timestamp()
   AND (lease IS NULL OR lease<=clock_timestamp()) AND attempts<8
   AND (stage<>'grace' OR EXISTS(SELECT FROM users u WHERE u.id=p.actor AND u.deletion_scheduled_at=p.due))
   RETURNING ticket::text,actor,stage,fence`;
  if (!claim) return { state: "inactive" };
  const { actor: u, fence } = claim;
  let reason = "storage";
  try {
    if (claim.stage === "local") {
      await assertNoHold(db, u);
      await purgeLegacyExports(u);
      await purgeExport(u);
      reason = "local";
      await purgeLocal(claim);
    }
    reason = "identity";
    const [current] = await db.$queryRaw<
      unknown[]
    >`SELECT 1 FROM privacy_erasure WHERE ticket=${ticket}::uuid AND stage='identity'
     AND fence=${fence} AND lease>clock_timestamp()`;
    if (!current) return { state: "inactive" };
    await removeIdentity(u);
    const n =
      await db.$executeRaw`UPDATE privacy_erasure SET stage='done',completed=now(),actor=NULL,lease=NULL,reason=NULL
    WHERE ticket=${ticket}::uuid AND fence=${fence} AND stage='identity'`;
    return { state: n ? "done" : "inactive" };
  } catch (error) {
    await db.$executeRaw`UPDATE privacy_erasure SET reason=${error instanceof Hold ? "hold" : reason},lease=NULL,
     retry_at=now()+interval '15 minutes'*least(24,attempts*attempts)
     WHERE ticket=${ticket}::uuid AND fence=${fence} AND stage<>'done'`;
    return { state: "partial" };
  }
}
