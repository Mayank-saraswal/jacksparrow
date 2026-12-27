import "server-only";
import {
  ciDeliveryMarker,
  cityChoiceTag,
  deploymentTag,
  pullTag,
  rangeTag,
  reminderTag,
  repositoryPullTag,
  repositoryTag,
  retryTags,
} from "./follow-up";
import { z } from "zod";
import { activityLabel } from "@/lib/activity-label";
import { summaryMoreRequest, type QuietRequest } from "@/lib/quiet-hours";
import { db } from "@/server/db";
import type { Identity } from "./goals";

const limit = 6;
const pageIds = z.array(z.string().min(1)).min(1).max(limit);

// The server-only TEXT cursor used to store just the last ID. Old pages
// still allow pagination but cannot establish which item was second.
export function summaryPage(cursor: string) {
  if (cursor === ciDeliveryMarker) return;
  if (
    [
      reminderTag,
      cityChoiceTag,
      rangeTag,
      deploymentTag,
      pullTag,
      repositoryPullTag,
      repositoryTag,
      ...Object.values(retryTags),
    ].some((tag) => cursor.startsWith(tag))
  )
    return;
  if (!cursor.startsWith("v1:")) return { afterId: cursor };
  try {
    const ids = pageIds.parse(JSON.parse(cursor.slice(3)));
    return { afterId: ids.at(-1)!, ids };
  } catch {
    return undefined;
  }
}

type Boundary = { afterId: string; expired: boolean };

// Read before appending the incoming turn. Only the immediately preceding
// server reply can supply a boundary. Never search back past a topic change.
export async function summaryContinuation(
  { userId, conversationId }: Identity,
  text: string,
) {
  const request = summaryMoreRequest(text);
  if (!request || !conversationId) return;
  const [previous] = await db.$queryRaw<
    { afterId: string | null; expired: boolean }[]
  >`
    SELECT m.summary_after_id AS "afterId",
           m.created_at <= CURRENT_TIMESTAMP - interval '15 minutes' AS expired
    FROM chat_messages m JOIN chat_conversations c ON c.id=m.conversation_id
    WHERE c.id=${conversationId} AND c.user_id=${userId} AND c.workspace IS NULL
    ORDER BY m.created_at DESC, m.id DESC LIMIT 1`;
  if (!previous?.afterId) return;
  const page = summaryPage(previous.afterId);
  if (page)
    return { request, afterId: page.afterId, expired: previous.expired };
}

export async function latestSummary(
  { userId, timeZone }: Pick<Identity, "userId" | "timeZone">,
  { hinglish: hi, morning }: Extract<QuietRequest, { action: "details" }>,
  previous?: Boundary,
) {
  if (previous?.expired)
    return hi
      ? "15 minute ho gaye. Phir se “Latest quiet hours summary dikhao” likho."
      : "This page expired after 15 minutes. Ask “Show my latest quiet hours summary” to start again.";
  const afterId = previous?.afterId ?? null;
  // Read the receipt and current Activity state in one snapshot. Never
  // substitute another group if this one is fully read or unconfirmed.
  const rows = await db.$queryRaw<
    {
      claimedAt: Date;
      uncertain: boolean;
      remaining: number;
      entries: string[];
      sameGroup: boolean;
      ids: string[];
    }[]
  >`
    WITH members AS (
      SELECT e.id, e.delivery, e.seen, e."createdAt", t.paused, t.state
      FROM assistant_latest_summaries r
      JOIN assistant_events e ON e.id = ANY(r.event_ids)
      JOIN assistant_tasks t ON t.id = e."taskId" AND t.user_id = r.id
      WHERE r.id = ${userId} AND t.workspace IS NULL
    ), boundary AS (
      -- A summarized event belongs to only one claim. Keep the boundary even
      -- if its Activity item has since been read or its task paused.
      SELECT id, "createdAt" FROM members WHERE id=${afterId} AND delivery='summarized'
    ), unread AS (
      SELECT id, "createdAt" FROM members
      WHERE delivery = 'summarized' AND NOT seen AND NOT paused AND state <> 'canceled'
        AND (${afterId}::text IS NULL OR ("createdAt", id) < (SELECT "createdAt", id FROM boundary))
    ), page AS (
      SELECT * FROM unread ORDER BY "createdAt" DESC, id DESC LIMIT ${limit}
    )
    SELECT r.claimed_at AS "claimedAt",
      EXISTS(SELECT 1 FROM boundary) AS "sameGroup",
      ARRAY(SELECT id FROM page ORDER BY "createdAt" DESC, id DESC) AS ids,
      EXISTS(SELECT 1 FROM members WHERE delivery = 'uncertain') AS uncertain,
      (SELECT count(*)::int FROM unread) AS remaining,
      ARRAY(
        SELECT left(e.message, 512) FROM page u JOIN assistant_events e ON e.id = u.id
        ORDER BY u."createdAt" DESC, u.id DESC
      ) AS entries
    FROM assistant_latest_summaries r WHERE r.id = ${userId}
  `.catch(() => null);
  if (!rows)
    return hi
      ? "Abhi summary verify nahi ho payi. Activity dekho."
      : "I couldn’t verify the latest summary. Check Activity.";
  const latest = rows[0];
  if (previous && !latest?.sameGroup)
    return hi
      ? "Summary badal gayi hai. Nayi list ke liye “Latest quiet hours summary dikhao” likho."
      : "The summary changed. Ask “Show my latest quiet hours summary” to review the new list.";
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
  if (previous && !latest.remaining)
    return hi
      ? "Is summary mein aur unread items nahi hain."
      : "No more unread items in this summary.";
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
        ? "Agle alerts ke liye 15 minute mein “Aur dikhao” likho."
        : "Say “Show more” within 15 minutes. See Activity for all alerts.",
    );
  const heading = previous
    ? (hi ? "Aage · " : "Remaining · ") + status
    : status;
  return {
    text: [title, heading, lines.join("\n")].join("\n\n"),
    cursor: "v1:" + JSON.stringify(latest.ids),
  };
}
