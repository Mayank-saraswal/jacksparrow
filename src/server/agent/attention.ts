import "server-only";
import { db } from "@/server/db";
import type { Identity } from "./goals";

export async function attention({
  userId,
  workspace = null,
  timeZone,
}: Identity) {
  const now = new Date();
  const open = { userId, workspace, paused: false, expiresAt: { gt: now } };
  const [reviews, due, running] = await Promise.all([
    db.assistantTask.findMany({
      where: {
        ...open,
        OR: [
          { state: "waiting_for_approval" },
          {
            state: "waiting_for_event",
            kind: { in: ["work", "reminder"] },
            wakeAt: null,
          },
        ],
      },
      orderBy: { expiresAt: "asc" },
      take: 4,
      select: { goal: true, expiresAt: true, kind: true, state: true },
    }),
    db.assistantTask.findMany({
      where: {
        ...open,
        state: "waiting_for_event",
        wakeAt: { not: null },
        kind: { in: ["reminder", "subscription"] },
      },
      orderBy: { wakeAt: "asc" },
      take: 4,
      select: { goal: true, wakeAt: true, kind: true },
    }),
    db.assistantTask.findMany({
      where: { ...open, state: { in: ["running", "queued", "verifying"] } },
      orderBy: { updatedAt: "desc" },
      take: 3,
      select: { goal: true },
    }),
  ]);
  const stamp = (at: Date) =>
    at.toLocaleString("en-US", {
      timeZone,
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  const label = (goal: string) => goal.replace(/\s+/g, " ").slice(0, 140);
  const sections = [
    reviews.length &&
      "**Needs your review**\n" +
        reviews
          .map(
            (t) =>
              "- " +
              label(t.goal) +
              " · " +
              (t.kind === "approval"
                ? "approve"
                : t.kind === "work"
                  ? "choose an app in chat"
                  : t.kind === "reminder" && t.state === "waiting_for_event"
                    ? "choose AM or PM in the original chat"
                    : "activate") +
              " by " +
              stamp(t.expiresAt),
          )
          .join("\n"),
    due.length &&
      "**Next alerts**\n" +
        due
          .map(
            (t) =>
              "- " +
              stamp(t.wakeAt!) +
              " · " +
              label(t.goal) +
              (t.kind === "subscription" ? " (renewal alert)" : ""),
          )
          .join("\n"),
    running.length &&
      "**In progress**\n" + running.map((t) => "- " + label(t.goal)).join("\n"),
  ].filter(Boolean);
  if (!sections.length)
    return "There are no open reviews, upcoming alerts or running tasks here. See Automations for ongoing watches.";
  return (
    sections.join("\n\n") +
    "\n\nTimes in " +
    timeZone +
    ". See Activity for the full list."
  );
}
