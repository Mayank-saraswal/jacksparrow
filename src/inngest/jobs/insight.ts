import "server-only";
import { cachedReplyHeader } from "@/server/mail/gmail-reply";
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

// RFC 5322 §3.6.4. Accept a single common dot-atom ID. Do not guess from
// a subject, References chain, multiple parents or a shared thread ID.
const atom = "[A-Za-z0-9_+-]+";
const dots = `${atom}([.]${atom})*`;
const messageId = `^<${dots}@${dots}>$`;
function singleId(field: "message-id" | "in-reply-to") {
  return Prisma.sql`(
    SELECT btrim(min(h->>'value'), E' \\t')
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(e.data#>'{payload,headers}')='array'
        THEN e.data#>'{payload,headers}' ELSE '[]'::jsonb END
    ) h
    WHERE lower(h->>'name')=${field}
    HAVING count(*)=1 AND max(octet_length(h->>'value'))<=254
  )`;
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
    {
      threadId: string;
      timestamp: Date;
      unread: boolean;
      replyAt: Date | null;
    }[]
  >`
 WITH guest AS (
 SELECT s.thread_id, s.timestamp, e.data->'labelIds' ? 'UNREAD' AS unread,
   e.account_id, ${singleId("message-id")} AS parent
 FROM sync_items s
 JOIN corsair_entities e ON e.id=s.corsair_entity_id
 JOIN corsair_accounts a ON e.account_id=a.id AND a.tenant_id=s.user_id
 JOIN corsair_integrations i ON i.id=a.integration_id AND i.name='gmail'
 ${cachedReplyHeader}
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
 LIMIT 1
 )
 SELECT guest.thread_id AS "threadId", guest.timestamp, guest.unread,
   (SELECT max(s.timestamp)
    FROM sync_items s
    JOIN corsair_entities e ON e.id=s.corsair_entity_id
    ${cachedReplyHeader}
    WHERE guest.parent ~ ${messageId}
      AND s.user_id=${userId} AND s.org_id IS NULL AND s.shared_inbox_id IS NULL
      AND s.type='email' AND s.thread_id=guest.thread_id AND e.account_id=guest.account_id
      AND s.timestamp>guest.timestamp AND s.timestamp<=${now}
      AND e.entity_type='messages' AND e.data->>'threadId'=s.thread_id
      AND e.data->>'internalDate'=(extract(epoch FROM s.timestamp)*1000)::bigint::text
      AND e.data->'labelIds' @> '["SENT"]'::jsonb
      AND NOT (e.data->'labelIds' ?| array['SPAM','TRASH','DRAFT'])
      AND ${singleId("in-reply-to")}=guest.parent
   ) AS "replyAt"
 FROM guest`;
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
