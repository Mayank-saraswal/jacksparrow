import "server-only";
import { ciRecheckKind } from "@/lib/developer-request";
import { excludeSummaryReminders } from "./quiet-hours";
import { db } from "@/server/db";
import type { Identity } from "./goals";
import type { AttentionRequest } from "@/lib/attention-request";

export const mailReviewPrefix = "Scheduled mail · ";
function reviewPath(hinglish: boolean) {
  return hinglish
    ? "Web par Scheduled → Review unconfirmed mail ya Expo mein Activity → Review scheduled mail kholo. Phir Needs review chuno."
    : "Open Scheduled → Review unconfirmed mail on web or Activity → Review scheduled mail in Expo. Choose Needs review.";
}

async function mailSummary(
  userId: string,
  timeZone: string,
  { mailOnly, hinglish }: AttentionRequest,
) {
  // One snapshot, including when a review changes concurrently. Never
  // select the draft, recipient, provider response or account binding.
  const result = await db.scheduledEmail
    .aggregate({
      where: { userId, status: "uncertain", reviewedAt: null },
      _count: true,
      ...(mailOnly ? { _min: { sendAt: true } } : {}),
    })
    .catch(() => null);
  if (!result)
    return (
      mailReviewPrefix +
      (hinglish
        ? "Abhi review status verify nahi ho paya. "
        : "I couldn’t verify which emails need review. ") +
      reviewPath(hinglish)
    );

  const count = result._count;
  if (!count) {
    if (!mailOnly) return "";
    return (
      mailReviewPrefix +
      (hinglish
        ? "Kisi unconfirmed scheduled email ka review baaki nahi hai. Isse delivery confirm nahi hoti."
        : "No unconfirmed scheduled emails need review. This doesn’t confirm delivery.")
    );
  }
  const sendAt = result._min?.sendAt;
  const when = sendAt?.toLocaleString("en-US", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const oldest = when
    ? (hinglish
        ? "Sabse pehli email ka scheduled time tha "
        : "The earliest was scheduled for ") + `${when} (${timeZone}). `
    : "";
  const emails = count === 1 ? "email" : "emails";
  const notice = hinglish
    ? `${count} scheduled ${emails} ka review baaki hai. Delivery confirm nahi hui. ${oldest}Dobara bhejne se pehle Gmail Sent check karo. `
    : `${count} unconfirmed scheduled ${emails} ${count === 1 ? "needs" : "need"} review. ${oldest}Check Gmail Sent before sending again. `;
  return mailReviewPrefix + notice + reviewPath(hinglish);
}

export async function attention(
  { userId, workspace = null, timeZone }: Identity,
  request: AttentionRequest,
  { personal, alerts }: { personal: boolean; alerts: boolean },
) {
  if (request.mailOnly) {
    if (!personal)
      return (
        (request.hinglish
          ? "Hedwigs mein personal chat kholo. "
          : "Open a personal chat in Hedwigs. ") + reviewPath(request.hinglish)
      );
    return mailSummary(userId, timeZone, request);
  }
  const now = new Date();
  const open = {
    ...excludeSummaryReminders,
    kind: { notIn: [ciRecheckKind, "routine"] },
    userId,
    workspace,
    paused: false,
    expiresAt: { gt: now },
  };
  const [reviews, due, running, mail] = await Promise.all([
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
    personal && alerts ? mailSummary(userId, timeZone, request) : "",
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
    return (
      mail ||
      "There are no open reviews, upcoming alerts or running tasks here. See Automations for ongoing watches."
    );
  return (
    (mail ? mail + "\n\n" : "") +
    sections.join("\n\n") +
    "\n\nTimes in " +
    timeZone +
    ". See Activity for the full list."
  );
}
