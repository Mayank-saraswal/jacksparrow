import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/server/db";
import { Prisma } from "../../../generated/prisma";
import { getPart, storePart, purgeParts } from "@/server/storage";
import { sensitive } from "./content";
import { available } from "./access";

const digest = (body: string) =>
  createHash("sha256").update(body).digest("hex");
const folder = (id: string) => "personal/" + id;
const path = (id: string, page: number, sha: string) =>
  folder(id) + "/" + page + "-" + sha + ".json";
const pageSize = 250;
// Only typed, bounded projections. The keyset cursor is private to Postgres.
// Do not add free-form provider payloads, embeddings, account keys, drafts,
// shared-workspace content, actor IPs or task scope to this allowlist.
function sources(u: string) {
  return {
    profile: Prisma.sql`SELECT id,created_at FROM users WHERE id=${u}`,
    settings: Prisma.sql`SELECT id,recall,notify,time_zone,quiet_start,quiet_end,scheduled_mail_alerts FROM user_preferences WHERE user_id=${u}`,
    style: Prisma.sql`SELECT id,sample_count,updated_at FROM style_profiles WHERE user_id=${u}`,
    summaries: Prisma.sql`SELECT id,created_at FROM thread_summaries WHERE user_id=${u}`,
    audit: Prisma.sql`SELECT id,action,target_type,created_at FROM audit_logs WHERE actor_user_id=${u} AND org_id IS NULL`,
    bots: Prisma.sql`SELECT id,role,enabled,revision,created_at FROM bot_profiles WHERE owner_id=${u} AND scope=''`,
    conversations: Prisma.sql`SELECT c.id,c.created_at,c.updated_at FROM chat_conversations c WHERE c.user_id=${u}
  AND c.workspace IS NULL AND (c.id NOT LIKE 'bot-%' OR EXISTS(SELECT FROM bot_rooms r WHERE r.id=c.id AND r.owner_id=${u} AND bot_room_open(r)))`,
    messages: Prisma.sql`SELECT m.id,m.conversation_id,m.role,m.created_at FROM chat_messages m
  JOIN chat_conversations c ON m.conversation_id=c.id WHERE c.user_id=${u} AND c.workspace IS NULL
  AND (c.id NOT LIKE 'bot-%' OR EXISTS(SELECT FROM bot_turns t JOIN bot_rooms r ON r.id=t.room
  WHERE t.room=c.id AND r.owner_id=${u} AND t.audience=r.revision AND bot_room_open(r) AND m.id IN ('in-'||t.id,'out-'||t.id)))`,
    tasks: Prisma.sql`SELECT id,kind,state,"createdAt","expiresAt" FROM assistant_tasks WHERE user_id=${u} AND workspace IS NULL AND (conversation_id IS NULL OR conversation_id NOT LIKE 'bot-%')`,
    memory: Prisma.sql`SELECT m.id,m.kind,m."createdAt",m."updatedAt",coalesce(x.audience,'personal') AS audience,
  x.version,x.expires_at FROM assistant_memories m LEFT JOIN memory_authorized x ON x.id=m.id
  WHERE m.user_id=${u} AND (m.scope='personal' OR (x.owner_id=${u} AND x.workspace='' AND (x.expires_at IS NULL OR x.expires_at>now())))`,
  };
}
const categories = Object.keys(sources(""));
type Ticket = {
  ticket: string;
  owner_id: string;
  pages: number;
  category: number;
  cursor_key: string;
  fence: number;
  bytes: number;
};
export async function requestExport(u: string) {
  const [r] = await db.$queryRaw<
    { ticket: string }[]
  >`INSERT INTO privacy_exports(owner_id,state,expires)
 SELECT id,'queued',now()+interval '24 hours' FROM users WHERE id=${u} AND privacy_open(id)
 ON CONFLICT(owner_id) DO UPDATE SET owner_id=excluded.owner_id WHERE privacy_exports.expires>now()
 AND privacy_exports.state IN ('queued','building','ready') RETURNING ticket::text`;
  if (!r) throw Error("An earlier archive is being removed.");
  return r.ticket;
}
export async function exportState(u: string) {
  const [r] = await db.$queryRaw<
    { id: string; state: string; pages: number; expires: Date }[]
  >`
 SELECT ticket::text id,CASE WHEN expires<=now() THEN 'expired' ELSE state END state,pages,expires
 FROM privacy_exports WHERE owner_id=${u} AND privacy_open(owner_id)`;
  return r ?? null;
}
// One Inngest step owns one lease. Interrupted uploads are content addressed.
// Only the reference and counters cross the durable workflow boundary.
export async function writePage(ticket: string, index: number) {
  const [row] = await db.$queryRaw<
    Ticket[]
  >`UPDATE privacy_exports SET state='building',
 lease=clock_timestamp()+interval '2 minutes',fence=fence+1
 WHERE ticket=${ticket}::uuid AND privacy_open(owner_id) AND state IN ('queued','building')
 AND pages=${index} AND expires>now() AND (lease IS NULL OR lease<now())
 RETURNING ticket::text,owner_id,pages,category,cursor_key,fence,bytes`;
  if (!row) return "inactive";
  try {
    const kind = categories[row.category]!;
    const source = sources(row.owner_id)[
      kind as keyof ReturnType<typeof sources>
    ];
    const records = await db.$queryRaw<
      { id: string }[]
    >`SELECT * FROM (${source}) permitted
    WHERE id>${row.cursor_key} ORDER BY id LIMIT ${pageSize + 1}`;
    const more = records.length > pageSize;
    if (more) records.pop();
    const body = JSON.stringify({ version: 1, kind, records });
    const size = Buffer.byteLength(body);
    if (
      size > 1048576 ||
      size + row.bytes > 33554432 ||
      index >= 512 ||
      (index === 511 && (more || row.category + 1 < categories.length)) ||
      sensitive(body)
    )
      throw Error("Archive limit");
    const sha = digest(body);
    if (!(await available(row.owner_id))) throw Error("Access changed");
    await storePart(path(ticket, index, sha), body);
    const next = row.category + (more ? 0 : 1),
      done = next === categories.length;
    const n =
      await db.$executeRaw`UPDATE privacy_exports SET state=${done ? "ready" : "building"},
    category=${next},cursor_key=${more ? records.at(-1)!.id : ""},bytes=bytes+${size},pages=pages+1,
    hashes=array_append(hashes,${sha}),lease=NULL WHERE ticket=${ticket}::uuid AND state='building'
    AND fence=${row.fence} AND lease>clock_timestamp() AND expires>clock_timestamp() AND privacy_open(owner_id)`;
    return n ? (done ? "ready" : "more") : "inactive";
  } catch {
    await db.$executeRaw`UPDATE privacy_exports SET state='failed',lease=NULL
    WHERE ticket=${ticket}::uuid AND state='building' AND fence=${row.fence}`;
    return "failed";
  }
}
export async function readPart(userId: string, id: string, index: number) {
  const lookup = async () => {
    const [r] = await db.$queryRaw<
      { sha: string; pages: number }[]
    >`SELECT hashes[${index + 1}] sha,pages FROM privacy_exports
 WHERE owner_id=${userId} AND ticket=${id}::uuid AND expires>clock_timestamp() AND state='ready'
 AND privacy_open(owner_id) AND ${index}>=0 AND pages>${index}`;
    return r;
  };
  const current = await lookup();
  if (!current) return;
  const body = await getPart(path(id, index, current.sha));
  if (digest(body) !== current.sha || (await lookup())?.sha !== current.sha)
    return;
  return { body, pages: current.pages };
}
export async function purgeExport(u: string) {
  const [r] = await db.$queryRaw<
    { ticket: string; busy: boolean; fence: number }[]
  >`UPDATE privacy_exports SET state='expired'
 WHERE owner_id=${u} AND (expires<=clock_timestamp() OR state='expired' OR NOT privacy_open(owner_id))
 RETURNING ticket::text,lease>clock_timestamp() AS busy,fence`;
  if (!r) return;
  if (r.busy) throw Error("Archive still writing");
  if (r.fence > 0) await purgeParts(folder(r.ticket));
  await db.$executeRaw`DELETE FROM privacy_exports WHERE owner_id=${u} AND ticket=${r.ticket}::uuid AND state='expired'`;
}
