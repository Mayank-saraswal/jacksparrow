import "server-only";
import { activityLabel } from "@/lib/activity-label";
import {
  calendarClock,
  endOfLocalDay,
  endOfLocalWeek,
} from "@/lib/calendar-brief";
import { goalInput, localParts, nextRenewal, zone } from "@/lib/goal";
import { recapWindow } from "@/lib/reminder-recap";
import { renewalPrefix } from "@/lib/renewal-agenda";
import { db } from "@/server/db";
import { day, type Identity } from "./goals";

const scanLimit = 100;
const displayLimit = 6;
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

type Plan = {
  goal: string;
  anchor: string | null;
  cents: number | null;
  timeZone: string;
  expiresAt: Date;
  finalAlert: Date | null;
};

// wakeAt belongs to the alert, which may already point at next month.
// A completed tracker can still have one upcoming renewal if its final
// alert was saved in the last 24 hours. Read only the receipt timestamp.
function plans(userId: string, now: Date, includeLabels: boolean) {
  return db.$queryRaw<Plan[]>`
    SELECT CASE WHEN ${includeLabels} THEN t.goal ELSE '' END AS goal,
           t."timeZone", t."expiresAt", t.scope->>'at' AS anchor,
           t.scope->'cents' AS cents, e."createdAt" AS "finalAlert"
    FROM assistant_tasks t
    LEFT JOIN assistant_events e ON t.state = 'completed' AND e."taskId" = t.id
      AND e.key = 'wake:' || t.attempts::text
      AND e."createdAt" > ${new Date(+now - day)}::timestamptz AND e."createdAt" <= ${now}::timestamptz
    WHERE t.user_id = ${userId} AND t.workspace IS NULL AND t.kind = 'subscription'
      AND NOT t.paused AND t."expiresAt" > ${now}::timestamptz
      AND t.scope->>'source' = 'clock' AND t.scope->>'kind' = 'subscription'
      AND ((t.state = 'waiting_for_event' AND t.attempts < t.budget)
        OR (t.state IN ('running','verifying') AND t.attempts <= t.budget)
        OR e.id IS NOT NULL)
    ORDER BY t."updatedAt" DESC, t.id LIMIT ${scanLimit + 1}`.catch(() => null);
}

export async function weeklyRenewals(
  { userId, timeZone }: Pick<Identity, "userId" | "timeZone">,
  hi: boolean,
  view: "list" | "brief" = "list",
) {
  const requested = new Date();
  const boundary = endOfLocalDay(requested, timeZone);
  const end = endOfLocalWeek(requested, boundary, timeZone);
  const rows = await plans(userId, requested, view === "list");
  const now = new Date();
  const warning = hi
    ? "Saare renewals verify nahi ho paye. Subscriptions mein dekho."
    : "I couldn’t verify all renewals. Check Subscriptions.";
  const title = hi
    ? "Is hafte ke baaki renewals"
    : "Remaining renewals this week";
  const header = renewalPrefix + title + " (Mon–Sun, " + timeZone + ")\n\n";
  if (!rows || now >= boundary) return header + warning;

  const items: { at: Date; goal: string; cents: number }[] = [];
  let partial = rows.length > scanLimit;
  for (const row of rows.slice(0, scanLimit)) {
    if (row.expiresAt <= now) continue;
    const anchor = goalInput.shape.at.safeParse(row.anchor);
    if (
      !anchor.success ||
      !anchor.data ||
      !zone.safeParse(row.timeZone).success
    ) {
      partial = true;
      continue;
    }
    const date = nextRenewal(anchor.data, row.timeZone, now);
    if (
      date >= end ||
      date >= row.expiresAt ||
      (row.finalAlert && +date > +row.finalAlert + day)
    )
      continue;
    const cents = goalInput.shape.cents.safeParse(row.cents);
    const start = localParts(new Date(anchor.data), row.timeZone);
    const actual = localParts(date, row.timeZone);
    // A nonexistent local hour may have been shifted by the calendar helper.
    // Don't advertise a precise time or a complete total in that case.
    if (
      !cents.success ||
      !cents.data ||
      start.hour !== actual.hour ||
      start.minute !== actual.minute
    ) {
      partial = true;
      continue;
    }
    items.push({ at: date, goal: row.goal, cents: cents.data });
  }

  if (!items.length)
    return (
      header +
      (partial
        ? warning
        : hi
          ? "Is hafte koi aur saved subscription renew nahi honi hai."
          : "No upcoming renewals in your saved subscriptions this week.")
    );

  const note = hi
    ? "Ye saved plans ke USD estimates hain. Payment verify nahi hua hai."
    : "USD estimates from your saved plans. Payments haven’t been verified.";
  const total = partial
    ? warning
    : (hi ? "Kul estimate" : "Estimated total") +
      " (" +
      items.length +
      ") · " +
      usd.format(items.reduce((sum, item) => sum + item.cents, 0) / 100);
  if (view === "brief")
    return header + (partial ? warning : total + "\n" + note);

  items.sort((a, b) => +a.at - +b.at);
  const date = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const clock = calendarClock(
    timeZone,
    +recapWindow("today", now, timeZone).gte,
    +end - 1,
  );
  const lines = items
    .slice(0, displayLimit)
    .map(
      (item) =>
        "- " +
        date.format(item.at) +
        " · " +
        clock.format(item.at) +
        " · " +
        activityLabel(item.goal) +
        " · " +
        usd.format(item.cents / 100),
    );
  lines.push("\n" + total);
  if (!partial && items.length > displayLimit)
    lines.push(
      hi
        ? "Baaki renewals Subscriptions mein dekho."
        : "See Subscriptions for the remaining renewals.",
    );
  lines.push(note);
  return header + lines.join("\n");
}
