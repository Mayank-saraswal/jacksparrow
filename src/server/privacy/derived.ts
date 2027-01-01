import "server-only";
import { db } from "@/server/db";
import { Prisma } from "../../../generated/prisma";

// No provider key or raw entity crosses a step boundary. Lock the selected
// account only for local publication, never across a remote call.
export async function providerEpoch(
  u: string,
  plugin: string,
  w: string | null = null,
  tx?: Prisma.TransactionClient,
) {
  const [row] = await (tx ?? db).$queryRaw<{ stamp: string }[]>`
 SELECT encode(intent_grant(a.tenant_id,NULL,i.name),'hex')||coalesce(m.access_key::text,'') AS stamp
 FROM corsair_accounts a JOIN corsair_integrations i ON a.integration_id=i.id
 LEFT JOIN memberships m ON m.user_id=${u} AND m.org_id=${w}
 WHERE a.tenant_id=${u} AND i.name=${plugin} AND privacy_open(a.tenant_id)
 AND (a.tenant_id NOT LIKE 'org:%' OR EXISTS(SELECT FROM organizations o WHERE a.tenant_id='org:'||o.id))
 AND (${w}::text IS NULL OR m.id IS NOT NULL) LIMIT 1 ${tx ? Prisma.sql`FOR SHARE OF a` : Prisma.empty}`;
  return row?.stamp;
}
export async function derivedWrite<T>(
  u: string,
  plugin: string,
  w: string | null,
  expected: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return db.$transaction(async (tx) => {
    if (w)
      await tx.$queryRaw`SELECT 1 FROM memberships WHERE org_id=${w} AND user_id=${u} FOR SHARE`;
    if (!expected || expected !== (await providerEpoch(u, plugin, w, tx)))
      return null;
    return fn(tx);
  });
}
export async function embeddingWrite(
  u: string,
  id: string,
  expected: string,
  thread: string,
  snippet: string,
  literal: string,
  hash: string | null,
) {
  const n = await db.$executeRaw`WITH current AS (
   SELECT e.id FROM corsair_entities e JOIN corsair_accounts a ON a.id=e.account_id JOIN corsair_integrations i ON i.id=a.integration_id
   WHERE e.id=${id} AND a.tenant_id=${u} AND i.name IN ('gmail','outlook') AND privacy_open(a.tenant_id)
   AND privacy_source(e,a)=${expected} FOR SHARE OF e,a
 ) INSERT INTO email_embeddings(id,user_id,corsair_entity_id,thread_id,subject_snippet,embedding,content_hash,indexed_at)
 SELECT gen_random_uuid()::text,${u},id,${thread},${snippet.slice(0, 200)},${literal}::public.vector,${hash},now() FROM current
 ON CONFLICT(user_id,corsair_entity_id) DO UPDATE SET embedding=excluded.embedding,subject_snippet=excluded.subject_snippet,
 thread_id=excluded.thread_id,content_hash=excluded.content_hash,indexed_at=now()`;
  return n === 1;
}

// A null version means the user deleted their style data. Automatic sync
// cannot opt them back in. Manual resampling creates a new version.
export async function styleGrant(
  userId: string,
  tx?: Prisma.TransactionClient,
  forDraft = false,
  orgId: string | null = null,
) {
  const [row] = await (tx ?? db).$queryRaw<{ stamp: string }[]>`
 SELECT encode(sha256(convert_to(jsonb_build_array(u.style_version,u.deletion_version,
 intent_grant(u.id,NULL,'gmail'),m.access_key)::text,'UTF8')),'hex') AS stamp
 FROM users u JOIN corsair_accounts a ON a.tenant_id=u.id JOIN corsair_integrations i ON i.id=a.integration_id
 LEFT JOIN memberships m ON m.user_id=u.id AND m.org_id=${orgId}
 WHERE u.id=${userId} AND i.name='gmail' AND privacy_open(u.id)
 AND (${orgId}::text IS NULL OR m.id IS NOT NULL)
 AND (${forDraft} OR u.style_version IS NOT NULL) LIMIT 1 ${tx ? Prisma.sql`FOR SHARE OF u,a` : Prisma.empty}`;
  return row?.stamp;
}
export async function styleWrite<T>(
  userId: string,
  grant: string,
  write: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return db.$transaction(async (tx) => {
    if (!grant || grant !== (await styleGrant(userId, tx))) return null;
    return write(tx);
  });
}
