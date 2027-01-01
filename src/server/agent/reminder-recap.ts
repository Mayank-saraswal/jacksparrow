import "server-only";
import { activityLabel } from "@/lib/activity-label";
import { db } from "@/server/db";
import { recapWindow, type RecapRequest } from "@/lib/reminder-recap";
import type { Identity } from "./goals";

export const recapPrefix = "Reminder recap · ";
const limit = 6;
const marker = "Reminder · ";
const periodNames = {
  today: ["Today", "Aaj"],
  yesterday: ["Yesterday", "Kal"],
  recent: ["Last 24 hours", "Pichhle 24 ghante"],
};

export async function reminderRecap(
  { userId, timeZone }: Identity,
  { period, hinglish }: RecapRequest,
  access: { personal: boolean; channel: string },
) {
  if (!access.personal || access.channel !== "web")
    return hinglish
      ? "Reminders dekhne ke liye Hedwigs mein personal chat kholo."
      : "Open a personal chat in Hedwigs to check your reminders.";

  const events = await db.assistantEvent
    .findMany({
      where: {
        seen: false,
        createdAt: recapWindow(period, new Date(), timeZone),
        key: { startsWith: "wake:" },
        message: { startsWith: marker },
        task: {
          userId,
          workspace: null,
          kind: "reminder",
          paused: false,
          state: { not: "canceled" },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      select: { message: true, createdAt: true },
    })
    .catch(() => null);
  if (!events)
    return hinglish
      ? "Abhi unread reminders verify nahi ho paye. Activity check karo."
      : "I couldn’t verify unread reminders. Check Activity in Hedwigs.";

  const title =
    recapPrefix + periodNames[period][hinglish ? 1 : 0] + " (" + timeZone + ")";
  if (!events.length)
    return (
      title +
      "\n\n" +
      (hinglish
        ? "Activity mein koi unread reminder nahi hai."
        : "No unread reminders in Activity.")
    );
  const scope = hinglish
    ? "Activity mein unread reminders"
    : "Still unread in Activity";
  const stamp = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
  const lines = events
    .slice(0, limit)
    .map(
      (e) =>
        "- " +
        stamp.format(e.createdAt) +
        " · " +
        activityLabel(e.message.slice(marker.length)),
    );
  if (events.length > limit)
    lines.push(
      hinglish
        ? "Aur unread reminders Activity mein hain."
        : "More unread reminders in Activity.",
    );
  return [title, scope, lines.join("\n")].join("\n\n");
}
