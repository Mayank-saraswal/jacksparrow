import "server-only";
import { accountKey } from "@/server/agent/binding";
import { resolveMailPlugin } from "@/server/mail/provider";
import { db } from "@/server/db";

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
 FROM priority_scores p
 JOIN sync_items s ON s.user_id=p.user_id AND s.thread_id=p.thread_id AND s.corsair_entity_id=p.corsair_entity_id
 JOIN corsair_entities e ON e.id=s.corsair_entity_id
 JOIN corsair_accounts a ON e.account_id=a.id AND a.tenant_id=s.user_id
 JOIN corsair_integrations i ON i.id=a.integration_id AND i.name='gmail'
 WHERE s.user_id=${userId} AND s.org_id IS NULL AND s.shared_inbox_id IS NULL
   AND s.type='email' AND s.unread AND p.label IN ('urgent','important')
   AND s.timestamp BETWEEN NOW() - interval '14 days' AND NOW()
   AND (${filters.thread ?? null}::text IS NULL OR s.thread_id=${filters.thread ?? null})
   AND (${filters.item ?? null}::text IS NULL OR s.id=${filters.item ?? null})
   AND NOT EXISTS (SELECT 1 FROM audit_logs l WHERE l.id='insight-dismiss-' || s.id
     AND l.actor_user_id=s.user_id AND l.action='insight.dismissed')
   AND NOT EXISTS (SELECT 1 FROM sync_items newer WHERE newer.user_id=s.user_id
       AND newer.type='email' AND newer.thread_id=s.thread_id AND newer.timestamp>s.timestamp)
 ORDER BY (p.label='urgent') DESC, s.timestamp DESC, s.id DESC
 LIMIT ${filters.limit}`;
  if (
    rows.length &&
    account !== (await accountKey(userId, plugin).catch(() => null))
  )
    return [];
  return rows;
}
