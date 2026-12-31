import "server-only";
import { db } from "@/server/db";
import { TRPCError } from "@trpc/server";
import type { Prisma } from "../../../generated/prisma";

export async function available(
  userId: string,
  tx: Prisma.TransactionClient = db,
) {
  const [row] = await tx.$queryRaw<
    { ok: boolean }[]
  >`SELECT privacy_open(${userId}) ok`;
  return row?.ok === true;
}
// A membership change is a new audience even if Clerk reuses the external id.
// Round the cutoff up, so JS date precision can only make it stricter.
export async function visibleSince(
  userId: string,
  workspace: string | null,
  tx: Prisma.TransactionClient = db,
) {
  if (!workspace) return {};
  const [row] = await tx.$queryRaw<{ cutoff: Date | null }[]>`
 SELECT CASE WHEN isfinite(access_since) THEN date_trunc('milliseconds',access_since)+interval '1 ms' END cutoff
 FROM memberships WHERE user_id=${userId} AND org_id=${workspace} AND privacy_open(user_id)`;
  if (!row)
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Workspace access changed.",
    });
  return row.cutoff ? { createdAt: { gte: row.cutoff } } : {};
}
export async function ownerScope(userId: string, workspace: string | null) {
  return { workspace, ...(await visibleSince(userId, workspace)) };
}
export async function liveSession(userId: string, workspace: string | null) {
  const [row] = await db.$queryRaw<
    { epoch: string }[]
  >`SELECT coalesce(m.access_key::text,'personal') epoch
 FROM (SELECT 1) ok LEFT JOIN memberships m ON m.user_id=${userId} AND m.org_id=${workspace}
 WHERE privacy_open(${userId}) AND (${workspace}::text IS NULL OR m.id IS NOT NULL)`;
  return row?.epoch;
}
