import "server-only";
import { inngest } from "@/inngest/client";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { actionBinding } from "./binding";
import { bookingBlocker } from "./calendar-conflict";
import { primaryBooking, readBooking } from "./calendar-receipt";
import {
  executePendingAction,
  summarizePendingAction,
  sendEmailSchema,
} from "./pending";
import type { Prisma } from "../../../generated/prisma";

export const approvalTimeoutMs = 5 * 60_000;
const uncertain =
  "Outcome uncertain. Check the connected app before trying again.";

export async function propose({
  data,
  conversationId,
  workspace,
}: {
  data: {
    userId: string;
    kind: string;
    draftPayload: Prisma.InputJsonValue;
    channel: string;
    corsairOperationPath?: string;
    status: string;
  };
  conversationId?: string;
  workspace?: string | null;
}) {
  const { userId, kind, draftPayload } = data;
  const expiresAt = new Date(Date.now() + 86400000);
  const binding = await actionBinding(userId, kind, draftPayload);
  const goal = summarizePendingAction(kind, draftPayload);
  return db.$transaction(async (tx) => {
    const task = await tx.assistantTask.create({
      data: {
        userId,
        workspace,
        conversationId,
        expiresAt,
        kind: "approval",
        goal,
        state: "waiting_for_approval",
      },
    });
    return tx.pendingAction.create({
      data: { ...data, binding, expiresAt, conversationId, taskId: task.id },
    });
  });
}

export async function replaceEmail(userId: string, id: string, input: unknown) {
  const draftPayload = sendEmailSchema.strict().parse(input);
  const where = {
    id,
    userId,
    kind: "send_email",
    status: "pending",
    expiresAt: { gt: new Date() },
  };
  const old = await db.pendingAction.findFirstOrThrow({ where });
  const binding = await actionBinding(userId, old.kind, draftPayload);
  return db.$transaction(async (tx) => {
    await tx.pendingAction.update({
      where,
      data: { status: "superseded", resolvedAt: new Date() },
    });
    if (old.taskId)
      await tx.assistantTask.update({
        where: { id: old.taskId, userId, state: "waiting_for_approval" },
        data: { goal: summarizePendingAction(old.kind, draftPayload) },
      });
    const next = await tx.pendingAction.create({
      data: {
        userId,
        kind: old.kind,
        taskId: old.taskId,
        conversationId: old.conversationId,
        expiresAt: old.expiresAt,
        channel: "web",
        corsairOperationPath: old.corsairOperationPath,
        draftPayload,
        binding,
      },
    });
    return { id: next.id };
  });
}

export async function decide(
  userId: string,
  id: string,
  decision: "approve" | "reject",
  channel?: string,
) {
  const action = await db.pendingAction.findFirst({
    where: { id, userId, status: "pending", channel },
  });
  if (!action || !["approve", "reject"].includes(decision))
    throw new Error("Action no longer available");
  const { kind, taskId } = action;
  const reject = decision === "reject";
  const current = reject
    ? null
    : await actionBinding(userId, kind, action.draftPayload).catch(() => null);
  const now = new Date();
  const invalid =
    !taskId ||
    !current ||
    current !== action.binding ||
    !action.expiresAt ||
    action.expiresAt <= now;
  const blocked = reject || invalid;
  const reason = reject
    ? "Canceled"
    : "Approval expired or connection changed. Please draft again.";
  await db.$transaction(async (tx) => {
    await tx.pendingAction.update({
      where: {
        id,
        userId,
        status: "pending",
        binding: action.binding,
        ...(!blocked && { expiresAt: { gt: now } }),
      },
      data: blocked
        ? {
            status: reject ? "rejected" : "expired",
            resolvedAt: now,
            outcome: reason,
          }
        : { status: "approved" },
    });
    if (taskId)
      await tx.assistantTask.update({
        where: { id: taskId, userId, state: "waiting_for_approval" },
        data: {
          state: reject ? "canceled" : invalid ? "failed" : "queued",
          result: blocked ? reason : null,
          ...(!blocked && {
            wakeAt: now,
            version: { increment: 1 },
          }),
        },
      });
  });
  audit(
    { userId },
    reject ? "agent.action_rejected" : "agent.action_approved",
    { targetType: "pending_action", targetId: id, meta: { kind } },
  );
  if (blocked) {
    if (!reject) throw new Error(reason);
    return { ok: true, summary: reason };
  }
  await inngest
    .send({ name: "assistant/wake", data: { userId, id: taskId } })
    .catch(() => undefined);
  return {
    ok: true,
    summary: "Approved. I’ll confirm the outcome in Activity.",
  };
}

// The write claim commits before dispatch. Only a verifiable Calendar
// booking gets a lease for one subsequent read, never another write.
export async function runApproved(taskId: string, userId: string) {
  const action = await db.pendingAction.findFirst({
    where: { userId, taskId, status: "approved" },
  });
  if (!action) return "skipped";
  const { id, kind } = action;
  // A slow, read-only availability check stays outside the write claim.
  // Cancellation can still win. Revalidate all accounts and expiry afterwards.
  const blocked =
    kind === "create_event" &&
    action.binding &&
    action.expiresAt &&
    action.expiresAt > new Date()
      ? await bookingBlocker(userId, action.draftPayload, action.binding)
      : null;
  const binding = await actionBinding(userId, kind, action.draftPayload).catch(
    () => null,
  );
  const now = new Date();
  const authorized = Boolean(
    binding &&
    binding === action.binding &&
    action.expiresAt &&
    action.expiresAt > now,
  );
  const valid = authorized && !blocked;
  const reason =
    authorized && blocked
      ? blocked
      : "Approval expired or access changed. Draft again.";
  const claimed = await db.$transaction(async (tx) => {
    const result = await tx.assistantTask.updateMany({
      where: {
        id: taskId,
        userId,
        state: "queued",
        attempts: 0,
        kind: "approval",
        paused: false,
        expiresAt: { gt: now },
      },
      data: {
        state: valid ? "verifying" : "failed",
        leaseUntil:
          valid &&
          kind === "create_event" &&
          primaryBooking(action.draftPayload)
            ? new Date(now.getTime() + approvalTimeoutMs)
            : null,
        result: valid ? null : reason,
        attempts: { increment: 1 },
        version: { increment: 1 },
        wakeAt: null,
      },
    });
    if (!result.count) return false;
    await tx.pendingAction.update({
      where: { id, userId, status: "approved" },
      data: valid
        ? { status: "executing", claimedAt: now }
        : {
            status: authorized ? "blocked" : "expired",
            resolvedAt: now,
            outcome: reason,
          },
    });
    if (!valid) {
      await tx.assistantEvent.create({
        data: {
          taskId,
          key: authorized ? "blocked" : "revoked",
          message: reason,
        },
      });
      return false;
    }
    await tx.assistantRun.create({
      data: { taskId, attempt: 1, state: "verifying" },
    });
    return true;
  });
  if (!claimed || !action.binding) return "skipped";
  let summary: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      executePendingAction(
        userId,
        kind,
        action.draftPayload,
        id,
        action.binding,
      ),
      new Promise<never>((_, fail) => {
        timer = setTimeout(() => fail(new Error("Timeout")), 25000);
      }),
    ]);
    summary = result.summary;
  } catch {
    /* An ambiguous outcome must never release the claim. */
  } finally {
    clearTimeout(timer);
  }
  return finishApproval({ id, kind, userId, taskId }, 1, summary);
}

export async function recoverBooking(taskId: string, userId: string) {
  const now = new Date();
  const claimed = await db.$transaction(async (tx) => {
    // Consume the lease before the network read. Concurrent wakes and
    // retries after another crash cannot consume it twice.
    const { count } = await tx.assistantTask.updateMany({
      where: {
        id: taskId,
        userId,
        kind: "approval",
        state: "verifying",
        attempts: 1,
        budget: { gte: 2 },
        paused: false,
        expiresAt: { gt: now },
        leaseUntil: { lte: now },
      },
      data: {
        leaseUntil: null,
        attempts: 2,
        updatedAt: now,
        version: { increment: 1 },
      },
    });
    if (!count) return false;
    await tx.assistantRun.updateMany({
      where: { taskId, attempt: 1, endedAt: null },
      data: { state: "failed", endedAt: now },
    });
    await tx.assistantRun.create({
      data: { taskId, attempt: 2, state: "verifying", startedAt: now },
    });
    return true;
  });
  if (!claimed) return "skipped";
  const action = await db.pendingAction.findFirstOrThrow({
    where: { taskId, userId, status: "executing", kind: "create_event" },
  });
  const draft = primaryBooking(action.draftPayload);
  let summary: string | undefined;
  if (
    draft &&
    action.binding &&
    action.claimedAt &&
    action.expiresAt &&
    action.expiresAt > new Date()
  ) {
    const verified = await readBooking(
      userId,
      action.id,
      action.binding,
      draft,
    ).catch(() => null);
    if (action.expiresAt > new Date()) summary = verified?.summary;
  }
  return finishApproval(
    { id: action.id, kind: action.kind, userId, taskId },
    2,
    summary,
  );
}

async function finishApproval(
  {
    id,
    kind,
    userId,
    taskId,
  }: { id: string; kind: string; userId: string; taskId: string },
  attempt: 1 | 2,
  confirmed?: string,
) {
  const ok = confirmed !== undefined;
  const summary = confirmed ?? uncertain;
  const state = ok ? "completed" : "failed";
  const saved = await db.$transaction(async (tx) => {
    // A delayed response from the original worker cannot settle a newer run.
    const { count } = await tx.assistantTask.updateMany({
      where: {
        id: taskId,
        userId,
        state: "verifying",
        kind: "approval",
        attempts: attempt,
      },
      data: { state, result: summary, leaseUntil: null },
    });
    if (!count) return false;
    await tx.pendingAction.update({
      where: { id, userId, taskId, status: "executing" },
      data: {
        status: ok ? "executed" : "uncertain",
        resolvedAt: new Date(),
        outcome: summary,
      },
    });
    await tx.assistantRun.update({
      where: { taskId_attempt: { taskId, attempt } },
      data: { state, endedAt: new Date() },
    });
    await tx.assistantEvent.create({
      data: { taskId, key: "outcome", message: summary },
    });
    return true;
  });
  if (!saved) return "skipped";
  if (!ok) return "uncertain";
  audit({ userId }, "agent.action_executed", {
    targetType: "pending_action",
    targetId: id,
    meta: { kind },
  });
  if (kind === "send_email" || kind === "shared_reply")
    audit({ userId }, "email.sent", { targetType: "email", targetId: id });
  return { ok, summary };
}
