import "server-only";
import { clockMinutes } from "@/lib/calendar-slot";
import { parseWorkdays, workdayLabel } from "@/lib/workdays";
import { db } from "@/server/db";

// A dedicated scope keeps the preference out of semantic recall. A plain
// memory with identical text can never change a calendar query.
export const hoursScope = "calendar-hours";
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
function normalizedHours(
  first: Shift,
  second?: Shift,
  workdays?: readonly number[],
) {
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

export function parseHours(text: string) {
  if (text.length > 160) return;
  const range = text
    .trim()
    .toLowerCase()
    .replace(/^working hours /, "")
    .replace(/ hain?$/, "");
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
  return normalizedHours(first, second, workdays);
}

type Hours = ReturnType<typeof normalizedHours>;

// A time-only edit retains the exact day selection in chat and Settings.
export function withSavedDays(hours: Hours, previous?: string) {
  if (!hours.workdays && previous)
    return normalizedHours(hours, hours.second, parseHours(previous)?.workdays);
  return hours;
}

function displayHours(hours: Hours, hi: boolean) {
  return (
    hours.label + (workdayLabel(hours.workdays) ? "" : hi ? " roz" : " daily")
  );
}

export function workingHoursRequest(text: string) {
  const query = text
    .trim()
    .toLowerCase()
    .replace(/[.?!]$/, "")
    .replace(/\s+/g, " ");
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

export async function savedHours(userId: string) {
  const rows = await db.assistantMemory.findMany({
    where: { userId, scope: hoursScope },
    select: { id: true, text: true, kind: true },
    take: 2,
  });
  const [row] = rows;
  if (!row) return null;
  const hours = parseHours(row.text);
  if (
    rows.length !== 1 ||
    row.kind !== "preference" ||
    !hours ||
    row.text !== "Working hours " + hours.label
  )
    throw Error("Cannot verify working hours");
  return { id: row.id, ...hours };
}

export async function manageHours(
  userId: string,
  incomingId: string,
  request: NonNullable<ReturnType<typeof workingHoursRequest>>,
) {
  const { hinglish: hi } = request;
  const where = { userId, scope: hoursScope };
  if (request.action === "clear") {
    await db.assistantMemory.deleteMany({ where });
    return hi
      ? "Saved working hours hata diye."
      : "Removed your saved working hours.";
  }
  if (request.action === "show") {
    const hours = await savedHours(userId).catch(() => undefined);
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
      ? "Ek ya do alag shifts batao, kam se kam 5 minute ki. Din ek baar likho, jaise Sunday se Thursday 9 AM se 12 PM aur 1 PM se 5 PM."
      : "Choose one or two same-day shifts of at least 5 minutes each. List the days once, like Sunday to Thursday 9 AM to 12 PM and 1 PM to 5 PM.";
  // Serialize concurrent first saves without replacing unrelated preferences.
  const saved = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${userId} FOR UPDATE`;
    const existing = await tx.assistantMemory.findFirst({
      where,
      select: { id: true, text: true },
    });
    const updated = withSavedDays(hours, existing?.text);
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
  return (
    displayHours(saved, hi) +
    (hi
      ? " save ho gaya. Free slot ke liye har chat ka local time use hoga, linked chats mein bhi. Alag time bataoge toh sirf us baar badlega."
      : " saved. I’ll use each chat’s local time for calendar openings, including in linked chats. Give a time range to override once.")
  );
}
