import { localParts, wallTime } from "./goal";
import type { Goal } from "./goal";

type Cadence = NonNullable<Goal["cadence"]>;
const days = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

// Calendar recurrence is based on the requested wall clock, not worker latency.
// A missing wall time is skipped. A repeated hour is used only once that day.
function localSchedule(
  cadence: Cadence,
  hour: number,
  minute: number,
  zone: string,
  after: Date,
) {
  const local = localParts(after, zone);
  let dueToday: Date | null = null;
  for (let offset = 0; offset <= 14; offset++) {
    const wall = new Date(
      Date.UTC(local.year, local.month - 1, local.day + offset, hour, minute),
    );
    const weekday = wall.getUTCDay();
    if (
      cadence !== "daily" &&
      (cadence === "weekdays"
        ? weekday === 0 || weekday === 6
        : days[weekday] !== cadence)
    )
      continue;
    const instant = wallTime(wall, zone);
    const p = localParts(instant, zone);
    if (
      Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) !== wall.getTime()
    )
      continue;
    if (instant > after) return { next: instant, dueToday };
    // Only today's occurrence can still be useful after an outage.
    if (offset === 0) dueToday = instant;
  }
  throw Error("No valid date for this schedule.");
}

export function nextLocalRun(
  cadence: Cadence,
  hour: number,
  minute: number,
  zone: string,
  after = new Date(),
) {
  return localSchedule(cadence, hour, minute, zone, after).next;
}

export function reminderWindow(
  cadence: Cadence,
  anchor: string,
  zone: string,
  now: Date,
) {
  const start = new Date(anchor);
  const { hour, minute } = localParts(start, zone);
  const { next, dueToday } = localSchedule(cadence, hour, minute, zone, now);
  return { next, dueToday: dueToday && dueToday >= start ? dueToday : null };
}

export function nextReminder(
  cadence: Cadence,
  anchor: string,
  zone: string,
  after = new Date(),
) {
  return reminderWindow(cadence, anchor, zone, after).next;
}

const english =
  /^remind me (daily|every (?:day|weekday|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|on weekdays) at (\d{1,2})(?::(\d{2}))? *(am|pm)? to (.+)$/i;
const hindi =
  /^(?:mujhe )?(roz|roj|har din|har weekday|har (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)) (?:(subah|shaam|sham) )?(\d{1,2})(?::(\d{2}))? *(am|pm)?(?: baje)? (?:yaad dila(?:na|o| dena)|remind kar(?:na|o| dena)) (?:ki )?(.+)$/i;

export function parseRoutine(
  text: string,
):
  | { question: string }
  | { goal: string; cadence: Cadence; hour: number; minute: number }
  | undefined {
  const en = english.exec(text.trim());
  const hi = hindi.exec(text.trim());
  if (!en && !hi) return;
  const [, repeat, period, h, m, suffix, title] = hi ?? [
    en![0],
    en![1],
    undefined,
    ...en!.slice(2),
  ];
  const goal = title!.trim();
  if (!goal || goal.length > 300)
    return { question: "Please give a shorter reminder label." } as const;
  const hour = Number(h),
    minute = Number(m ?? 0);
  const implied = period ? (/^subah$/i.test(period) ? "am" : "pm") : undefined;
  const ampm = suffix?.toLowerCase() ?? implied;
  if (
    hour > 23 ||
    minute > 59 ||
    (ampm && (hour < 1 || hour > 12)) ||
    (implied && ampm !== implied) ||
    (!ampm && hour > 0 && hour <= 12 && !h!.startsWith("0"))
  )
    return {
      question:
        "Please repeat the routine with an exact time, such as 8:30 AM or 17:30.",
    } as const;
  if (
    /\b(?:until|except|excluding|ending on|for (?:\d+|one|two|three|the next) (?:days?|weeks?|months?|times?))\b/i.test(
      goal,
    )
  )
    return {
      question:
        "This schedule supports a single repeating time without exceptions. What date should the first reminder use?",
    } as const;
  const cadence: Cadence = /weekday/i.test(repeat!)
    ? "weekdays"
    : (days.find((d) => repeat!.toLowerCase().endsWith(d)) ?? "daily");
  return {
    goal,
    cadence,
    hour: ampm ? (hour % 12) + (ampm === "pm" ? 12 : 0) : hour,
    minute,
  } as const;
}

export function routineLabel(cadence: Cadence) {
  return cadence === "daily"
    ? "Daily"
    : cadence === "weekdays"
      ? "Weekdays"
      : "Every " + cadence[0]!.toUpperCase() + cadence.slice(1);
}
