import "server-only";
import { fingerprint } from "./revision";
import { inngest } from "@/inngest/client";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { actionBinding } from "./binding";
import { readSent } from "./gmail-receipt";
import { bookingBlocker } from "./calendar-conflict";
import { primaryBooking, readBooking } from "./calendar-receipt";
import { receiptAccess, receiptMarker } from "./receipt-check";
import {
  executePendingAction,
  summarizePendingAction,
  sendEmailSchema,
} from "./pending";
import type { Prisma } from "../../../generated/prisma";

export const approvalTimeoutMs = 5 * 60_000;
const executionTimeoutMs = 25_000;
const uncertain =
  "Outcome uncertain. Check the connected app before trying again.";

export async function propose({
  data,
  conversationId,
  workspace,
  calendarOffer,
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
  calendarOffer?: {
    messageId: string;
    cursor: string;
    account: string;
    expiresAt: Date;
    linkId: string | null;
  };
}) {
  const { userId, kind, draftPayload } = data;
  const expiresAt = calendarOffer?.expiresAt ?? new Date(Date.now() + 86400000);
  const binding = await actionBinding(userId, kind, draftPayload);
  const goal = summarizePendingAction(kind, draftPayload);
  return db.$transaction(async (tx) => {
    if (!conversationId && data.channel === "web") {
      conversationId = (
        await tx.chatConversation.create({
          data: {
            userId,
            workspace,
            title: "Review " + kind.replaceAll("_", " "),
          },
        })
      ).id;
    } else if (conversationId) {
      await tx.$queryRaw`SELECT id FROM chat_conversations WHERE id=${conversationId} FOR UPDATE`;
    }
    if (calendarOffer) {
      // Consume the exact assistant offer and stage its draft atomically.
      // A competing turn or an account change must never retarget a hold.
      if (
        !conversationId ||
        workspace ||
        kind !== "create_event" ||
        binding !== calendarOffer.account ||
        expiresAt <= new Date()
      )
        throw Error("Calendar offer unavailable");
      if (calendarOffer.linkId !== null)
        await tx.channelLink.findFirstOrThrow({
          where: { userId, channel: data.channel, id: calendarOffer.linkId },
        });
      await tx.chatMessage.update({
        where: {
          id: calendarOffer.messageId,
          conversationId,
          conversation: { userId, workspace: null },
          role: "assistant",
          summaryAfterId: calendarOffer.cursor,
        },
        data: { summaryAfterId: null },
      });
    }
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
    channel: "web",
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
  proof?: {
    workspace: string | null;
    linkId?: string;
    conversationId: string;
    incoming: string;
    cursor: string;
    digest: string;
  },
) {
  const action = await db.pendingAction.findFirst({
    where: { id, userId, status: "pending", channel },
  });
  if (!action || !["approve", "reject"].includes(decision))
    throw new Error("Action no longer available");
  if (proof && fingerprint(action, proof.workspace) !== proof.digest)
    throw Error("Changed draft");
  const { kind, taskId } = action;
  const reject = decision === "reject";
  if (
    !reject &&
    action.channel !== "web" &&
    (action.channel !== "telegram" || !proof?.linkId)
  )
    throw Error("Linked proof required");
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
    if (proof) {
      const { conversationId, workspace } = proof;
      if (action.conversationId !== conversationId)
        throw Error("Wrong conversation");
      if (proof.linkId) {
        const current = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM channel_links WHERE id=${proof.linkId} AND user_id=${userId} AND channel='telegram' FOR SHARE`;
        if (!current.length || workspace || action.channel !== "telegram")
          throw Error("Link changed");
      }
      await tx.$queryRaw`SELECT id FROM chat_conversations WHERE id=${conversationId} FOR UPDATE`;
      const [last, question] = await tx.chatMessage.findMany({
        where: { conversationId, conversation: { userId, workspace } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 2,
      });
      if (
        last?.id !== proof.incoming ||
        question?.role !== "assistant" ||
        question.summaryAfterId !== proof.cursor ||
        (await tx.pendingAction.count({
          where: { conversationId, userId, status: "pending" },
        })) !== 1
      )
        throw Error("Stale question");
      await tx.chatMessage.update({
        where: { id: question.id, summaryAfterId: proof.cursor },
        data: { summaryAfterId: null },
      });
    }
    await tx.pendingAction.update({
      where: {
        id,
        channel: action.channel,
        taskId,
        kind,
        conversationId: action.conversationId,
        draftPayload: { equals: action.draftPayload as Prisma.InputJsonValue },
        userId,
        status: "pending",
        binding: action.binding,
        ...(!blocked && {
          expiresAt: { equals: action.expiresAt, gt: new Date() },
        }),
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
        where: {
          id: taskId,
          userId,
          state: "waiting_for_approval",
          ...(proof && {
            workspace: proof.workspace,
            conversationId: proof.conversationId,
            paused: false,
            kind: "approval",
            expiresAt: { gt: new Date() },
          }),
        },
        data: {
          state: reject ? "canceled" : invalid ? "failed" : "queued",
          result: blocked ? reason : null,
          ...(!blocked &&
            proof && {
              scope: {
                revision: proof.digest,
                ...(proof.linkId && { linkId: proof.linkId }),
              },
            }),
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
  const task = await db.assistantTask.findFirstOrThrow({
    where: { id: taskId, userId },
  });
  const { revision, linkId } = task.scope as {
    revision?: string;
    linkId?: string;
  };
  const claimed = await db.$transaction(async (tx) => {
    const linked =
      action.channel === "web" ||
      (action.channel === "telegram" &&
        revision &&
        linkId &&
        !task.workspace &&
        (
          await tx.$queryRaw<
            { id: string }[]
          >`SELECT id FROM channel_links WHERE id=${linkId} AND user_id=${userId} AND channel='telegram' FOR SHARE`
        ).length === 1);
    const authorized = Boolean(
      linked &&
      (!revision || revision === fingerprint(action, task.workspace)) &&
      binding &&
      binding === action.binding &&
      action.expiresAt &&
      action.expiresAt > now,
    );
    const valid = authorized && !blocked;
    const booking =
      valid && kind === "create_event" && primaryBooking(action.draftPayload);
    const reason =
      authorized && blocked
        ? blocked
        : "Approval expired or access changed. Draft again.";
    const result = await tx.assistantTask.updateMany({
      where: {
        id: taskId,
        userId,
        state: "queued",
        version: task.version,
        attempts: 0,
        kind: "approval",
        paused: false,
        expiresAt: { gt: now },
      },
      data: {
        state: valid ? "verifying" : "failed",
        leaseUntil: booking
          ? new Date(now.getTime() + approvalTimeoutMs)
          : null,
        ...(booking && { scope: { receipt: { id, requested: false } } }),
        // A Gmail lease is issued only by a new user request.
        ...(valid &&
          kind === "send_email" && {
            scope: { sentReceipt: { id, requested: false } },
          }),
        result: valid ? null : reason,
        attempts: { increment: 1 },
        version: { increment: 1 },
        wakeAt: null,
      },
    });
    if (!result.count) return false;
    await tx.pendingAction.update({
      where: {
        id,
        userId,
        taskId,
        kind,
        binding: action.binding,
        channel: action.channel,
        conversationId: action.conversationId,
        expiresAt: action.expiresAt,
        draftPayload: { equals: action.draftPayload as Prisma.InputJsonValue },
        status: "approved",
      },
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
  if (!claimed || !action.binding || !action.expiresAt) return "skipped";
  // Promise.race cannot stop a slow send from rejecting later. Its implicit
  // receipt lookup must stop with this attempt, even while consent is valid.
  const deadline = new Date(
    Math.min(action.expiresAt.getTime(), Date.now() + executionTimeoutMs),
  );
  let summary: string | undefined;
  const calls = { writes: 0, reads: 0 };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      executePendingAction(
        userId,
        kind,
        action.draftPayload,
        id,
        action.binding,
        deadline,
        calls,
      ),
      new Promise<never>((_, fail) => {
        timer = setTimeout(
          () => fail(new Error("Timeout")),
          executionTimeoutMs,
        );
      }),
    ]);
    summary = result.summary;
  } catch {
    /* An ambiguous outcome must never release the claim. */
  } finally {
    clearTimeout(timer);
  }
  return finishApproval({ id, kind, userId, taskId }, 1, summary, false, calls);
}

export async function recoverReceipt(taskId: string, userId: string) {
  const now = new Date();
  const claim = await db.$transaction(async (tx) => {
    const where = {
      id: taskId,
      userId,
      kind: "approval",
      state: "verifying" as const,
      paused: false,
      expiresAt: { gt: now },
      leaseUntil: { lte: now },
    };
    const task = await tx.assistantTask.findFirst({
      where,
      select: {
        scope: true,
        attempts: true,
        budget: true,
        version: true,
        workspace: true,
      },
    });
    if (!task || task.attempts >= task.budget) return;
    const marker = receiptMarker(task.scope);
    const requested = marker?.requested === true;
    if (marker?.kind === "send_email" && !requested) return;
    if (task.attempts !== 1 && !(requested && task.attempts === 2)) return;
    const attempt = task.attempts + 1;
    // Consume the lease before reading. This branch never claims a write.
    const { count } = await tx.assistantTask.updateMany({
      where: { ...where, version: task.version, attempts: task.attempts },
      data: {
        leaseUntil: null,
        attempts: attempt,
        updatedAt: now,
        version: { increment: 1 },
      },
    });
    if (!count) return;
    await tx.assistantRun.updateMany({
      where: { taskId, attempt: task.attempts, endedAt: null },
      data: { state: "failed", endedAt: now },
    });
    await tx.assistantRun.create({
      data: { taskId, attempt, state: "verifying", startedAt: now },
    });
    return {
      attempt,
      requested,
      actionId: marker?.id,
      // Leases from before receipt markers were Calendar-only.
      kind: marker?.kind ?? "create_event",
      workspace: task.workspace,
    };
  });
  if (!claim) return "skipped";
  const action = await db.pendingAction.findFirstOrThrow({
    where: {
      id: claim.actionId,
      taskId,
      userId,
      status: claim.requested ? "uncertain" : "executing",
      kind: claim.kind,
    },
  });
  let summary: string | undefined;
  const calls = { writes: 0, reads: 0 };
  if (
    action.binding &&
    action.claimedAt &&
    (await receiptAccess(userId, claim.workspace)) &&
    action.expiresAt &&
    action.expiresAt > new Date()
  ) {
    const draft =
      action.kind === "create_event"
        ? primaryBooking(action.draftPayload)
        : null;
    const verified =
      action.kind === "send_email"
        ? await readSent(
            userId,
            action.id,
            action.binding,
            action.draftPayload,
            action.expiresAt,
            calls,
          ).catch(() => null)
        : draft
          ? await readBooking(userId, action.id, action.binding, draft).catch(
              () => null,
            )
          : null;
    if (
      verified &&
      (await receiptAccess(userId, claim.workspace)) &&
      action.expiresAt > new Date()
    )
      summary = verified.summary;
  }
  return finishApproval(
    { id: action.id, kind: action.kind, userId, taskId },
    claim.attempt,
    summary,
    claim.requested,
    calls,
  );
}

async function finishApproval(
  {
    id,
    kind,
    userId,
    taskId,
  }: { id: string; kind: string; userId: string; taskId: string },
  attempt: number,
  confirmed?: string,
  requested = false,
  calls?: { writes: number; reads: number },
) {
  const ok = confirmed !== undefined;
  const summary =
    confirmed ??
    (requested && kind === "send_email"
      ? "Send still uncertain. Check Gmail Sent before trying again. No email was resent."
      : requested
        ? "Booking still uncertain. Check Google Calendar before trying again. No new invite was sent."
        : uncertain);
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
      where: {
        id,
        userId,
        taskId,
        status: requested ? "uncertain" : "executing",
      },
      data: {
        status: ok ? "executed" : "uncertain",
        resolvedAt: new Date(),
        outcome: summary,
      },
    });
    await tx.assistantRun.update({
      where: { taskId_attempt: { taskId, attempt } },
      data: {
        state,
        endedAt: new Date(),
        ...(kind === "send_email" &&
          calls && {
            session: {
              ...calls,
              provider: "gmail",
              reason: !ok
                ? "uncertain"
                : calls.reads
                  ? "verified_in_sent"
                  : "provider_ack",
            },
          }),
      },
    });
    await tx.assistantEvent.upsert({
      where: { taskId_key: { taskId, key: "outcome" } },
      create: { taskId, key: "outcome", message: summary },
      update: { message: summary, seen: false, createdAt: new Date() },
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
