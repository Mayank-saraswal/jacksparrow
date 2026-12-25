import "server-only";
import { Prisma } from "../../../generated/prisma";
import { calendarClock, endOfLocalDay } from "@/lib/calendar-brief";
import { nextReminder } from "@/lib/routine";
import { activityLabel } from "@/lib/activity-label";
import { goalInput, zone } from "@/lib/goal";
import { reminderStatusPrefix } from "@/lib/reminder-status";
import { db } from "@/server/db";
import type { Identity } from "./goals";
import { summaryReminderPrefix } from "./quiet-hours";
import { matchesCalendarWake } from "./reminder-status";

const scanLimit = 32;
const displayLimit = 3;
const agendaLimit = 6;

type Candidate = {
  goal: string;
  wakeAt: Date;
  timeZone: string;
  anchor: string | null;
  cadence: string | null;
  hours: number | null;
  stop: string;
  settled: boolean;
  remaining: number;
  expiresAt: Date;
};

type Schedule = { next?: (previous: Date) => Date };

function verifiedSchedule(row: Candidate, now: number): Schedule | undefined {
  const anchor = goalInput.shape.at.safeParse(row.anchor);
  if (
    !row.settled ||
    !anchor.success ||
    !anchor.data ||
    !zone.safeParse(row.timeZone).success ||
    +row.wakeAt <= now
  )
    return;
  const start = anchor.data;
  const elapsed = row.wakeAt.getTime() - Date.parse(start);
  if (elapsed < 0) return;
  if (row.stop === "first delivery")
    return row.cadence === null && row.hours === null && elapsed === 0
      ? {}
      : undefined;
  if (row.stop !== "expiry or check limit") return;
  if (row.hours !== null) {
    const interval = goalInput.shape.everyHours.safeParse(row.hours);
    if (row.cadence !== null || !interval.success || !interval.data) return;
    const step = interval.data * 3600000;
    if (elapsed % step !== 0) return;
    return { next: (previous) => new Date(+previous + step) };
  }
  const parsed = goalInput.shape.cadence.safeParse(row.cadence);
  if (!parsed.success || !parsed.data) return;
  const cadence = parsed.data;
  if (!matchesCalendarWake(cadence, start, row.timeZone, row.wakeAt, now))
    return;
  return {
    next: (previous) => nextReminder(cadence, start, row.timeZone, previous),
  };
}

// A single bounded snapshot across personal conversations. Never return
// a task reference that could be used to change the selected reminder.
function candidates(
  userId: string,
  now: Date,
  day?: { start: Date; end: Date },
) {
  // A series can have an earlier wake today. Exclude one-offs before
  // tomorrow without letting them consume the bounded schedule scan.
  // Include an in-flight series only to flag an incomplete projection.
  const range = day
    ? Prisma.sql`
    AND (state = 'waiting_for_event' OR
      (state IN ('running','verifying') AND scope->>'stop' = 'expiry or check limit'))
    AND "wakeAt" < ${day.end}::timestamptz AND "expiresAt" > ${day.start}::timestamptz
    AND ("wakeAt" >= ${day.start}::timestamptz OR scope->>'stop' = 'expiry or check limit')`
    : Prisma.sql`AND state = 'waiting_for_event' AND "wakeAt" > ${now}::timestamptz`;
  return db.$queryRaw<Candidate[]>`
    SELECT goal, "wakeAt", "timeZone", "expiresAt", state = 'waiting_for_event' AS settled,
      budget - attempts AS remaining, scope->>'at' AS anchor,
      scope->>'cadence' AS cadence, scope->'everyHours' AS hours, scope->>'stop' AS stop
    FROM assistant_tasks
    WHERE user_id = ${userId} AND workspace IS NULL AND kind = 'reminder'
      AND NOT starts_with(id, ${summaryReminderPrefix})
      AND NOT paused AND attempts < budget
      AND "wakeAt" < "expiresAt" ${range}
      AND scope->>'source' = 'clock' AND scope->>'kind' = 'reminder'
    ORDER BY "wakeAt", id LIMIT ${scanLimit + 1}`.catch(() => null);
}

export async function upcomingReminder(
  { userId, timeZone }: Pick<Identity, "userId" | "timeZone">,
  hi: boolean,
) {
  const unavailable = hi
    ? "Agla reminder verify nahi ho paya. Automations mein check karo."
    : "I couldn’t verify your next reminder. Check Automations.";
  const now = new Date();
  const rows = await candidates(userId, now);
  if (!rows) return unavailable;
  if (!rows.length)
    return hi
      ? "Koi upcoming personal reminder nahi mila."
      : "No upcoming personal reminders.";

  const labels: string[] = [];
  let first: Date | undefined;
  for (const row of rows.slice(0, scanLimit)) {
    if (first && +row.wakeAt !== +first) break;
    if (!verifiedSchedule(row, +now)) continue;
    first ??= row.wakeAt;
    labels.push(activityLabel(row.goal));
    if (labels.length > displayLimit) break;
  }
  if (!first || +first <= Date.now()) return unavailable;
  const stamp = first.toLocaleString("en-US", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
  const header = reminderStatusPrefix + stamp + " (" + timeZone + ")";
  const more =
    labels.length > displayLimit ||
    rows[scanLimit]?.wakeAt.getTime() === +first;
  if (labels.length === 1 && !more)
    return (
      header +
      "\n\n" +
      (hi
        ? "Agla reminder " + labels[0] + " hai."
        : "Your next reminder is " + labels[0] + ".")
    );

  const lines = labels.slice(0, displayLimit).map((label) => "- " + label);
  if (more)
    lines.push(
      hi
        ? "\nPoora schedule Automations mein dekho."
        : "\nSee Automations for the full schedule.",
    );
  return header + "\n\n" + lines.join("\n");
}

export async function tomorrowReminders(
  { userId, timeZone }: Pick<Identity, "userId" | "timeZone">,
  hi: boolean,
) {
  const now = new Date();
  const start = endOfLocalDay(now, timeZone);
  const end = endOfLocalDay(start, timeZone);
  const rows = await candidates(userId, now, { start, end });
  const unavailable = hi
    ? "Kal ke saare reminders verify nahi ho paye. Automations mein dekho."
    : "I couldn’t verify all of tomorrow’s reminders. Check Automations.";
  if (!rows || Date.now() >= +start) return unavailable;

  let partial = rows.length > scanLimit;
  const slots: { at: Date; goal: string }[] = [];
  for (const row of rows.slice(0, scanLimit)) {
    const schedule = verifiedSchedule(row, +now);
    if (!schedule) {
      partial = true;
      continue;
    }
    // Count today's remaining runs against the budget too. A single series
    // needs at most one more visible slot than the page can show.
    let at = row.wakeAt;
    let visible = 0;
    for (
      let left = row.remaining;
      left > 0 && at < end && at < row.expiresAt;
      left--
    ) {
      if (at >= start) {
        slots.push({ at, goal: row.goal });
        if (++visible > agendaLimit) break;
      }
      if (!schedule.next || left === 1) break;
      at = schedule.next(at);
    }
  }
  slots.sort((a, b) => +a.at - +b.at);
  const date = start.toLocaleDateString("en-US", {
    timeZone,
    dateStyle: "medium",
  });
  const header =
    reminderStatusPrefix +
    (hi ? "Kal" : "Tomorrow") +
    " · " +
    date +
    " (" +
    timeZone +
    ")";
  if (!slots.length) {
    if (partial) return unavailable;
    return (
      header +
      "\n\n" +
      (hi
        ? "Kal ke liye koi personal reminder nahi hai."
        : "No personal reminders scheduled for tomorrow.")
    );
  }
  const clock = calendarClock(timeZone, +start, +end - 1);
  const lines = slots
    .slice(0, agendaLimit)
    .map(
      (slot) => "- " + clock.format(slot.at) + " · " + activityLabel(slot.goal),
    );
  if (partial) lines.push("\n" + unavailable);
  else if (slots.length > agendaLimit)
    lines.push(
      hi
        ? "\nBaaki reminders Automations mein dekho."
        : "\nSee Automations for the remaining reminders.",
    );
  return header + "\n\n" + lines.join("\n");
}
