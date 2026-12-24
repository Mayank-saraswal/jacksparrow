import { z } from "zod";
import { calendarClock } from "./calendar-brief";

const minute = 60_000;
// Date.parse loses sub-millisecond precision. Never round a busy end down.
const instant = z.iso
  .datetime({ offset: true })
  .refine((s) => !/\.\d{3}\d*[1-9]/.test(s))
  .transform((s) => Date.parse(s))
  .pipe(z.number().finite());
const interval = z
  .object({ start: instant, end: instant })
  .refine(({ start, end }) => end > start);
const availability = z.object({
  kind: z.literal("calendar#freeBusy"),
  error: z.never().optional(),
  timeMin: instant,
  timeMax: instant,
  groups: z.strictObject({}).optional(),
  calendars: z.strictObject({
    primary: z.object({
      errors: z.array(z.unknown()).max(0).optional(),
      busy: z.array(interval).max(1000),
    }),
  }),
});

type CalendarWindow = { timeMin: string; timeMax: string; timeZone: string };

export function formatOpening(
  raw: unknown,
  window: CalendarWindow,
  minutes: number,
  hinglish: boolean,
  now: number,
) {
  const { calendars, timeMin, timeMax } = availability.parse(raw);
  if (
    timeMin !== Date.parse(window.timeMin) ||
    timeMax !== Date.parse(window.timeMax) ||
    now < timeMin ||
    now >= timeMax
  )
    throw Error("Calendar window changed");

  // Use elapsed minutes and [start, end) intervals, even across clock changes.
  // Moving only forward handles nested, overlapping and duplicated blocks.
  const ceilMinute = (ms: number) => Math.ceil(ms / minute) * minute;
  const length = minutes * minute;
  let start = ceilMinute(now);
  for (const busy of calendars.primary.busy.sort((a, b) => a.start - b.start)) {
    if (start + length <= busy.start) break;
    start = Math.max(start, ceilMinute(busy.end));
  }
  const { timeZone } = window;
  const heading =
    "Primary Google Calendar · " +
    (hinglish ? "Aaj" : "Today") +
    " · " +
    timeZone;
  const end = start + length;
  if (end > timeMax)
    return (
      heading +
      "\n\n" +
      (hinglish
        ? minutes + " min ka free slot aaj nahi bacha."
        : "No " + minutes + "-minute opening left today.")
    );

  // Include the previous offset if the request falls inside a repeated hour.
  const clock = calendarClock(timeZone, timeMin - 24 * 60 * minute, timeMax);
  const range =
    clock.format(start) +
    "–" +
    clock.format(end) +
    (end === timeMax ? (hinglish ? " (kal)" : " (tomorrow)") : "");
  return (
    heading +
    "\n\n" +
    (hinglish
      ? "Pehla " +
        minutes +
        " min ka free slot · " +
        range +
        "\n\nKuch book nahi kiya."
      : "First " +
        minutes +
        "-minute opening · " +
        range +
        "\n\nNothing booked.")
  );
}
