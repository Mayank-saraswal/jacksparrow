import "server-only";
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

// Show the original Activity text even if a recurring task was renamed.
// Keep the label on a single line and inert in the Markdown chat renderer.
function label(message: string) {
  const chars = Array.from(
    message
      .slice(marker.length)
      .replace(/[\u202a-\u202e\u2066-\u2069]/g, "")
      .replace(/\x60/g, "’")
      .replace(/\s+/g, " ")
      .trim(),
  );
  return (
    "`" + chars.slice(0, 140).join("") + (chars.length > 140 ? "…" : "") + "`"
  );
}

export async function reminderRecap(
  { userId, timeZone }: Identity,
  { period, hinglish }: RecapRequest,
  access: { personal: boolean; channel: string; linkId?: string },
) {
  const { personal, channel, linkId } = access;
  const linked = linkId && (channel === "telegram" || channel === "whatsapp");
  if (!personal && !linked)
    return hinglish
      ? "Reminders dekhne ke liye Hedwigs mein personal chat kholo."
      : "Open a personal chat in Hedwigs to check your reminders.";

  // Delivery is not evidence of reading. On a linked chat, show only
  // notifications previously sent to this exact, still opted-in link.
  const events = await db.assistantEvent
    .findMany({
      where: {
        seen: false,
        createdAt: recapWindow(period, new Date(), timeZone),
        key: { startsWith: "wake:" },
        message: { startsWith: marker },
        ...(linked && { delivery: "sent", deliveryLinkId: linkId }),
        task: {
          userId,
          workspace: null,
          kind: "reminder",
          paused: false,
          state: { not: "canceled" },
          ...(linked && {
            user: {
              preference: { deliveryLinkId: linkId },
              channelLinks: { some: { id: linkId, channel } },
            },
          }),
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
        ? linked
          ? "Is chat mein bheje gaye reminders mein se koi Activity mein unread nahi hai."
          : "Activity mein koi unread reminder nahi hai."
        : linked
          ? "No unread reminders from this chat in Activity."
          : "No unread reminders in Activity.")
    );
  const scope = hinglish
    ? linked
      ? "Is chat mein bheje gaye aur Activity mein unread reminders"
      : "Activity mein unread reminders"
    : linked
      ? "Sent to this chat and still unread in Activity"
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
    .map((e) => "- " + stamp.format(e.createdAt) + " · " + label(e.message));
  if (events.length > limit)
    lines.push(
      hinglish
        ? "Aur unread reminders Activity mein hain."
        : "More unread reminders in Activity.",
    );
  return [title, scope, lines.join("\n")].join("\n\n");
}
