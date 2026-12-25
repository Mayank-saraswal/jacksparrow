import { z } from "zod";
import { calendarClock, endOfLocalDay } from "./calendar-brief";
import { localParts } from "./goal";
import { dayNames } from "./workdays";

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

export type CalendarWindow = {
  timeMin: string;
  timeMax: string;
  timeZone: string;
};

const ceilMinute = (ms: number) => Math.ceil(ms / minute) * minute;

export function clockMinutes(text: string) {
  const parts = /^(\d{1,2})(?::([0-5]\d))? ?(am|pm)?$/.exec(text);
  if (!parts) return;
  const hour = Number(parts[1]),
    minutes = Number(parts[2] ?? 0);
  if (parts[3]) {
    if (hour < 1 || hour > 12) return;
    return ((hour % 12) + (parts[3] === "pm" ? 12 : 0)) * 60 + minutes;
  }
  if (hour <= 23 && /^\d\d:\d\d$/.test(text)) return hour * 60 + minutes;
}

// Reconstruct each wall time with the offsets on both sides of the date.
// Round-tripping rules out missing times. Two matches mean the hour repeats.
function localClock(date: number, timeZone: string) {
  const wall = (ms: number) => {
    const p = localParts(new Date(ms), timeZone);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  };
  const anchor = date + 12 * 60 * minute;
  const offsets = new Set(
    [-1, 0, 1].map((day) => {
      const ms = anchor + day * 1440 * minute;
      return wall(ms) - ms;
    }),
  );
  return (minutes: number) => {
    const local = date + minutes * minute;
    const matches = [...offsets]
      .map((offset) => local - offset)
      .filter((ms) => wall(ms) === local);
    return matches.length === 1 ? matches[0] : undefined;
  };
}

// The cursor stores a validated ISO civil date, which may be several days
// after the chat. Only resolve a clock that occurs exactly once on that date.
export function calendarCutoff(date: string, timeZone: string, text: string) {
  const minutes = clockMinutes(text);
  if (minutes === undefined) return "invalid";
  return (
    localClock(Date.parse(date + "T00:00:00Z"), timeZone)(minutes) ??
    "clock-change"
  );
}

// Google also allows wall-clock datetimes with a separate time zone.
// Only accept a single, unambiguous instant for either endpoint.
export function eventInstant(value: string, timeZone?: string) {
  const absolute = instant.safeParse(value);
  if (absolute.success) return absolute.data;
  if (!timeZone) throw Error("Missing time zone");
  const wall = instant.parse(value + "Z");
  const date = new Date(wall).setUTCHours(0, 0, 0, 0);
  const elapsed = wall - date;
  const at = localClock(date, timeZone)(Math.floor(elapsed / minute));
  if (at === undefined) throw Error("Ambiguous event time");
  return at + (elapsed % minute);
}

export function checkedBusyTimes(raw: unknown, window: CalendarWindow) {
  const { calendars, timeMin, timeMax } = availability.parse(raw);
  if (
    timeMin !== Date.parse(window.timeMin) ||
    timeMax !== Date.parse(window.timeMax)
  )
    throw Error("Calendar window changed");
  return calendars.primary.busy;
}

type Shift = { from: string; to: string };
type DayHours = Shift & { workdays?: readonly number[]; second?: Shift };
type OpeningRequest = {
  minutes: number;
  hinglish: boolean;
  pair?: boolean;
  tomorrow?: boolean;
  workdayOffset?: number;
  dayOff?: string;
  hours?: DayHours | { groups: DayHours[] };
  within?: Shift;
};

// This key represents a civil date, never the instant of local midnight.
function dateKey(at: Date, timeZone: string, days = 0) {
  const { year, month, day } = localParts(at, timeZone);
  return Date.UTC(year, month - 1, day + days);
}

export function calendarDate(at: Date, timeZone: string, days = 0) {
  return new Date(dateKey(at, timeZone, days)).toISOString().slice(0, 10);
}

export const workdayHorizon = 42;

// Walk civil dates starting tomorrow. Resolve shift clocks only on the
// selected day, so weekends and vacations cost no provider reads.
export function nextWorkingDayOffset(
  now: Date,
  timeZone: string,
  groups: readonly DayHours[],
  daysOff: readonly string[],
) {
  const cursor = new Date(dateKey(now, timeZone));
  for (let offset = 1; offset <= workdayHorizon; offset++) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const day = cursor.getUTCDay();
    if (
      groups.some((g) => !g.workdays || g.workdays.includes(day)) &&
      !daysOff.includes(cursor.toISOString().slice(0, 10))
    )
      return offset;
  }
}

// Resolve every endpoint against the same civil date and zone, including
// both sides of a clock change. Share validation between initial and follow-up searches.
export function calendarRangeResolver(
  date: number,
  timeZone: string,
  hinglish: boolean,
) {
  const resolve = localClock(date, timeZone);
  return function bounds(shift: Shift) {
    const from = clockMinutes(shift.from),
      to = clockMinutes(shift.to);
    if (from === undefined || to === undefined)
      return hinglish
        ? "Dono time AM/PM ke saath ya 14:00 se 17:00 jaise likho."
        : "Please specify AM or PM for both times, or use 24-hour times like 14:00 and 17:00.";
    if (to <= from)
      return hinglish
        ? "Ek hi din mein end time start ke baad hona chahiye."
        : "Please choose an end after the start on the same day.";
    const lower = resolve(from),
      upper = resolve(to);
    if (lower === undefined || upper === undefined)
      return hinglish
        ? "Clock change ki wajah se time skip ya repeat hota hai. Doosra time batao."
        : "One of those times is skipped or repeated by a clock change. Please choose another time.";
    return { lower, upper };
  };
}

export function openingWindows(
  now: Date,
  timeZone: string,
  {
    minutes,
    hinglish,
    pair,
    tomorrow,
    workdayOffset,
    hours: requested,
    within,
    dayOff,
  }: OpeningRequest,
): CalendarWindow[] | string | { askRange: string } {
  if (minutes < 5 || minutes > 240)
    return hinglish
      ? "Kitne minute chahiye? 5 se 240 minute tak batao."
      : "How much time do you need? Choose 5 to 240 minutes.";
  const day = tomorrow ? endOfLocalDay(now, timeZone) : now;
  const date = dateKey(day, timeZone, workdayOffset);
  // A change of date line can skip a whole date. Never read the following day.
  if (tomorrow && date !== dateKey(now, timeZone, 1))
    return hinglish
      ? "Time zone badalne se kal ki date skip ho rahi hai. Doosri date chuno."
      : "That date is skipped in this time zone. Please choose another day.";
  if (dayOff)
    return hinglish
      ? dayOff +
          " ko chhutti hai. Calendar check nahi kiya. Sirf is baar check karne ke liye time range batao."
      : dayOff +
          " is a saved day off. I didn’t check your calendar. Ask with a time range to check just this once.";
  // dateKey already represents the requested local date, even when the
  // corresponding UTC instant falls on a different day of the week.
  const weekday = new Date(date).getUTCDay();
  const hours =
    requested &&
    ("groups" in requested ? requested.groups : [requested]).find(
      (g) => !g.workdays || g.workdays.includes(weekday),
    );
  if (requested && !hours) {
    const name = dayNames[weekday]!;
    return hinglish
      ? `${name} ko working hours nahi hain. Calendar check nahi kiya. Sirf is baar ke liye time range ke saath dobara poochho.`
      : `${name} is outside your working hours. I didn’t check your calendar. Ask again with a time range to check just this once.`;
  }
  const start = Math.floor(+day / 1000) * 1000;
  const window = (lower: number, upper: number): CalendarWindow => ({
    timeMin: new Date(Math.max(start, lower)).toISOString(),
    timeMax: new Date(upper).toISOString(),
    timeZone,
  });
  if (!hours) {
    if (within || workdayOffset)
      return hinglish
        ? "Pehle working hours save karo."
        : "Please save your working hours first.";
    // A single request can summarize a clear day. For two concrete choices
    // ask for bounds rather than picking two times at midnight.
    if (pair && tomorrow)
      return {
        askRange: hinglish
          ? "Kal ke dono slots kis time ke beech chahiye? Isi chat mein 15 minute ke andar batao, jaise 9 AM se 5 PM."
          : "What time range should I check for both slots tomorrow? Reply here within 15 minutes, for example 9 AM to 5 PM.",
      };
    return [window(start, +endOfLocalDay(day, timeZone))];
  }

  // Validate every endpoint before accessing the provider. Exclude breaks
  // from the read itself, even if neither shift can fit the whole meeting.
  const bounds = calendarRangeResolver(date, timeZone, hinglish);

  // Resolve both the requested range and every saved shift before clipping.
  // A skipped or repeated endpoint must not disappear behind an intersection.
  const range = within && bounds(within);
  if (typeof range === "string") return range;
  const windows: CalendarWindow[] = [];
  let lastEnd = Number.NEGATIVE_INFINITY;
  for (const shift of hours.second ? [hours, hours.second] : [hours]) {
    const interval = bounds(shift);
    if (typeof interval === "string") return interval;
    const { lower, upper } = interval;
    if (lower <= lastEnd || upper <= lower)
      return hinglish
        ? "Dono shifts ke beech gap rakho."
        : "Choose two shifts with a gap between them.";
    lastEnd = upper;
    const from = range ? Math.max(lower, range.lower) : lower;
    const to = range ? Math.min(upper, range.upper) : upper;
    if (Math.max(from, ceilMinute(+now)) + minutes * minute <= to)
      windows.push(window(from, to));
  }
  if (windows.length) return windows;
  if (range) {
    const dayLabel = new Date(date).toISOString().slice(0, 10);
    return hinglish
      ? `${dayLabel} ko is range mein working hours ke andar lagataar ${minutes} min nahi hain. Calendar check nahi kiya.`
      : `On ${dayLabel}, that range has no continuous ${minutes}-minute stretch within your working hours. I didn’t check your calendar.`;
  }
  if (lastEnd <= +now)
    return hinglish
      ? "Ye time nikal gaya hai. Aaj ka koi aur time batao."
      : "That window has passed. Please choose a later time today.";
  return hinglish
    ? "Is beech itna waqt nahi bacha. Thoda lamba time range batao."
    : "The remaining window is too short. Please choose a longer one.";
}

export function findOpenings(
  raw: unknown,
  window: CalendarWindow,
  { minutes, pair }: Pick<OpeningRequest, "minutes" | "pair">,
  now: number,
  previousStart?: number,
) {
  const intervals = checkedBusyTimes(raw, window);
  const timeMin = Date.parse(window.timeMin),
    timeMax = Date.parse(window.timeMax);
  if (now >= timeMax) throw Error("Calendar window changed");

  // Keep at most one verified start from an earlier shift. Each choice
  // consumes its full elapsed duration, including across clock changes.
  const length = minutes * minute;
  const starts: number[] = [];
  if (previousStart !== undefined) {
    if (!pair || previousStart + length > timeMin)
      throw Error("Invalid earlier shift");
    starts.push(previousStart);
  }
  const limit = pair ? 2 : 1;
  let cursor = ceilMinute(Math.max(now, timeMin));
  let freeUntil = timeMax;
  intervals.sort((a, b) => a.start - b.start);
  // The final gap ends at the query boundary. Never rewind the cursor for
  // duplicates or nested busy periods.
  for (let i = 0; i <= intervals.length; i++) {
    const busy = intervals[i];
    freeUntil = Math.min(timeMax, busy?.start ?? timeMax);
    while (starts.length < limit && cursor + length <= freeUntil) {
      starts.push(cursor);
      cursor += length;
    }
    if (!busy || starts.length === limit) break;
    cursor = Math.max(cursor, ceilMinute(busy.end));
  }
  return { starts, freeUntil };
}

export function formatOpening(
  raw: unknown,
  window: CalendarWindow,
  request: OpeningRequest,
  now: number,
  previousStart?: number,
) {
  const { minutes, hinglish, tomorrow, workdayOffset, hours, within, pair } =
    request;
  const timeMin = Date.parse(window.timeMin),
    timeMax = Date.parse(window.timeMax);
  if (!tomorrow && !hours && now < timeMin)
    throw Error("Calendar window changed");
  const { starts, freeUntil } = findOpenings(
    raw,
    window,
    request,
    now,
    previousStart,
  );
  const length = minutes * minute;
  const { timeZone } = window;
  const displayDate = (at: number) =>
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: workdayOffset ? "long" : undefined,
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(at);
  let label = hinglish ? "Aaj" : "Today";
  if (workdayOffset)
    label =
      (hinglish ? "Agla working day" : "Next working day") +
      " · " +
      displayDate(timeMin);
  else if (tomorrow)
    label = (hinglish ? "Kal" : "Tomorrow") + " · " + displayDate(timeMin);
  const heading = `Primary Google Calendar · ${label} · ${timeZone}\n\n`;
  const start = starts[0];
  if (start === undefined) {
    const when = within
      ? "in the requested part of your working hours"
      : hours && ("groups" in hours || hours.second)
        ? "during your working hours"
        : hours
          ? "in that window"
          : tomorrow
            ? "tomorrow"
            : "left today";
    const kab = within
      ? "is range mein working hours ke andar nahi mila"
      : hours
        ? "is beech nahi mila"
        : tomorrow
          ? "kal nahi mila"
          : "aaj nahi bacha";
    return {
      found: false,
      text:
        heading +
        (hinglish
          ? `${minutes} min ka free slot ${kab}.`
          : `No ${minutes}-minute opening ${when}.`),
    };
  }

  // Include the previous offset if the request falls inside a repeated hour.
  const clock = calendarClock(timeZone, timeMin - 24 * 60 * minute, timeMax);
  const note = hinglish ? "\n\nKuch book nahi kiya." : "\n\nNothing booked.";
  // With no requested hours, show the full opening at the start of tomorrow
  // instead of suggesting midnight. Only include complete free minutes.
  if (!pair && tomorrow && !hours && start === timeMin) {
    const until =
      freeUntil < timeMax
        ? clock.format(Math.floor(freeUntil / minute) * minute)
        : undefined;
    const summary = hinglish
      ? `${until ? until + " tak" : "Poora din"} calendar free hai. ${minutes} min ka slot chun sakte ho.`
      : `Your calendar is clear ${until ? "until " + until : "all day"}. Choose any ${minutes}-minute slot in that time.`;
    return { found: true, text: heading + summary + note };
  }
  const rangeFor = (at: number) => {
    const end = at + length;
    const range = clock.format(at) + "–" + clock.format(end);
    if (hours || end !== timeMax) return range;
    const next = tomorrow ? displayDate(end) : hinglish ? "kal" : "tomorrow";
    return `${range} (${next})`;
  };
  if (pair) {
    const title =
      starts.length === 2
        ? hinglish
          ? `${minutes} min ke do free slots`
          : `Two ${minutes}-minute openings`
        : hinglish
          ? `Sirf ek ${minutes} min ka free slot mila`
          : `Only one ${minutes}-minute opening fits`;
    const lines = starts.map((at) => "• " + rangeFor(at)).join("\n");
    return {
      found: true,
      starts,
      text: heading + title + "\n\n" + lines + note,
    };
  }
  const range = rangeFor(start);
  const suggestion = hinglish
    ? `Pehla ${minutes} min ka free slot · ${range}`
    : `First ${minutes}-minute opening · ${range}`;
  return { found: true, starts, text: heading + suggestion + note };
}
