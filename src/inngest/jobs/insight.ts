import "server-only";
import { accountKey } from "@/server/agent/binding";
import { resolveMailPlugin } from "@/server/mail/provider";
import { db } from "@/server/db";
import { Prisma } from "../../../generated/prisma";

// Read the existing sync/triage projection. Reclassifying every message in
// another worker would duplicate both spend and exposure of message bodies.
export type InboxInsight = {
  id: string;
  threadId: string;
  title: string;
  sender: string;
  label: "urgent" | "important";
  reason: string | null;
  timestamp: Date;
};

// Activity and one-time briefs share owner, freshness, dismissal and thread checks.
const visible = (userId: string) => Prisma.sql`
 FROM priority_scores p
 JOIN sync_items s ON s.user_id=p.user_id AND s.thread_id=p.thread_id AND s.corsair_entity_id=p.corsair_entity_id
 JOIN corsair_entities e ON e.id=s.corsair_entity_id
 JOIN corsair_accounts a ON e.account_id=a.id AND a.tenant_id=s.user_id
 JOIN corsair_integrations i ON i.id=a.integration_id AND i.name='gmail'
 WHERE s.user_id=${userId} AND s.org_id IS NULL AND s.shared_inbox_id IS NULL
   AND s.type='email' AND s.unread AND p.label IN ('urgent','important')
   AND s.timestamp BETWEEN NOW() - interval '14 days' AND NOW()
   AND NOT EXISTS (SELECT 1 FROM audit_logs l WHERE l.id='insight-dismiss-' || s.id
     AND l.actor_user_id=s.user_id AND l.action='insight.dismissed')
   AND NOT EXISTS (SELECT 1 FROM sync_items newer WHERE newer.user_id=s.user_id
       AND newer.type='email' AND newer.thread_id=s.thread_id AND newer.timestamp>s.timestamp)
`;
const rank = Prisma.sql`ORDER BY (p.label='urgent') DESC, s.timestamp DESC, s.id DESC`;

// The caller gates Gmail access before and after this bounded metadata read.
// In particular s.title can contain a snippet when a subject was missing.
export async function cachedGmailPriorities(userId: string) {
  return db.$queryRaw<
    (Pick<InboxInsight, "threadId" | "label" | "timestamp"> & {
      manual: boolean;
    })[]
  >`
 SELECT s.thread_id AS "threadId", p.label, s.timestamp, p.source='manual' AS manual
 ${visible(userId)}
   AND e.entity_type='messages' AND e.data->>'threadId'=s.thread_id
   AND s.thread_id ~ '^[A-Za-z0-9_-]{1,160}$'
   AND e.data->'labelIds' @> '["INBOX","UNREAD"]'::jsonb
   AND NOT (e.data->'labelIds' ?| array['SENT','SPAM','TRASH','DRAFT'])
 ${rank}
 LIMIT 4`;
}

// Match the projection and the source headers. Select only evidence that
// can appear in a personal meeting brief, never a subject, body or sender.
export async function cachedGuestMail(
  userId: string,
  sender: string,
  now: Date,
) {
  const since = new Date(+now - 30 * 86400000);
  const [message] = await db.$queryRaw<
    { threadId: string; timestamp: Date; unread: boolean }[]
  >`
 SELECT s.thread_id AS "threadId", s.timestamp, e.data->'labelIds' ? 'UNREAD' AS unread
 FROM sync_items s
 JOIN corsair_entities e ON e.id=s.corsair_entity_id
 JOIN corsair_accounts a ON e.account_id=a.id AND a.tenant_id=s.user_id
 JOIN corsair_integrations i ON i.id=a.integration_id AND i.name='gmail'
 CROSS JOIN LATERAL (
   SELECT min(h->>'value') AS value
   FROM jsonb_array_elements(
     CASE WHEN jsonb_typeof(e.data#>'{payload,headers}')='array'
       THEN e.data#>'{payload,headers}' ELSE '[]'::jsonb END
   ) h
   WHERE lower(h->>'name')='from'
   HAVING count(*)=1
 ) header
 WHERE s.user_id=${userId} AND s.org_id IS NULL AND s.shared_inbox_id IS NULL
   AND s.type='email' AND s.from_email=${sender} AND s.timestamp BETWEEN ${since} AND ${now}
   AND e.entity_type='messages' AND e.data->>'threadId'=s.thread_id
   AND s.thread_id ~ '^[A-Za-z0-9_-]{1,160}$'
   AND e.data->>'internalDate'=(extract(epoch FROM s.timestamp)*1000)::bigint::text
   AND e.data->'labelIds' @> '["INBOX"]'::jsonb
   AND NOT (e.data->'labelIds' ?| array['SENT','SPAM','TRASH','DRAFT'])
   AND (lower(btrim(header.value))=${sender} OR
     lower(substring(btrim(header.value) FROM '^[^<>,;@[:cntrl:]]*<([^<>]+)>$'))=${sender})
 ORDER BY s.timestamp DESC, s.id DESC
 LIMIT 1`;
  return message;
}

export async function inboxInsights(
  userId: string,
  filters: { thread?: string; item?: string; limit: number },
) {
  const plugin = await resolveMailPlugin({ kind: "user", userId });
  if (plugin !== "gmail") return [];
  const account = await accountKey(userId, plugin).catch(() => null);
  if (!account) return [];
  const rows = await db.$queryRaw<InboxInsight[]>`
 SELECT s.id, s.thread_id AS "threadId", left(s.title,180) AS title,
     left(coalesce(nullif(s.from_name,''),s.from_email,'Gmail'),100) AS sender,
     p.label, left(p.reason,240) AS reason, s.timestamp
 ${visible(userId)}
   AND (${filters.thread ?? null}::text IS NULL OR s.thread_id=${filters.thread ?? null})
   AND (${filters.item ?? null}::text IS NULL OR s.id=${filters.item ?? null})
 ${rank}
 LIMIT ${filters.limit}`;
  if (
    rows.length &&
    account !== (await accountKey(userId, plugin).catch(() => null))
  )
    return [];
  return rows;
}
