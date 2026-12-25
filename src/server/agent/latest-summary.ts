import "server-only";
import { activityLabel } from "@/lib/activity-label";
import type { QuietRequest } from "@/lib/quiet-hours";
import { db } from "@/server/db";
import type { Identity } from "./goals";

const limit = 6;

export async function latestSummary(
  { userId, timeZone }: Pick<Identity, "userId" | "timeZone">,
  { hinglish: hi, morning }: Extract<QuietRequest, { action: "details" }>,
) {
  // Read the receipt and current Activity state in one snapshot. Never
  // substitute another group if this one is fully read or unconfirmed.
  const rows = await db.$queryRaw<
    {
      claimedAt: Date;
      uncertain: boolean;
      remaining: number;
      entries: string[];
    }[]
  >`
    WITH members AS (
      SELECT e.id, e.delivery, e.seen, e."createdAt", t.paused, t.state
      FROM assistant_latest_summaries r
      JOIN assistant_events e ON e.id = ANY(r.event_ids)
      JOIN assistant_tasks t ON t.id = e."taskId" AND t.user_id = r.id
      WHERE r.id = ${userId} AND t.workspace IS NULL
    ), unread AS (
      SELECT id, "createdAt" FROM members
      WHERE delivery = 'summarized' AND NOT seen AND NOT paused AND state <> 'canceled'
    )
    SELECT r.claimed_at AS "claimedAt",
      EXISTS(SELECT 1 FROM members WHERE delivery = 'uncertain') AS uncertain,
      (SELECT count(*)::int FROM unread) AS remaining,
      ARRAY(
        SELECT left(e.message, 512) FROM unread u JOIN assistant_events e ON e.id = u.id
        ORDER BY u."createdAt" DESC, u.id DESC LIMIT ${limit}
      ) AS entries
    FROM assistant_latest_summaries r WHERE r.id = ${userId}
  `.catch(() => null);
  if (!rows)
    return hi
      ? "Abhi summary verify nahi ho payi. Activity dekho."
      : "I couldn’t verify the latest summary. Check Activity.";
  const latest = rows[0];
  if (!latest)
    return hi
      ? "Abhi koi saved quiet hours summary nahi hai. Activity dekho."
      : "No saved quiet hours summary yet. Check Activity for earlier alerts.";
  if (latest.uncertain)
    return hi
      ? "Latest summary ki delivery confirm nahi hui. Activity dekho."
      : "I couldn’t confirm delivery of the latest summary. Check Activity.";
  const stamp = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  if (
    morning &&
    Number(
      stamp.formatToParts(latest.claimedAt).find((p) => p.type === "hour")
        ?.value,
    ) >= 12
  )
    return "Latest summary subah ki nahi hai. Use dekhne ke liye “Latest quiet hours summary dikhao” likho.";
  const title =
    (hi ? "Aakhri summary" : "Latest summary") +
    " · " +
    stamp.format(latest.claimedAt) +
    " (" +
    timeZone +
    ")";
  if (!latest.remaining)
    return (
      title +
      "\n\n" +
      (hi
        ? "Is summary mein koi unread personal item nahi bacha."
        : "No unread personal items left in this summary.")
    );
  const status = hi
    ? latest.remaining === 1
      ? "1 personal alert abhi unread hai."
      : latest.remaining + " personal alerts abhi unread hain."
    : latest.remaining === 1
      ? "1 unread personal item"
      : latest.remaining + " unread personal items";
  const lines = latest.entries.map((text) => "- " + activityLabel(text));
  if (latest.remaining > limit)
    lines.push(
      hi
        ? "Baaki alerts Activity mein dekho."
        : "See Activity for the remaining alerts.",
    );
  return [title, status, lines.join("\n")].join("\n\n");
}
