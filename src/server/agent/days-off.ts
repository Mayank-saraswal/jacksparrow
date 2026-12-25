import "server-only";
import { z } from "zod";
import { endOfLocalDay } from "@/lib/calendar-brief";
import { calendarDate } from "@/lib/calendar-slot";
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

export function dayOffRequest(query: string) {
  if (
    /^(?:show my days off|what are my days off|meri chhuttiyan batao)$/.test(
      query,
    )
  )
    return { hinglish: query.startsWith("meri"), op: "list" } as const;
  const add =
    /^mark (\S+) as (?:a |my )?day off$/.exec(query) ??
    /^i(?:['’]m| am) off (?:on )?(today|tomorrow|[\d-]+)$/.exec(query);
  const remove = /^(?:remove|clear) my day off (?:on |for )?(\S+)$/.exec(query);
  const hi = /^(\S+)(?: ko)? meri chh?utti hai$/.exec(query);
  const undo = /^(\S+) ki chh?utti hata do$/.exec(query);
  const match = add ?? remove ?? hi ?? undo;
  if (match)
    return {
      hinglish: !!(hi || undo),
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
  const tomorrow = ["tomorrow", "kal"].includes(request.when);
  const day = tomorrow
    ? calendarDate(now, timeZone, 1)
    : ["today", "aaj"].includes(request.when)
      ? today
      : request.when;
  if (
    !date.safeParse(day).success ||
    (tomorrow && calendarDate(endOfLocalDay(now, timeZone), timeZone) !== day)
  )
    return hi
      ? "Sahi date YYYY-MM-DD mein batao."
      : "Give a valid date in YYYY-MM-DD format.";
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
    if (op === "remove" && !days.includes(day))
      return hi
        ? "Is din ki chhutti save nahi hai."
        : "No day off saved for that date.";
    // The same instant can straddle two date boundaries across time zones.
    // Don't age out a date that could still be today in a linked chat.
    const cutoff = calendarDate(now, timeZone, -2);
    const next = days.filter((d) => d >= cutoff && d !== day);
    if (op === "add") next.push(day);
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
