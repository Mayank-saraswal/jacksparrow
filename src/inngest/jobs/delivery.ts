import { accountKey } from "@/server/agent/binding";
import { draining } from "@/server/scale/intent";
import { Prisma } from "../../../generated/prisma";
import { db } from "@/server/db";
import { sendChannelText } from "@/server/channels/dispatch";
import { inngest } from "../client";

// Check eligibility *before* limiting the queue. Held notices keep their
// original timestamp and cannot consume the entire clock batch.
const source = Prisma.sql`
  assistant_tasks t
  LEFT JOIN user_preferences p ON p.user_id = t.user_id
  LEFT JOIN channel_links l ON l.id = p.delivery_link_id AND l.user_id = t.user_id`;
const inactive = Prisma.sql`(
  NOT privacy_valid(t.user_id,t.workspace,t."createdAt") OR e.seen OR t.paused OR t.state = 'canceled' OR l.id IS NULL
  OR (t.kind='reply' AND NOT EXISTS (SELECT FROM corsair_accounts a
    JOIN corsair_integrations i ON i.id=a.integration_id AND i.name='gmail'
    WHERE a.tenant_id=t.user_id AND gmail_watch_key(a)=t.scope->>'account'))
  OR l.channel NOT IN ('telegram','whatsapp')
  OR e.delivery_link_id IS DISTINCT FROM l.id
  OR (e.delivery = 'summary_queued' AND p.quiet_summary IS NULL)
)`;
const eligible = (at = new Date()) => Prisma.sql`(
  ${inactive} OR public.hedwigs_quiet_at(${at}::timestamptz, p.quiet_zone, p.quiet_start, p.quiet_end) IS NOT TRUE
)`;

export async function dueNotifications() {
  // Give direct reply watches a bounded head start. Older notices age
  // ahead automatically, and quiet-hour eligibility always wins.
  const rows = await db.$queryRaw<{ id: string; userId: string }[]>`
    SELECT id, user_id AS "userId" FROM (
      (SELECT e.id, t.user_id, e."createdAt" - CASE WHEN t.kind='reply' THEN interval '5 minutes' ELSE interval '0 minutes' END AS "createdAt"
       FROM assistant_events e, ${source}
       WHERE e."taskId" = t.id AND e.delivery = 'queued' AND ${eligible()}
       ORDER BY 3, e.id)
      UNION ALL
      (SELECT DISTINCT ON (t.user_id) e.id, t.user_id, e."createdAt"
       FROM assistant_events e, ${source}
       WHERE e."taskId" = t.id AND e.delivery = 'summary_queued' AND ${eligible()}
       ORDER BY t.user_id, e."createdAt", e.id)
    ) due ORDER BY row_number() over(partition by user_id order by "createdAt",id),"createdAt", id LIMIT 100`;
  // Preserve the outbox checkpoint shape across Inngest replays.
  return rows.map(({ id, userId }) => ({ id, task: { userId } }));
}

// A changed destination or audience invalidates the whole claimed batch.
// Never resubmit an uncertain delivery, even if the old link is restored.
async function stillAuthorized(
  ids: string[],
  userId: string,
  channel: string,
  chat: string,
  language?: string,
) {
  const rows = await db.$queryRaw<
    { id: string; binding: string | null }[]
  >`SELECT e.id,CASE WHEN t.kind='reply' THEN t.scope->>'account' END binding FROM assistant_events e, ${source}
 WHERE e.id IN (${Prisma.join(ids)}) AND t.user_id=${userId} AND t.id=e."taskId"
 AND e.delivery='uncertain' AND l.channel=${channel} AND l.external_chat_id=${chat}
 AND (${language ?? null}::text IS NULL OR p.quiet_summary=${language ?? null})
 AND NOT ${inactive} AND public.hedwigs_quiet_at(${new Date()}::timestamptz,p.quiet_zone,p.quiet_start,p.quiet_end) IS NOT TRUE`;
  if (rows.length === ids.length) {
    if (!rows.some((row) => row.binding)) return true;
    // The linked transport carries only a generic ping. A disconnected
    // personal account must still suppress it, even before row deletion.
    const binding = await accountKey(userId, "gmail").catch(() => null);
    if (
      binding &&
      rows.every((row) => !row.binding || row.binding === binding)
    ) {
      const [fresh] = await db.$queryRaw<
        { ok: boolean }[]
      >`SELECT count(*)=${ids.length} ok FROM assistant_events e, ${source}
      WHERE e.id IN (${Prisma.join(ids)}) AND t.user_id=${userId} AND t.id=e."taskId"
      AND e.delivery='uncertain' AND l.channel=${channel} AND l.external_chat_id=${chat}
      AND (${language ?? null}::text IS NULL OR p.quiet_summary=${language ?? null})
      AND NOT ${inactive} AND public.hedwigs_quiet_at(${new Date()}::timestamptz,p.quiet_zone,p.quiet_start,p.quiet_end) IS NOT TRUE`;
      if (fresh?.ok) return true;
    }
  }
  // No provider call has started. A quiet boundary crossed during the
  // claim returns still-authorized notices to their original queue.
  await db.$executeRaw`UPDATE assistant_events e SET delivery=${language ? "summary_queued" : "queued"}
   FROM ${source} WHERE e.id IN (${Prisma.join(ids)}) AND t.user_id=${userId} AND t.id=e."taskId"
   AND e.delivery='uncertain' AND l.channel=${channel} AND l.external_chat_id=${chat}
   AND NOT ${inactive} AND public.hedwigs_quiet_at(${new Date()}::timestamptz,p.quiet_zone,p.quiet_start,p.quiet_end) IS TRUE`;
  await db.assistantEvent.updateMany({
    where: { id: { in: ids }, delivery: "uncertain" },
    data: { delivery: "skipped" },
  });
  return false;
}

function summaryText(total: number, reminders: number, hi: boolean) {
  const updates = total - reminders;
  const counts = [
    reminders &&
      reminders + (reminders === 1 ? " unread reminder" : " unread reminders"),
    updates &&
      updates +
        (reminders ? " other" : " unread") +
        (updates === 1 ? " update" : " updates"),
  ].filter(Boolean);
  return (
    "Quiet hours · " +
    counts.join(hi ? " aur " : " and ") +
    (hi
      ? ". Details ke liye Hedwigs Activity kholo."
      : ". Open Hedwigs Activity for details.")
  );
}

// Claim in a stable order. An overlapping wake must still own its anchor in
// the locked batch. Do not skip locked rows and split a single notification.
async function deliverSummary(id: string, userId: string) {
  // Save only the exact group this claim will attempt. A lost provider reply
  // must not make a previous, unrelated summary look like the latest one.
  const claimedAt = new Date();
  const batch = await db.$queryRaw<
    {
      id: string;
      delivery: string;
      channel: string | null;
      chat: string | null;
      language: string | null;
      reminder: boolean;
    }[]
  >`
    WITH batch AS (
      SELECT e.id, ${inactive} AS discard, l.channel, l.external_chat_id AS chat,
        p.quiet_summary AS language, t.kind = 'reminder' AS reminder
      FROM assistant_events e, ${source}
      WHERE e."taskId" = t.id AND t.user_id = ${userId}
        AND e.delivery = 'summary_queued' AND ${eligible(claimedAt)}
      ORDER BY e."createdAt", e.id LIMIT 500 FOR UPDATE OF e
    ), claimed AS (
      UPDATE assistant_events e
      SET delivery = CASE WHEN b.discard THEN 'skipped' ELSE 'uncertain' END
      FROM batch b
      WHERE e.id = b.id AND e.delivery = 'summary_queued'
        AND EXISTS (SELECT 1 FROM batch WHERE id = ${id})
      RETURNING e.id, e.delivery, b.channel, b.chat, b.language, b.reminder
    ), receipt AS (
      INSERT INTO assistant_latest_summaries (id, claimed_at, event_ids)
      SELECT ${userId}, ${claimedAt}::timestamptz, array_agg(id ORDER BY id)
      FROM claimed WHERE delivery = 'uncertain' HAVING count(*) > 0
      ON CONFLICT (id) DO UPDATE SET
        claimed_at = excluded.claimed_at, event_ids = excluded.event_ids
    )
    SELECT * FROM claimed`;
  const active = batch.filter((row) => row.delivery === "uncertain");
  const first = active[0];
  if (!first?.chat || !first.channel || !first.language) return "skipped";
  if (
    !(await stillAuthorized(
      active.map((r) => r.id),
      userId,
      first.channel,
      first.chat,
      first.language,
    ))
  )
    return "skipped";
  const text = summaryText(
    active.length,
    active.filter((row) => row.reminder).length,
    first.language === "hi",
  );
  try {
    await sendChannelText(first.channel, first.chat, text);
  } catch {
    return "uncertain";
  }
  // A count does not authorize the linked reminder recap to show any text.
  await db.assistantEvent.updateMany({
    where: { id: { in: active.map((row) => row.id) }, delivery: "uncertain" },
    data: { delivery: "summarized" },
  });
  return "summarized";
}

// Recheck on the actual claim. A queued wake may have crossed a time
// boundary, a read, a cancellation, or a change of destination.
export async function deliver(id: string, userId: string) {
  if (draining()) return "skipped";
  const [claim] = await db.$queryRaw<
    {
      delivery: string;
      channel: string | null;
      chat: string | null;
      reminder: string | null;
    }[]
  >`
    UPDATE assistant_events e
    SET delivery = CASE WHEN ${inactive} THEN 'skipped' ELSE 'uncertain' END
    FROM ${source}
    WHERE e.id = ${id} AND e."taskId" = t.id AND t.user_id = ${userId}
      AND e.delivery = 'queued' AND ${eligible()}
    RETURNING e.delivery, l.channel, l.external_chat_id AS chat,
      CASE WHEN t.kind = 'reminder' THEN e.message END AS reminder`;
  if (!claim) return deliverSummary(id, userId);
  if (claim.delivery !== "uncertain" || !claim.channel || !claim.chat)
    return "skipped";
  if (!(await stillAuthorized([id], userId, claim.channel, claim.chat)))
    return "skipped";
  // At-most-once. The Activity event survives an ambiguous provider outcome.
  try {
    await sendChannelText(
      claim.channel,
      claim.chat,
      claim.reminder ?? "A new update is ready in Hedwigs Activity.",
    );
  } catch {
    return "uncertain";
  }
  await db.assistantEvent.update({ where: { id }, data: { delivery: "sent" } });
  return "sent";
}

export const assistantDelivery = inngest.createFunction(
  {
    id: "assistant-delivery",
    triggers: { event: "assistant/notify" },
    concurrency: { limit: 1, key: "event.data.userId" },
    retries: 2,
  },
  async ({ event, step }) => {
    const { id, userId } = event.data as { id: string; userId: string };
    return step.run("deliver", () => deliver(id, userId));
  },
);
