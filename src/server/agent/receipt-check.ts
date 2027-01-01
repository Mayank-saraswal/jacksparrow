import "server-only";
import { z } from "zod";
import { sameEffect } from "./effects";
import { db } from "@/server/db";
import { inngest } from "@/inngest/client";
import type { AssistantTask } from "../../../generated/prisma";

const marker = z.object({ id: z.string().min(1), requested: z.boolean() });
const scopeSchema = z.union([
  z.strictObject({ receipt: marker }),
  z.strictObject({ sentReceipt: marker }),
]);

export function receiptMarker(scope: unknown) {
  const parsed = scopeSchema.safeParse(scope).data;
  if (!parsed) return;
  return "sentReceipt" in parsed
    ? {
        ...parsed.sentReceipt,
        key: "sentReceipt" as const,
        kind: "send_email" as const,
      }
    : {
        ...parsed.receipt,
        key: "receipt" as const,
        kind: "create_event" as const,
      };
}

export function availableReceipt(task: AssistantTask) {
  if (
    task.kind !== "approval" ||
    task.state !== "failed" ||
    task.paused ||
    task.expiresAt <= new Date() ||
    task.attempts < 1 ||
    task.attempts >= task.budget
  )
    return;
  const receipt = receiptMarker(task.scope);
  if (receipt && !receipt.requested) return receipt;
}

export async function receiptAccess(userId: string, workspace: string | null) {
  if (!workspace) return true;
  return Boolean(
    await db.membership.findFirst({
      where: { userId, orgId: workspace },
      select: { id: true },
    }),
  );
}

// The client selects a task version. Only the server knows the receipt ID.
// Keep the action uncertain until the original account verifies the receipt.
export async function requestReceiptCheck(task: AssistantTask) {
  const receipt = availableReceipt(task);
  if (!receipt) return false;
  const { id, userId, workspace, version } = task;
  if (!(await receiptAccess(userId, workspace))) return false;
  const now = new Date();
  const action = await db.pendingAction.findFirst({
    where: {
      id: receipt.id,
      taskId: id,
      userId,
      status: "uncertain",
      kind: receipt.kind,
      expiresAt: { gt: now },
      binding: { not: null },
      claimedAt: { not: null },
    },
  });
  if (
    action?.conversationId !== task.conversationId ||
    !(await db.$transaction((tx) => sameEffect(tx, action, workspace, true)))
  )
    return false;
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
      scope: { path: [receipt.key, "requested"], equals: false },
    },
    data: {
      state: "verifying",
      scope: { [receipt.key]: { id: action.id, requested: true } },
      result:
        receipt.kind === "send_email"
          ? "Checking Gmail Sent. I won’t resend the email."
          : "Checking Google Calendar. I won’t send another invite.",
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

export async function receiptCheckCommand(
  identity: {
    userId: string;
    workspace: string | null;
    conversationId: string;
  },
  text: string,
) {
  text = text.trim();
  const hindiMail =
    /^(?:meri |mera )?(?:sent (?:mail|email)|(?:mail|email) (?:gaya|gayi)) (?:dobara|phir se) check (?:karo|kro)[.!?]?$/i.test(
      text,
    );
  const email =
    hindiMail ||
    /^(?:recheck (?:my |the )?sent (?:email|mail)|check (?:my |the )?sent (?:email|mail) again)[.!?]?$/i.test(
      text,
    );
  const hinglish =
    hindiMail ||
    /^(?:meri )?(?:calendar )?booking (?:dobara|phir se) check (?:karo|kro)[.!?]?$/i.test(
      text,
    );
  if (
    !email &&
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
      scope: {
        path: [email ? "sentReceipt" : "receipt", "requested"],
        equals: false,
      },
    },
    take: 2,
  });
  const item = email ? "sent email" : "booking";
  const noSend = email ? "No email was resent." : "No new invite was sent.";
  if (!candidates.length)
    return hinglish
      ? `Is chat mein dobara check karne ke liye koi ${item} nahi hai. Activity mein status dekho.`
      : `There’s no ${item} available to recheck in this chat. See Activity for the latest status.`;
  if (candidates.length !== 1)
    return hinglish
      ? `Activity mein sahi ${item} chuno. Kuch dobara nahi bheja.`
      : `Choose the ${item} in Activity to check it. ${noSend}`;
  if (!(await requestReceiptCheck(candidates[0]!)))
    return hinglish
      ? "Ab yeh check nahi kar sakta. Activity mein status dekho."
      : "This check is no longer available. See Activity for the latest status.";
  if (email)
    return hinglish
      ? "Gmail Sent dobara check karunga. Result Activity mein milega. Email dobara nahi bhejunga."
      : "I’ll check Gmail Sent again and show the result in Activity. I won’t resend the email.";
  return hinglish
    ? "Google Calendar dobara check karunga. Result Activity mein milega. Naya invite nahi bhejunga."
    : "I’ll check Google Calendar again and show the result in Activity. I won’t send another invite.";
}
