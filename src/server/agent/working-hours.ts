import "server-only";
import { clockMinutes } from "@/lib/calendar-slot";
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

export function parseHours(text: string) {
  if (text.length > 64) return;
  const match =
    /^(?:working hours )?(?:from )?(.+?)(?: to | se |\s*[-–]\s*)(.+?)(?: tak)?(?: hain?)?$/.exec(
      text.trim().toLowerCase(),
    );
  if (!match) return;
  const start = clockMinutes(match[1]!);
  const end = clockMinutes(match[2]!);
  if (start === undefined || end === undefined || end - start < 5) return;
  const from = clockLabel(start),
    to = clockLabel(end);
  return { from, to, label: from + "–" + to };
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
      hours.label +
      (hi
        ? " roz, chat ke local time mein."
        : " daily, in the chat’s local time.")
    );
  }
  if (!request.hours)
    return hi
      ? "Roz ke liye kam se kam 5 minute ka time range batao, jaise 9 AM se 5 PM."
      : "Choose one daily range of at least 5 minutes within the same day. Use AM/PM or 24-hour times, like 09:00–17:00.";
  const { label } = request.hours;
  const data = {
    kind: "preference",
    text: "Working hours " + label,
    source: "web/" + incomingId,
  };
  // Serialize concurrent first saves without replacing unrelated preferences.
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${userId} FOR UPDATE`;
    const existing = await tx.assistantMemory.findFirst({
      where,
      select: { id: true },
    });
    if (existing)
      await tx.assistantMemory.update({
        where: { ...where, id: existing.id },
        data,
      });
    else await tx.assistantMemory.create({ data: { ...where, ...data } });
  });
  return hi
    ? label +
        " save ho gaya. Calendar par free slot poochhne par roz chat ke local time mein ye hours use honge, linked chats mein bhi. Alag time bataoge toh sirf us baar badlega."
    : label +
        " saved. I’ll use these daily hours in each chat’s local time when you ask for calendar openings, including in linked chats. Specify other hours for a one-time change.";
}
