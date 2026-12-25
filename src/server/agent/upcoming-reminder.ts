import "server-only";
import { activityLabel } from "@/lib/activity-label";
import { goalInput, zone } from "@/lib/goal";
import { reminderStatusPrefix } from "@/lib/reminder-status";
import { db } from "@/server/db";
import type { Identity } from "./goals";
import { summaryReminderPrefix } from "./quiet-hours";
import { matchesCalendarWake } from "./reminder-status";

const scanLimit = 32;
const displayLimit = 3;

type Candidate = {
  goal: string;
  wakeAt: Date;
  timeZone: string;
  anchor: string | null;
  cadence: string | null;
  hours: number | null;
  stop: string;
};

function scheduled(row: Candidate, now: number): boolean {
  const anchor = goalInput.shape.at.safeParse(row.anchor);
  if (!anchor.success || !anchor.data || !zone.safeParse(row.timeZone).success)
    return false;
  const elapsed = row.wakeAt.getTime() - Date.parse(anchor.data);
  if (elapsed < 0) return false;
  if (row.stop === "first delivery")
    return row.cadence === null && row.hours === null && elapsed === 0;
  if (row.stop !== "expiry or check limit") return false;
  if (row.hours !== null) {
    const interval = goalInput.shape.everyHours.safeParse(row.hours);
    return (
      row.cadence === null &&
      interval.success &&
      interval.data !== undefined &&
      elapsed % (interval.data * 3600000) === 0
    );
  }
  const cadence = goalInput.shape.cadence.safeParse(row.cadence);
  return (
    cadence.success &&
    cadence.data !== undefined &&
    matchesCalendarWake(
      cadence.data,
      anchor.data,
      row.timeZone,
      row.wakeAt,
      now,
    )
  );
}

// A single bounded snapshot across personal conversations. Never return
// a task reference that could be used to change the selected reminder.
export async function upcomingReminder(
  { userId, timeZone }: Pick<Identity, "userId" | "timeZone">,
  hi: boolean,
) {
  const unavailable = hi
    ? "Agla reminder verify nahi ho paya. Automations mein check karo."
    : "I couldn’t verify your next reminder. Check Automations.";
  const now = new Date();
  const rows = await db.$queryRaw<Candidate[]>`
    SELECT goal, "wakeAt", "timeZone", scope->>'at' AS anchor,
      scope->>'cadence' AS cadence, scope->'everyHours' AS hours, scope->>'stop' AS stop
    FROM assistant_tasks
    WHERE user_id = ${userId} AND workspace IS NULL AND kind = 'reminder'
      AND NOT starts_with(id, ${summaryReminderPrefix})
      AND state = 'waiting_for_event' AND NOT paused AND attempts < budget
      AND "wakeAt" > ${now}::timestamptz AND "wakeAt" < "expiresAt"
      AND scope->>'source' = 'clock' AND scope->>'kind' = 'reminder'
    ORDER BY "wakeAt", id LIMIT ${scanLimit + 1}`.catch(() => null);
  if (!rows) return unavailable;
  if (!rows.length)
    return hi
      ? "Koi upcoming personal reminder nahi mila."
      : "No upcoming personal reminders.";

  const labels: string[] = [];
  let first: Date | undefined;
  for (const row of rows.slice(0, scanLimit)) {
    if (first && +row.wakeAt !== +first) break;
    if (!scheduled(row, +now)) continue;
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
