import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { db } from "@/server/db";
import { Prisma } from "../../../generated/prisma";
import { sensitive } from "./content";

const pageSize = 100;
const maxBytes = 8 * 1024 * 1024;
const maxRecords = 10000;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export class ExportLimit extends Error {}

// Omit a whole field rather than returning a fragment of an untrusted paste.
// These are conservative heuristics on the owner's own text. Source isolation
// (never selecting tool/assistant/connector content) is the primary boundary.
function restricted(body: string) {
  const s = body.normalize("NFKC").replace(/\p{Cf}/gu, "");
  return (
    sensitive(s) ||
    /[\p{Cc}@<>{}\[\]`=\\]|:\/\/|www\.|\b[\w-]+\.(?:com|org|net|io|dev|test|in)\b|\b(?:from|to|subject|cc|bcc|sent|body|attachment|forwarded message|on .{1,80} wrote)\s*:|^\s*["“>]/iu.test(
      s,
    ) ||
    /\b(?:auth(?:orization)?|cookies?|pass(?:word|phrase|code|wd)|tokens?|bearer|credentials?|otp|secrets?|pins?|cvv|aadhaar|passport|ssn|api[ _-]?key|private key|recovery|mnemonic|seed phrase|signature|session[ _-]?id|one.time code|verification code|security code)\b|पासवर्ड|ओटीपी|गुप्त|(?:\p{Nd}[ .()-]*){4,}|[\w+/=-]{24,}|\b(?:sk-|gh[pousr]_|xox[baprs]-|AKIA|AIza|eyJ)/iu.test(
      s,
    )
  );
}

// A title is never proof of ownership. Require the exact admitted input,
// channel, room and actor. Old chats without this witness stay inventory-only.
function projections(u: string) {
  const direct = Prisma.sql`c.user_id=${u} AND c.workspace IS NULL
    AND c.title NOT LIKE 'channel:%' AND c.id !~ '^(bot|tg|wa)-'
    AND NOT EXISTS (SELECT FROM bot_rooms r WHERE r.id=c.id)`;
  const authored = Prisma.sql`FROM chat_messages m
    JOIN chat_conversations c ON c.id=m.conversation_id
    JOIN assistant_intents i ON i.id=substr(m.id,4) AND i.conversation=c.id
    WHERE ${direct} AND m.role='user' AND left(m.id,3)='in-'
    AND i.owner_id=${u} AND i.workspace IS NULL AND i.channel='web' AND i.link_id IS NULL`;
  const ownedTask = Prisma.sql`t.user_id=${u} AND t.workspace IS NULL
      AND (t.conversation_id IS NULL OR EXISTS (SELECT FROM chat_conversations c
        WHERE c.id=t.conversation_id AND ${direct} FOR SHARE OF c))`;
  return {
    settings: Prisma.sql`SELECT p.id AS key, p.recall,p.notify,p.scheduled_mail_alerts,p.quiet_start,p.quiet_end,p.quiet_summary,
      p.undo_send_seconds,p.follow_up_days,
      CASE WHEN length(p.time_zone)<=64 THEN p.time_zone END AS zone,
      CASE WHEN length(p.quiet_zone)<=64 THEN p.quiet_zone END AS quiet_zone,
      CASE WHEN p.primary_mail_plugin IN ('gmail','outlook') THEN p.primary_mail_plugin END AS primary_mail
      FROM user_preferences p WHERE p.user_id=${u}`,
    messages: Prisma.sql`SELECT m.id AS key, c.id AS parent, m.created_at, 'web' AS source,
      CASE WHEN octet_length(m.content)<=16000 THEN m.content END AS body
      ${authored}`,
    memory: Prisma.sql`SELECT n.id AS key,n."createdAt",n."updatedAt",
      CASE WHEN n.kind IN ('fact','preference','project','interest','decision','episode','procedure') THEN n.kind ELSE 'other' END AS kind,
      x.version,x.status,x.source_at,x.observed_at,x.expires_at,ix.valid_from::text,ix.valid_until::text,x.channel AS source,
      CASE WHEN x.channel='web' THEN x.source_ref END AS parent,
      CASE WHEN x.status='confirmed' AND octet_length(n.text)<=16000 THEN n.text END AS body
      FROM assistant_memories n JOIN memory_authorized x ON x.id=n.id JOIN memory_index ix ON ix.id=x.id
      WHERE n.user_id=${u} AND n.scope='v2' AND x.owner_id=${u} AND x.workspace=''
      AND x.audience='personal' AND x.link_id IS NULL AND x.room IS NULL AND x.membership IS NULL
      AND n.source=x.channel||'/'||x.source_ref
      AND (x.expires_at IS NULL OR x.expires_at>clock_timestamp())
      AND ((x.channel='settings' AND x.origin IS NULL) OR
           (x.channel='web' AND EXISTS(SELECT 1 ${authored} AND m.id=x.source_ref AND c.id=x.origin)))`,
    preferences: Prisma.sql`SELECT n.id AS key,n."createdAt",n."updatedAt",n.scope,
      CASE WHEN n.source='settings' THEN 'settings' ELSE 'web' END AS source,
      CASE WHEN n.source LIKE 'web/%' THEN substr(n.source,5) END AS parent,
      CASE WHEN octet_length(n.text)<=16000 THEN n.text END AS body
      FROM assistant_memories n WHERE n.user_id=${u}
      AND n.scope IN ('personal','calendar-hours','calendar-days-off') AND n.kind='preference'
      AND (n.source='settings' OR (n.source LIKE 'web/%' AND EXISTS (
        SELECT 1 ${authored} AND m.id=substr(n.source,5))))`,
    tasks: Prisma.sql`SELECT t.id AS key,t."createdAt",t."updatedAt",t."wakeAt",t."expiresAt",
      CASE WHEN t.kind IN ('reminder','reply','subscription','opening','briefing','document','release','work')
      THEN t.kind ELSE 'other' END AS kind,
      t.state::text AS outcome,t.paused,t.attempts,t.version,t.result IS NOT NULL AS has_result,
      CASE WHEN t.scope->>'cadence' IN ('daily','weekdays','sunday','monday','tuesday','wednesday','thursday','friday','saturday')
      THEN t.scope->>'cadence' END AS cadence,
      CASE WHEN (t.scope->>'everyHours') ~ '^[1-9][0-9]{0,3}$' AND length(t.scope->>'everyHours')<=4
        THEN (t.scope->>'everyHours')::int END AS every_hours
      FROM assistant_tasks t WHERE ${ownedTask}`,
    runs: Prisma.sql`SELECT a.id AS key,a."taskId" AS parent,a.attempt,a.state::text AS outcome,
      a."startedAt",a."endedAt" FROM assistant_runs a
      JOIN assistant_tasks t ON t.id=a."taskId" WHERE ${ownedTask}`,
  };
}

type Row = {
  key: string;
  parent?: string | null;
  expires_at?: Date | null;
  body?: string | null;
  zone?: string | null;
  quiet_zone?: string | null;
};

function validZone(s: string | null | undefined) {
  if (!s) return null;
  try {
    return new Intl.DateTimeFormat("en", { timeZone: s }).resolvedOptions()
      .timeZone;
  } catch {
    return null;
  }
}

async function snapshot(tx: Prisma.TransactionClient, u: string) {
  const counts: Record<string, number> = {};
  const pages: { kind: string; records: Row[] }[] = [];
  let size = 0,
    total = 0,
    redacted = 0,
    until: Date | null = null;
  for (const [kind, source] of Object.entries(projections(u))) {
    counts[kind] = 0;
    let after: string | null = null;
    for (;;) {
      // Apply the limit before taking locks. Only the current bounded snapshot
      // is held, with no calls to a storage service, model or other network.
      const cursor =
        after === null ? Prisma.empty : Prisma.sql`WHERE key > ${after}`;
      const rows: Row[] = await tx.$queryRaw`SELECT * FROM (${source}) permitted
        ${cursor} ORDER BY key LIMIT ${pageSize} FOR SHARE`;
      if (!rows.length) break;
      after = rows.at(-1)!.key;
      if ((total += rows.length) > maxRecords) throw new ExportLimit();
      counts[kind] += rows.length;
      for (const row of rows) {
        row.key = hash(row.key);
        if (row.parent != null) row.parent = hash(row.parent);
        if (kind === "settings") {
          row.zone = validZone(row.zone);
          row.quiet_zone = validZone(row.quiet_zone);
        }
        if (row.expires_at && (!until || row.expires_at < until))
          until = row.expires_at;
        if ("body" in row && (row.body == null || restricted(row.body))) {
          row.body = null;
          redacted++;
        }
      }
      const page = { kind, records: rows };
      if ((size += Buffer.byteLength(JSON.stringify(page))) > maxBytes)
        throw new ExportLimit();
      pages.push(page);
      if (rows.length < pageSize) break;
    }
  }
  const manifest = {
    version: 2,
    scope: "personal-direct",
    counts,
    redacted,
    total,
    pageCount: pages.length,
  };
  const body = JSON.stringify({ ...manifest, pages });
  const bytes = Buffer.byteLength(body);
  if (bytes > maxBytes) throw new ExportLimit();
  return { manifest: { ...manifest, bytes }, body, until };
}

// Only a random, session-bound proof and snapshot digest persist. A new
// preview replaces the previous one. Confirmation consumes it atomically.
// Sharing the erasure fence and locking all projected source rows serializes
// delivery against deletion, forget and corrections at the commit boundary.
export async function personalExport(
  user: string,
  session: string,
  confirmation?: string,
) {
  return db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock_shared(hashtextextended(${user},529))`;
      if (!confirmation)
        await tx.$executeRaw`INSERT INTO users(id,updated_at)
          SELECT ${user},now() WHERE privacy_open(${user}) ON CONFLICT(id) DO NOTHING`;
      const ticket = confirmation ?? randomUUID();
      const key = hash(
        JSON.stringify(["personal-export-v2", user, session, ticket]),
      );
      const [row] = await tx.$queryRaw<
        { epoch: string }[]
      >`SELECT deletion_version::text AS epoch FROM users
      WHERE id=${user} AND privacy_open(id) AND deletion_scheduled_at IS NULL
      AND (${!confirmation} OR (personal_export_until>clock_timestamp()
        AND substring(personal_export_proof FROM 1 FOR 32)=decode(${key},'hex'))) FOR NO KEY UPDATE`;
      if (!row) return null;
      const { manifest, body, until } = await snapshot(tx, user);
      const proof = key + hash(key + row.epoch + body);
      if (!confirmation) {
        const [saved] = await tx.$queryRaw<{ expires: Date }[]>`UPDATE users
        SET personal_export_proof=decode(${proof},'hex'),
        personal_export_until=least(clock_timestamp()+interval '10 minutes',${until}::timestamptz)
        WHERE id=${user} AND privacy_open(id) RETURNING personal_export_until AS expires`;
        return saved
          ? { preview: { ...manifest, expires: saved.expires, ticket } }
          : null;
      }
      const [consumed] = await tx.$queryRaw<
        { valid: boolean }[]
      >`WITH prior AS MATERIALIZED (
      SELECT personal_export_proof=decode(${proof},'hex') AND personal_export_until>clock_timestamp() AND privacy_open(id) AS valid
      FROM users WHERE id=${user})
      UPDATE users SET personal_export_proof=NULL,personal_export_until=NULL
      FROM prior WHERE id=${user} RETURNING prior.valid`;
      return consumed?.valid ? { body } : null;
    },
    { isolationLevel: "RepeatableRead", timeout: 15000 },
  );
}
