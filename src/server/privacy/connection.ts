import "server-only";
import { createHmac, createHash } from "node:crypto";
import { db } from "@/server/db";
import { providerEpoch } from "./derived";

export async function beginConnection(
  userId: string,
  workspace: string | null,
) {
  if (!workspace) {
    await db.$executeRaw`INSERT INTO users(id,updated_at) SELECT ${userId},now() WHERE privacy_open(${userId}) ON CONFLICT DO NOTHING`;
  }
  return connectionProof(userId, workspace, "begin");
}
// A fresh application-only nonce. Never expose the raw membership or deletion
// version to a provider. Bind even a subdomain choice to the original redirect.
export async function connectionProof(
  userId: string,
  workspace: string | null,
  state: string,
  site = "",
) {
  const [row] = await db.$queryRaw<{ epoch: string }[]>`
 SELECT CASE WHEN ${workspace}::text IS NULL THEN u.deletion_version::text ELSE m.access_key::text END epoch
 FROM (SELECT 1) ok LEFT JOIN users u ON u.id=${userId}
 LEFT JOIN memberships m ON m.user_id=${userId} AND m.org_id=${workspace} AND m.role='admin'
 WHERE privacy_open(${userId})`;
  return row?.epoch
    ? createHmac("sha256", row.epoch)
        .update(JSON.stringify(["connect/v1", userId, workspace, state, site]))
        .digest("hex")
    : undefined;
}
export async function connectionGrant(
  userId: string,
  workspace: string | null,
  plugin: string,
) {
  const authority = await connectionProof(
    userId,
    workspace,
    "backfill/" + plugin,
  );
  const account =
    authority &&
    (await providerEpoch(workspace ? "org:" + workspace : userId, plugin));
  if (!authority || !account) throw Error("Connection authorization expired");
  return createHash("sha256")
    .update(JSON.stringify([authority, account]))
    .digest("hex");
}
