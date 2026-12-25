import "server-only";
import { createHash } from "node:crypto";
import { activityLabel } from "@/lib/activity-label";
import { goalInput } from "@/lib/goal";
import type { SummaryReminder } from "@/lib/summary-reminder";
import { db } from "@/server/db";
import { day, type Identity } from "./goals";
import { summaryPage } from "./latest-summary";
import { quietPrefix, summaryReminderPrefix } from "./quiet-hours";

const marker = "Reminder · ";

export async function repeatSummaryReminder(
  identity: Identity,
  incomingId: string,
  { index, minutes, hinglish: hi }: SummaryReminder,
) {
  const { userId, conversationId, timeZone } = identity;
  const clarify = hi
    ? "Kis reminder ki baat hai? Naam aur time saath likho, jaise “30 minute baad yaad dilana ki bill bharna hai”."
    : "Which reminder do you mean? Include the name and time, like “Remind me in 30 minutes to pay the bill”.";
  if (!conversationId || identity.workspace || index === undefined || !minutes)
    return clarify;
  const unavailable = hi
    ? "Is reminder ko verify nahi kar paya. Activity mein check karo."
    : "I couldn’t verify that unread reminder. Check Activity.";
  const wakeAt = new Date(Date.now() + minutes * 60_000);

  return db
    .$transaction(async (tx) => {
      // Never search past an intervening turn or trust client history. If
      // another turn arrived first, ask for an explicit label instead.
      const [previous] = await tx.$queryRaw<
        {
          cursor: string | null;
          content: string;
          expired: boolean;
          earlier: boolean;
        }[]
      >`
      SELECT m.summary_after_id AS cursor, m.content,
        m.created_at <= CURRENT_TIMESTAMP - interval '15 minutes' AS expired,
        m.created_at < incoming.created_at AS earlier
      FROM chat_conversations c
      JOIN chat_messages incoming ON incoming.conversation_id=c.id
      JOIN chat_messages m ON m.conversation_id=c.id AND m.id <> incoming.id
      WHERE c.id=${conversationId} AND c.user_id=${userId} AND c.workspace IS NULL
        AND incoming.id=${incomingId} AND incoming.role='user'
      ORDER BY m.created_at DESC, m.id DESC LIMIT 1`;
      if (
        !previous?.earlier ||
        !previous.cursor ||
        !previous.content.startsWith(quietPrefix)
      )
        return clarify;
      if (previous.expired)
        return hi
          ? "15 minute ho gaye. Phir se “Latest quiet hours summary dikhao” likho."
          : "This page expired. Ask “Show my latest quiet hours summary” again.";
      const id = summaryPage(previous.cursor)?.ids?.[index];
      if (!id) return clarify;

      // Keep the current receipt, event and task stable until the one-shot
      // reminder is saved. The selected label must have been visible in full.
      const [event] = await tx.$queryRaw<{ message: string }[]>`
      SELECT e.message FROM assistant_latest_summaries r
      JOIN assistant_events e ON e.id = ANY(r.event_ids)
      JOIN assistant_tasks t ON t.id = e."taskId" AND t.user_id = r.id
      WHERE r.id=${userId} AND e.id=${id} AND e.delivery='summarized'
        AND NOT e.seen AND e.key LIKE 'wake:%' AND length(e.message) <= 140
        AND t.workspace IS NULL AND t.kind='reminder' AND NOT t.paused
        AND t.state IN ('completed','waiting_for_event','running')
      FOR SHARE OF r, e, t`;
      if (!event?.message.startsWith(marker)) return unavailable;
      const message = event.message;
      const shown = previous.content
        .split("\n")
        .filter((s) => s.startsWith("- "))[index];
      const quoted = activityLabel(message);
      if (quoted !== "`" + message + "`" || shown !== "- " + quoted)
        return clarify;
      const spec = goalInput.safeParse({
        kind: "reminder",
        goal: message.slice(marker.length),
        at: wakeAt.toISOString(),
      });
      if (!spec.success) return clarify;

      // One follow-up per source event, even across conversations and after
      // cancellation. A retry must never overwrite an edit or revive a task.
      const taskId =
        summaryReminderPrefix +
        createHash("sha256")
          .update(JSON.stringify([userId, id]))
          .digest("hex");
      const { count } = await tx.assistantTask.createMany({
        skipDuplicates: true,
        data: {
          ...identity,
          id: taskId,
          goal: spec.data.goal,
          kind: "reminder",
          state: "waiting_for_event",
          wakeAt,
          expiresAt: new Date(wakeAt.getTime() + day),
          scope: { ...spec.data, source: "clock", stop: "first delivery" },
        },
      });
      if (!count)
        return hi
          ? "Is alert ka reminder pehle hi bana tha. Activity mein status dekho."
          : "A reminder was already created for this alert. Check Activity for its status.";
      const when =
        wakeAt.toLocaleString("en-US", {
          timeZone,
          dateStyle: "medium",
          timeStyle: "short",
        }) +
        " (" +
        timeZone +
        ")";
      const label = activityLabel(spec.data.goal);
      return hi
        ? label +
            " · " +
            when +
            " par sirf Hedwigs Activity aur is chat mein yaad dilaunga."
        : "I’ll remind you about " +
            label +
            " on " +
            when +
            " in Hedwigs Activity and this chat only.";
    })
    .catch(() => unavailable);
}
