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
  e.seen OR t.paused OR t.state = 'canceled' OR l.id IS NULL
  OR l.channel NOT IN ('telegram','whatsapp')
  OR e.delivery_link_id IS DISTINCT FROM l.id
)`;
const eligible = () => Prisma.sql`(
  ${inactive} OR public.hedwigs_quiet_at(${new Date()}::timestamptz, p.quiet_zone, p.quiet_start, p.quiet_end) IS NOT TRUE
)`;

export async function dueNotifications() {
  const rows = await db.$queryRaw<{ id: string; userId: string }[]>`
    SELECT e.id, t.user_id AS "userId"
    FROM assistant_events e, ${source}
    WHERE e."taskId" = t.id AND e.delivery = 'queued' AND ${eligible()}
    ORDER BY e."createdAt", e.id LIMIT 100`;
  // Preserve the outbox checkpoint shape across Inngest replays.
  return rows.map(({ id, userId }) => ({ id, task: { userId } }));
}

// Recheck on the actual claim. A queued wake may have crossed a time
// boundary, a read, a cancellation, or a change of destination.
export async function deliver(id: string, userId: string) {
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
  if (claim?.delivery !== "uncertain" || !claim.channel || !claim.chat)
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
