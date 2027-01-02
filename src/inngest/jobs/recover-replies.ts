import { recordSweep } from "@/server/scale/sweeps";
import { duePages } from "@/server/scale/mail-page";
import { draining } from "@/server/scale/intent";
import { cachedReplyHeader } from "@/server/mail/gmail-reply";
import { inngest } from "../client";
import { db } from "@/server/db";
import { onReply } from "@/server/agent/goals";
import { parseAddress } from "@/lib/email";

type Candidate = {
  accountId: string;
  userId: string;
  threadId: string;
  messageId: string;
  sender: string;
  at: string;
  entity: string;
  revision: string;
};

// A processed Gmail callback can persist an entity before the event dispatch
// fails. Match only active watches, using metadata. No provider or model call.
// Recheck state, account, timestamps and scope in the normal notification path.
async function recover() {
  const rows = await db.$queryRaw<Candidate[]>`
 WITH watches AS (
  SELECT id, user_id,scope->>'account' binding, scope->>'threadId' AS thread, lower(scope->>'sender') AS sender,
     greatest(extract(epoch FROM "createdAt")*1000,
       CASE WHEN scope->>'activeSince' ~ '^[0-9]{13}$' THEN (scope->>'activeSince')::bigint ELSE 0 END) AS since
  FROM assistant_tasks t WHERE NOT EXISTS(SELECT FROM gmail_subscriptions g WHERE g.task_id=t.id AND g.task_version=t.version)
  AND kind='reply' AND state='waiting_for_event' AND NOT paused AND "expiresAt">now() AND privacy_valid(user_id,workspace,"createdAt")
 )
 SELECT DISTINCT ON (w.id) a.id AS "accountId", w.user_id AS "userId", w.thread AS "threadId", e.entity_id AS "messageId",
    header.value AS sender, e.data->>'internalDate' AS at, e.id entity,feed_revision(e,a) revision
 FROM watches w
 JOIN corsair_accounts a ON a.tenant_id=w.user_id AND gmail_watch_key(a)=w.binding
 JOIN corsair_integrations i ON i.id=a.integration_id AND i.name='gmail'
 JOIN corsair_entities e ON e.account_id=a.id AND e.entity_type='messages'
   AND e.data->>'threadId'=w.thread
 ${cachedReplyHeader}
 WHERE e.updated_at > NOW()-interval '48 hours'
 AND e.data->'labelIds' @> '["INBOX"]'::jsonb
 AND NOT (e.data->'labelIds' ?| array['SENT','SPAM','TRASH','DRAFT'])
 AND CASE WHEN e.data->>'internalDate' ~ '^[0-9]{13}$' THEN (e.data->>'internalDate')::bigint ELSE 0 END
    BETWEEN w.since+1 AND EXTRACT(EPOCH FROM now())*1000
 AND length(header.value) BETWEEN 3 AND 512
 AND (w.sender IS NULL OR lower(btrim(coalesce(substring(header.value from '<([^>]+)>$'), header.value)))=w.sender)
 ORDER BY w.id,e.data->>'internalDate',e.id
 LIMIT 100`;
  let matched = 0;
  for (const row of rows) {
    matched += await onReply({
      ...row,
      source: { id: row.entity, revision: row.revision },
      at: new Date(Number(row.at)),
      labels: ["INBOX"],
      sender: parseAddress(row.sender).email.toLowerCase(),
    });
  }
  return { checked: rows.length, matched };
}
export const recoverReplies = inngest.createFunction(
  {
    id: "recover-cached-replies",
    concurrency: { limit: 1 },
    retries: 2,
    triggers: { cron: "*/5 * * * *" },
  },
  async ({ step, event }) => {
    const observe = () =>
      step.run("observe-sweep", () => recordSweep("replies", event?.ts));
    if (draining()) {
      await observe();
      return { checked: 0, matched: 0 };
    }
    const matched = await step.run("match-cached-replies", recover);
    if (process.env.HEDWIGS_GMAIL_RECONCILE === "1")
      await step.run("watch-metadata", duePages);
    await observe();
    return matched;
  },
);
