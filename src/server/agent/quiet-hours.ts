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
  prefs: Pick<
    UserPreference,
    "quietStart" | "quietEnd" | "quietZone" | "quietSummary"
  > | null,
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
  if (request.action === "summary" && request.enabled) {
    const { count } = await db.userPreference.updateMany({
      where: { userId, quietStart: { not: null } },
      data: { quietSummary: hi ? "hi" : "en" },
    });
    if (!count)
      return (
        quietPrefix +
        (hi
          ? "Pehle quiet hours set karo. Jaise “Quiet hours 22:00 se 07:00 tak set karo”."
          : "Set quiet hours first. Try “Set quiet hours from 22:00 to 07:00”.")
      );
    return (
      quietPrefix +
      (hi
        ? "Summary on. Ab quiet hours mein aane wale naye alerts ka sirf unread count baad mein selected chat mein jayega. Details Activity mein rahengi. Band karne ke liye “Quiet hours summary band karo” likho."
        : "Summary on. If a chat is selected, new alerts during quiet hours will be grouped there afterwards with unread counts only. Details stay in Activity. Say “Turn off quiet hours summary” to stop.")
    );
  }
  if (request.action === "off" || request.action === "summary") {
    // Retire held summaries with the preference change. Never fall back to
    // sending individual previews of previously count-only notifications.
    await db.$transaction([
      db.userPreference.updateMany({
        where: { userId },
        data: {
          quietSummary: null,
          ...(request.action === "off" && {
            quietStart: null,
            quietEnd: null,
            quietZone: null,
          }),
        },
      }),
      db.assistantEvent.updateMany({
        where: { task: { userId }, delivery: "summary_queued" },
        data: { delivery: "skipped" },
      }),
    ]);
    if (request.action === "summary")
      return (
        quietPrefix +
        (hi
          ? "Summary off. Ruke hue summary alerts Activity mein hi rahenge. Naye alerts pehle ki tarah alag aayenge."
          : "Summary off. Pending summary items stay in Activity. New linked alerts will arrive individually.")
      );
    return (
      quietPrefix +
      (hi
        ? "Ab off hain. Ruke hue summary alerts sirf Activity mein rahenge. Baaki unread alerts ab bheje ja sakte hain."
        : "Now off. Pending summary items stay in Activity. Other unread alerts may be delivered on the next check.")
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
  const summary = prefs.quietSummary
    ? hi
      ? "Summary on. Naye alerts ka sirf unread count jayega. “Quiet hours summary band karo” se band kar sakte ho."
      : "Summary on. New alerts during quiet hours share only unread counts. Say “Turn off quiet hours summary” to stop."
    : hi
      ? "Sirf unread count ke liye “Quiet hours summary chalu karo” likho."
      : "For counts only, say “Turn on quiet hours summary”.";
  return (
    quietPrefix +
    range +
    (hi
      ? "Roz is dauraan Telegram aur WhatsApp alerts rukenge. Activity turant update hogi. Band karne ke liye “Quiet hours band karo” likho."
      : "Linked alerts wait during these hours every day. Activity updates immediately. Say “Turn off quiet hours” to stop.") +
    " " +
    summary
  );
}
