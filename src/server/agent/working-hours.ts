import "server-only";
import { clockMinutes } from "@/lib/calendar-slot";
import { dayNames, parseWorkdays, workdayLabel } from "@/lib/workdays";
import { db } from "@/server/db";
import {
  dayOffRequest,
  daysOffScope,
  manageDaysOff,
  verifiedDaysOff,
} from "./days-off";

// A dedicated scope keeps the preference out of semantic recall. A plain
// memory with identical text can never change a calendar query.
export const hoursScope = "calendar-hours";
export const calendarScopes = [hoursScope, daysOffScope];
export const hoursPrefix = "Working hours · ";

function clockLabel(minutes: number) {
  return [Math.floor(minutes / 60), minutes % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

function parseShift(range: string) {
  const match = /^(?:from )?(.+?)(?: to | se |\s*[-–]\s*)(.+?)(?: tak)?$/.exec(
    range,
  );
  if (!match) return;
  const start = clockMinutes(match[1]!);
  const end = clockMinutes(match[2]!);
  if (start === undefined || end === undefined || end - start < 5) return;
  return { from: clockLabel(start), to: clockLabel(end) };
}

type Shift = NonNullable<ReturnType<typeof parseShift>>;

// The full label participates in the post-read check, including changes
// to just the break or the working days. Single ranges keep their format.
function group(first: Shift, second?: Shift, workdays?: readonly number[]) {
  const days = workdayLabel(workdays);
  return {
    from: first.from,
    to: first.to,
    second,
    workdays,
    label:
      first.from +
      "–" +
      first.to +
      (second ? ", " + second.from + "–" + second.to : "") +
      (days ? " " + days : ""),
  };
}

function parseGroup(range: string) {
  // Both the shift list and day list can use commas, “and” or “aur”.
  // Only clocks contain digits. A single day selector can flank the entire
  // clock span, never an individual shift. Validate both pieces in full.
  const clocks =
    /(?:^|,? )((?:from )?\d.*\d(?: ?[ap]m)?(?: tak)?)(?=,? |$)/.exec(range);
  if (!clocks) return;
  const before = range.slice(0, clocks.index).replace(/ to$/, "");
  const after = range
    .slice(clocks.index + clocks[0].length)
    .replace(/^,? /, "");
  if (before && after) return;
  const workdays = parseWorkdays(before || after);
  if ((before || after) && !workdays) return;
  const parts = clocks[1]!.split(/,\s*| and | aur /);
  if (parts.length > 2) return;
  const first = parseShift(parts[0]!);
  if (!first) return;
  const second = parts.length === 2 ? parseShift(parts[1]!) : undefined;
  // Zero-padded, same-day clocks must have a real gap in the given order.
  if (parts.length === 2 && (!second || first.to >= second.from)) return;
  return group(first, second, workdays);
}

type Group = ReturnType<typeof group>;

function schedule(groups: Group[]) {
  return { groups, label: groups.map((g) => g.label).join(" / ") };
}

type Hours = ReturnType<typeof schedule>;

export function parseHours(text: string) {
  if (text.length > 500) return;
  const range = text
    .trim()
    .toLowerCase()
    .replace(/^working hours /, "")
    .replace(/ hain?$/, "");
  const single = parseGroup(range);
  if (single) return schedule([single]);
  // The slash separates stored groups. In chat only split after a clock
  // before a day selector. Keep lists of days and split shifts together.
  const parts = range.split(
    / *\/ *|(?<=\d|[ap]m| tak)(?:, *(?:(?:and|aur) )?| and | aur )(?=(?!from )[a-z])/,
  );
  if (parts.length < 2 || parts.length > 7) return;
  const groups: Group[] = [];
  const seen = new Set<number>();
  for (const part of parts) {
    const parsed = parseGroup(part);
    if (!parsed?.workdays) return;
    for (const day of parsed.workdays) {
      if (seen.has(day)) return;
      seen.add(day);
    }
    groups.push(parsed);
  }
  return schedule(groups);
}

// A time-only edit cannot safely replace a week with different schedules.
// A named correction only changes an existing working day, never a day off.
export function withSavedDays(hours: Hours, previous?: string, day?: number) {
  const first = hours.groups[0]!;
  if (first.workdays) return day === undefined ? hours : undefined;
  const saved = previous ? parseHours(previous) : undefined;
  if (day === undefined) {
    if (!saved) return hours;
    if (saved.groups.length !== 1) return;
    return schedule([group(first, first.second, saved.groups[0]!.workdays)]);
  }
  if (!saved || previous !== "Working hours " + saved.label) return;
  const target = saved.groups.find(
    (g) => !g.workdays || g.workdays.includes(day),
  );
  if (!target) return;
  const otherDays = (target.workdays ?? dayNames.map((_, i) => i)).filter(
    (d) => d !== day,
  );
  const groups = saved.groups.filter((g) => g !== target);
  if (otherDays.length) groups.push(group(target, target.second, otherDays));
  // Rejoining the usual shift should restore the previous single schedule.
  const match = groups.findIndex(
    (g) => group(g, g.second).label === first.label,
  );
  if (match < 0) groups.push(group(first, first.second, [day]));
  else {
    const days = [...groups[match]!.workdays!, day].sort((a, b) => a - b);
    groups[match] = group(first, first.second, days);
  }
  return schedule(groups);
}

function displayHours(hours: Hours, hi: boolean) {
  return (
    hours.label +
    (workdayLabel(hours.groups[0]!.workdays) ? "" : hi ? " roz" : " daily")
  );
}

export function workingHoursRequest(text: string) {
  const query = text
    .trim()
    .toLowerCase()
    .replace(/[.?!]$/, "")
    .replace(/\s+/g, " ");
  const daysOff = dayOffRequest(query);
  if (daysOff && (daysOff.op === "list" || !text.trim().endsWith("?")))
    return { action: "daysOff", hinglish: daysOff.hinglish, daysOff } as const;
  if (
    /^(?:what are my (?:saved )?working hours|show my working hours|mere working hours (?:kya hain?|batao))$/.test(
      query,
    )
  )
    return { action: "show", hinglish: query.startsWith("mere ") } as const;
  if (
    /^(?:(?:forget|clear) my working hours|mere working hours (?:bhool jao|hata do))$/.test(
      query,
    )
  )
    return { action: "clear", hinglish: query.startsWith("mere ") } as const;
  const edit =
    /^(?:set|change) my ([a-z]+) working hours to (.+)$/.exec(query) ??
    /^mere ([a-z]+) ke working hours (.+) set (?:karo|kro)$/.exec(query);
  if (edit) {
    const days = parseWorkdays(edit[1]!);
    return {
      action: "set",
      hinglish: query.startsWith("mere "),
      day: days?.[0],
      hours: days?.length === 1 ? parseHours(edit[2]!) : undefined,
    } as const;
  }
  const en =
    /^(?:remember (?:that )?my working hours(?: are)?|set my working hours(?: to)?) (.+)$/.exec(
      query,
    );
  const hi =
    /^(?:mujhe )?yaad (?:rakho|rakhna) (?:ki )?mere working hours (.+)$/.exec(
      query,
    ) ??
    /^mere working hours (.+) (?:yaad (?:rakho|rakhna)|set (?:karo|kro))$/.exec(
      query,
    );
  if (en || hi)
    return {
      action: "set",
      hinglish: !!hi,
      hours: parseHours((en ?? hi)![1]!),
    } as const;
}

export async function savedAvailability(userId: string) {
  const rows = await db.assistantMemory.findMany({
    where: { userId, scope: { in: calendarScopes } },
    select: { id: true, text: true, kind: true, scope: true },
    take: 3,
  });
  if (new Set(rows.map((r) => r.scope)).size !== rows.length)
    throw Error("Duplicate calendar preference");
  const daysOff = verifiedDaysOff(rows.find((r) => r.scope === daysOffScope));
  if (!daysOff) throw Error("Cannot verify saved days off");
  const row = rows.find((r) => r.scope === hoursScope);
  if (!row) return { daysOff, hours: null };
  const hours = parseHours(row.text);
  if (
    row.kind !== "preference" ||
    !hours ||
    row.text !== "Working hours " + hours.label
  )
    throw Error("Cannot verify working hours");
  return { daysOff, hours: { id: row.id, ...hours } };
}

export async function manageHours(
  userId: string,
  incomingId: string,
  request: NonNullable<ReturnType<typeof workingHoursRequest>>,
  timeZone: string,
) {
  const { hinglish: hi } = request;
  if (request.action === "daysOff")
    return manageDaysOff(userId, incomingId, timeZone, request.daysOff);
  const where = { userId, scope: hoursScope };
  if (request.action === "clear") {
    await db.assistantMemory.deleteMany({ where });
    return hi
      ? "Saved working hours hata diye."
      : "Removed your saved working hours.";
  }
  if (request.action === "show") {
    const hours = await savedAvailability(userId)
      .then((s) => s.hours)
      .catch(() => undefined);
    if (hours === undefined)
      return hi
        ? "Working hours verify nahi hue. Settings mein check karo."
        : "I couldn’t verify working hours. Check your saved preferences in Settings.";
    if (!hours)
      return hi ? "Working hours save nahi hain." : "No saved working hours.";
    return (
      displayHours(hours, hi) +
      (hi ? ", chat ke local time mein." : ", in the chat’s local time.")
    );
  }
  const hours = request.hours;
  if (!hours)
    return hi
      ? "Har din ek baar likho. Jaise Mon–Thu 9 AM se 5 PM aur Fri 9 AM se 1 PM. Har shift kam se kam 5 minute ki ho."
      : "Choose one or two shifts of at least 5 minutes each. List each day once, like Mon–Thu 9 AM to 5 PM and Fri 9 AM to 1 PM.";
  // Serialize concurrent first saves without replacing unrelated preferences.
  const saved = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${userId} FOR UPDATE`;
    const [existing, duplicate] = await tx.assistantMemory.findMany({
      where,
      select: { id: true, text: true, kind: true },
      take: 2,
    });
    if (
      duplicate ||
      (request.day !== undefined && existing?.kind !== "preference")
    )
      return;
    const updated = withSavedDays(hours, existing?.text, request.day);
    if (!updated) return;
    const data = {
      kind: "preference",
      text: "Working hours " + updated.label,
      source: "web/" + incomingId,
    };
    if (existing)
      await tx.assistantMemory.update({
        where: { ...where, id: existing.id, text: existing.text },
        data,
      });
    else await tx.assistantMemory.create({ data: { ...where, ...data } });
    return updated;
  });
  if (!saved)
    return hi
      ? "Kuch nahi badla. Apna poora schedule batao, jaise Mon–Thu 09:00–17:00 aur Fri 09:00–13:00."
      : "Nothing changed. What are your hours for each working day? Give the full week, like Mon–Thu 09:00–17:00 and Fri 09:00–13:00.";
  return (
    displayHours(saved, hi) +
    (hi
      ? " save ho gaya. Free slot ke liye har chat ka local time use hoga, linked chats mein bhi. Alag time bataoge toh sirf us baar badlega."
      : " saved. I’ll use each chat’s local time for calendar openings, including in linked chats. Give a time range to override once.")
  );
}
