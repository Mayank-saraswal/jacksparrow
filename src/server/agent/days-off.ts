import "server-only";
import { z } from "zod";
import { calendarDate } from "@/lib/calendar-slot";
import { wallTime } from "@/lib/goal";
import { db } from "@/server/db";

export const daysOffScope = "calendar-days-off";
const limit = 32;
const date = z.iso.date();
export const daysOffLabel = (days: string[]) => "Days off " + days.join(", ");

// Keep the actual dates in the editable preference, never in ordinary recall.
export function parseDaysOff(text: string) {
  if (text.length > 500) return;
  const dates = text
    .trim()
    .replace(/^days off /i, "")
    .split(/,\s*/);
  if (dates.length > limit || dates.some((d) => !date.safeParse(d).success))
    return;
  return [...new Set(dates)].sort();
}

export function verifiedDaysOff(row?: { text: string; kind: string }) {
  if (!row) return [];
  const days = parseDaysOff(row.text);
  if (!days || row.kind !== "preference" || row.text !== daysOffLabel(days))
    return;
  return days;
}

const months =
  "january february march april may june july august september october november december".split(
    " ",
  );

type Part = { year?: number; month?: number; day: number; named?: boolean };

function datePart(text: string, now: Date, timeZone: string): Part | undefined {
  if (text === "today" || text === "aaj") text = calendarDate(now, timeZone);
  if (text === "tomorrow" || text === "kal")
    text = calendarDate(now, timeZone, 1);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (iso)
    return { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]) };
  if (/^\d{1,2}$/.test(text)) return { day: Number(text) };
  const named =
    /^(?:(\d{1,2}) ([a-z]+)|([a-z]+) (\d{1,2}))(?:,? (\d{4}))?$/.exec(text);
  if (!named) return;
  const name = named[2] ?? named[3];
  const month =
    months.findIndex((m) => m === name || m.slice(0, 3) === name) + 1;
  if (!month) return;
  return {
    year: named[5] ? Number(named[5]) : undefined,
    month,
    day: Number(named[1] ?? named[4]),
    named: true,
  };
}

// Inclusive civil dates, independent of the length of each local day.
// Let "8 se 10 July" share a month. Only Dec–Jan can imply a year change.
export function vacationDates(
  start: string,
  end: string,
  now: Date,
  timeZone: string,
) {
  const a = datePart(start, now, timeZone);
  const b = datePart(end, now, timeZone);
  if (!a || !b || (!a.month && !b.named) || (!b.month && !a.named)) return;
  const wrap = a.month === 12 && b.month === 1 ? 1 : 0;
  const year =
    a.year ??
    (b.year !== undefined
      ? b.year - wrap
      : Number(calendarDate(now, timeZone).slice(0, 4)));
  const iso = (y: number, m: number, d: number) =>
    [y, String(m).padStart(2, "0"), String(d).padStart(2, "0")].join("-");
  const first = iso(year, a.month ?? b.month!, a.day);
  const last = iso(b.year ?? year + wrap, b.month ?? a.month!, b.day);
  if (
    !date.safeParse(first).success ||
    !date.safeParse(last).success ||
    first > last
  )
    return;
  const cursor = new Date(first + "T12:00:00Z");
  const dates: string[] = [];
  for (let i = 0; i < limit; i++) {
    const day = cursor.toISOString().slice(0, 10);
    // A date-line change can skip a whole date in the requesting zone.
    if (calendarDate(wallTime(cursor, timeZone), timeZone) !== day) return;
    dates.push(day);
    if (day === last) return dates;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return "too-long" as const;
}

export function dayOffRequest(query: string) {
  if (
    /^(?:show my days off|what are my days off|meri chhuttiyan batao)$/.test(
      query,
    )
  )
    return { hinglish: query.startsWith("meri"), op: "list" } as const;
  const range =
    /^i(?:['’]m| am) (?:off|on vacation|on leave) (?:from )?(.{1,24}?) (?:through|to) (.{1,24})$/.exec(
      query,
    ) ??
    /^mark (?:from )?(.{1,24}?) (?:through|to) (.{1,24}) as days off$/.exec(
      query,
    );
  const clear =
    /^(?:remove|clear) my days off from (.{1,24}?) (?:through|to) (.{1,24})$/.exec(
      query,
    );
  const leave =
    /^(.{1,24}?) se (.{1,24}?) tak meri chh?utti(?: hai|yan hain)$/.exec(query);
  const restore =
    /^(.{1,24}?) se (.{1,24}?) tak chh?utti(?:yan)? hata do$/.exec(query);
  const span = range ?? clear ?? leave ?? restore;
  if (span)
    return {
      hinglish: !!(leave ?? restore),
      op: clear || restore ? "remove" : "add",
      when: span[1]!,
      through: span[2]!,
    } as const;
  const add =
    /^mark (.{1,24}) as (?:a |my )?day off$/.exec(query) ??
    /^i(?:['’]m| am) off (?:on )?(today|tomorrow|[\d-]+)$/.exec(query);
  const remove =
    /^(?:remove|clear) my day off (?:on |for )?(\S+|[a-z]+ \d{1,2}(?:,? \d{4})?|\d{1,2} [a-z]+(?: \d{4})?)$/.exec(
      query,
    );
  const hi = /^(\S+)(?: ko)? meri chh?utti hai$/.exec(query);
  const undo = /^(\S+) ki chh?utti hata do$/.exec(query);
  const match = add ?? remove ?? hi ?? undo;
  if (match)
    return {
      hinglish: !!(hi ?? undo),
      op: remove || undo ? "remove" : "add",
      when: match[1]!,
    } as const;
}

export async function manageDaysOff(
  userId: string,
  incomingId: string,
  timeZone: string,
  request: NonNullable<ReturnType<typeof dayOffRequest>>,
) {
  const { hinglish: hi, op } = request;
  const now = new Date();
  const today = calendarDate(now, timeZone);
  const where = { userId, scope: daysOffScope };
  const invalid = hi
    ? "Chhutti verify nahi hui. Settings mein check karo."
    : "I couldn’t verify your days off. Check Settings.";
  if (op === "list") {
    const rows = await db.assistantMemory.findMany({ where, take: 2 });
    const days = verifiedDaysOff(rows[0])?.filter((d) => d >= today);
    if (rows.length > 1 || !days) return invalid;
    return days.length
      ? (hi ? "Chhuttiyan · " : "Days off · ") + days.join(", ")
      : hi
        ? "Koi aane wali chhutti save nahi hai."
        : "No upcoming days off.";
  }
  const dates = vacationDates(
    request.when,
    request.through ?? request.when,
    now,
    timeZone,
  );
  if (!dates)
    return hi
      ? "Sahi dates YYYY-MM-DD mein batao, pehle shuru ki date."
      : "Give valid dates in YYYY-MM-DD format, earliest first.";
  if (dates === "too-long")
    return hi
      ? "Ek baar mein 32 din tak batao."
      : "Choose at most 32 days at a time.";
  const day = dates[0]!;
  const last = dates[dates.length - 1]!;
  if (op === "add" && day < today)
    return hi ? "Ye date nikal gayi hai." : "That date is in the past.";
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${userId} FOR UPDATE`;
    const [row, duplicate] = await tx.assistantMemory.findMany({
      where,
      take: 2,
    });
    const days = verifiedDaysOff(row);
    if (duplicate || !days) return invalid;
    const selected = new Set(dates);
    const overlaps = days.filter((d) => selected.has(d)).length;
    if (op === "remove" && !overlaps)
      return hi
        ? "In dates par chhutti save nahi hai."
        : "No saved days off match those dates.";
    // The same instant can straddle two date boundaries across time zones.
    // Don't age out a date that could still be today in a linked chat.
    const cutoff = calendarDate(now, timeZone, -2);
    const next = days.filter((d) => d >= cutoff && !selected.has(d));
    if (op === "add") next.push(...dates);
    if (next.length > limit)
      return hi
        ? "Pehle Settings mein chhuttiyan kam karo. Limit 32 hai."
        : "You can save 32 days off. Remove a date in Settings first.";
    const data = {
      kind: "preference",
      text: daysOffLabel(next.sort()),
      source: "web/" + incomingId,
    };
    if (row) {
      const match = { ...where, id: row.id, text: row.text };
      if (!next.length) await tx.assistantMemory.delete({ where: match });
      else if (row.text !== data.text)
        await tx.assistantMemory.update({ where: match, data });
    } else await tx.assistantMemory.create({ data: { ...where, ...data } });
    if (dates.length > 1) {
      const span = hi ? day + " se " + last + " tak" : day + " through " + last;
      if (op === "remove")
        return hi
          ? span + " · " + overlaps + " din ki chhutti hata di."
          : span +
              " · Removed " +
              overlaps +
              " saved " +
              (overlaps === 1 ? "date." : "dates.");
      return hi
        ? span +
            " ki chhutti save kar li. Google Calendar mein kuch nahi badla."
        : span +
            " saved as days off for slot searches. Nothing changed on Google Calendar.";
    }
    if (op === "remove")
      return hi
        ? day + " ki chhutti hata di."
        : "Removed the day off on " + day + ".";
    return (
      day +
      (hi
        ? " ki chhutti save kar li. Us din free slot check nahi karunga. Google Calendar mein kuch nahi badla."
        : " saved as a day off for slot searches. Nothing changed on Google Calendar.")
    );
  });
}
