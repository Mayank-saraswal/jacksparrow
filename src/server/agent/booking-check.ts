import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { inngest } from "@/inngest/client";
import type { AssistantTask } from "../../../generated/prisma";

const marker = z.object({
  receipt: z.object({ id: z.string().min(1), requested: z.boolean() }),
});
export function receiptMarker(scope: unknown) {
  return marker.safeParse(scope).data?.receipt;
}

export function canCheckBooking(task: AssistantTask) {
  return (
    task.kind === "approval" &&
    task.state === "failed" &&
    !task.paused &&
    task.expiresAt > new Date() &&
    task.attempts > 0 &&
    task.attempts < task.budget &&
    receiptMarker(task.scope)?.requested === false
  );
}

export async function bookingAccess(userId: string, workspace: string | null) {
  if (!workspace) return true;
  return Boolean(
    await db.membership.findFirst({
      where: { userId, orgId: workspace },
      select: { id: true },
    }),
  );
}

// The client selects a task version. Only the server knows the receipt ID.
// Keep the action uncertain until the original account verifies its event.
export async function requestBookingCheck(task: AssistantTask) {
  const receipt = receiptMarker(task.scope);
  if (!receipt || !canCheckBooking(task)) return false;
  const { id, userId, workspace, version } = task;
  if (!(await bookingAccess(userId, workspace))) return false;
  const now = new Date();
  const action = await db.pendingAction.findFirst({
    where: {
      id: receipt.id,
      taskId: id,
      userId,
      status: "uncertain",
      kind: "create_event",
      expiresAt: { gt: now },
      binding: { not: null },
      claimedAt: { not: null },
    },
    select: { id: true },
  });
  if (!action) return false;
  const { count } = await db.assistantTask.updateMany({
    where: {
      id,
      userId,
      workspace,
      kind: "approval",
      state: "failed",
      version,
      paused: false,
      expiresAt: { gt: now },
      scope: { path: ["receipt", "requested"], equals: false },
    },
    data: {
      state: "verifying",
      scope: { receipt: { id: action.id, requested: true } },
      result: "Checking Google Calendar. I won’t send another invite.",
      leaseUntil: now,
      version: { increment: 1 },
    },
  });
  if (!count) return false;
  // The clock rediscovers this lease if dispatch fails.
  await inngest
    .send({ name: "assistant/wake", data: { id, userId } })
    .catch(() => undefined);
  return true;
}

export async function bookingCheckCommand(
  identity: {
    userId: string;
    workspace: string | null;
    conversationId: string;
  },
  text: string,
) {
  text = text.trim();
  const hinglish =
    /^(?:meri )?(?:calendar )?booking (?:dobara|phir se) check (?:karo|kro)[.!?]?$/i.test(
      text,
    );
  if (
    !hinglish &&
    !/^(?:recheck (?:my |the )?(?:calendar )?booking|check (?:my |the )?(?:calendar )?booking again)[.!?]?$/i.test(
      text,
    )
  )
    return;
  const candidates = await db.assistantTask.findMany({
    where: {
      userId: identity.userId,
      workspace: identity.workspace,
      conversationId: identity.conversationId,
      kind: "approval",
      state: "failed",
      expiresAt: { gt: new Date() },
      paused: false,
      scope: { path: ["receipt", "requested"], equals: false },
    },
    take: 2,
  });
  if (!candidates.length)
    return hinglish
      ? "Is chat mein dobara check karne ke liye koi booking nahi hai. Activity mein status dekho."
      : "There’s no booking available to recheck in this chat. See Activity for the latest status.";
  if (candidates.length !== 1)
    return hinglish
      ? "Activity mein sahi booking chuno. Koi naya invite nahi bheja."
      : "Choose the booking in Activity to check it. No new invite was sent.";
  if (!(await requestBookingCheck(candidates[0]!)))
    return hinglish
      ? "Ab is booking ko recheck nahi kar sakta. Activity mein status dekho."
      : "This check is no longer available. See Activity for the latest status.";
  return hinglish
    ? "Google Calendar dobara check karunga. Result Activity mein milega. Naya invite nahi bhejunga."
    : "I’ll check Google Calendar again and show the result in Activity. I won’t send another invite.";
}
