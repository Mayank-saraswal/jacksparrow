import "server-only";
import type { QuietRequest } from "@/lib/quiet-hours";
import { db } from "@/server/db";
import type { UserPreference } from "../../../generated/prisma";
import type { Identity } from "./goals";

export const quietPrefix = "Quiet hours · ";

function clock(minutes: number) {
  return (
    String(Math.floor(minutes / 60)).padStart(2, "0") +
    ":" +
    String(minutes % 60).padStart(2, "0")
  );
}

export async function quietHours(
  { userId, timeZone }: Identity,
  request: QuietRequest,
  prefs: Pick<UserPreference, "quietStart" | "quietEnd" | "quietZone"> | null,
) {
  const hi = request.hinglish;
  if (request.action === "clarify")
    return hi
      ? "Do alag time HH:MM mein batao. Jaise “Quiet hours 22:00 se 07:00 tak set karo”."
      : "Which two different times should I use? Try HH:MM, for example “Set quiet hours from 22:00 to 07:00”.";
  if (request.action === "set") {
    // Validate the same zone the delivery database will use. Do not accept
    // fixed-offset strings with different interpretations across runtimes.
    const [zone] = await db.$queryRaw<{ ok: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = ${timeZone}) AS ok`;
    if (!zone?.ok)
      return hi
        ? "Time zone verify nahi hua. Quiet hours nahi badle."
        : "I couldn’t verify your time zone. Quiet hours are unchanged.";
    const data = {
      quietStart: request.start,
      quietEnd: request.end,
      quietZone: timeZone,
    };
    prefs = await db.userPreference.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
  }
  if (request.action === "off") {
    await db.userPreference.updateMany({
      where: { userId },
      data: { quietStart: null, quietEnd: null, quietZone: null },
    });
    return (
      quietPrefix +
      (hi
        ? "Ab off hain. Queue mein bache unread alerts ab bheje ja sakte hain."
        : "Now off. Pending unread alerts may be delivered on the next check.")
    );
  }
  if (prefs?.quietStart == null || prefs.quietEnd == null || !prefs.quietZone)
    return quietPrefix + (hi ? "Abhi off hain." : "Currently off.");
  const range =
    clock(prefs.quietStart) +
    "–" +
    clock(prefs.quietEnd) +
    " (" +
    prefs.quietZone +
    "). ";
  return (
    quietPrefix +
    range +
    (hi
      ? "Roz is dauraan Telegram aur WhatsApp alerts rukenge. Activity turant update hogi. Band karne ke liye “Quiet hours band karo” likho."
      : "Linked alerts wait during these hours every day. Activity updates immediately. Say “Turn off quiet hours” to stop.")
  );
}
