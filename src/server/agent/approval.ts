import { inScope } from "@/server/scale/scope";
import "server-only";
import { lockWake } from "@/server/scale/recovery";
import {
  confirmed,
  consumeReply,
  needsReview,
  type ReplyProof,
} from "./approval-proof";
import {
  sameEffect,
  stillAuthorized,
  reserveEffect,
  sealDispatch,
  readAnswer,
  recordAnswer,
  recordDisposition,
} from "./effects";
import { inngest } from "@/inngest/client";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { actionBinding } from "./binding";
import { reconcileBulk } from "./bulk-receipts";
import { reconcileArchive } from "./snooze";
import { readSent } from "./gmail-receipt";
import { bookingBlocker } from "./calendar-conflict";
import { primaryBooking, readBooking } from "./calendar-receipt";
import { receiptAccess, receiptMarker } from "./receipt-check";
import {
  DispatchBlocked,
  executePendingAction,
  summarizePendingAction,
  sendEmailSchema,
} from "./pending";
import type { Prisma } from "../../../generated/prisma";

function itemized(kind: string) {
  return (
    kind === "bulk_label" || kind === "bulk_archive" || kind === "snooze_thread"
  );
}
type Counters = {
  writes: number;
  reads: number;
  verified?: number;
  total?: number;
};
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
  if (data.channel !== "web" || calendarOffer?.linkId != null)
    throw Error("Open Hedwigs to review this action.");
  const { userId, kind, draftPayload } = data;
  const expiresAt = calendarOffer?.expiresAt ?? new Date(Date.now() + 86400000);
  const binding = await actionBinding(
    userId,
    kind,
    draftPayload,
    workspace ?? null,
  );
  if (kind === "snooze_thread" && !binding.startsWith("gmail · "))
    throw Error("Snooze requires Gmail.");
  if (kind === "bulk_label" || kind === "bulk_archive") {
    const max = binding.startsWith("gmail · ") ? 17 : 11;
    const ids = (draftPayload as { threadIds?: unknown }).threadIds;
    if (
      !Array.isArray(ids) ||
      ids.length > max ||
      new Set(ids).size !== ids.length
    )
      throw Error(
        "Choose up to " + max + " distinct threads for a verified batch.",
      );
  }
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
  proof?: ReplyProof,
) {
  if (decision !== "reject" && (!proof || decision !== "approve"))
    throw Error("Conversational review required");
  const action = await db.pendingAction.findFirstOrThrow({
    where: { id, userId, status: "pending" },
  });
  const { kind, taskId } = action;
  if (proof && (action.channel !== "web" || "telegram" in proof))
    throw Error("Conversational review required");
  const reject = decision === "reject";
  const current = reject
    ? null
    : await actionBinding(
        userId,
        kind,
        action.draftPayload,
        proof?.workspace,
      ).catch(() => null);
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
    const consumed = proof
      ? await consumeReply(tx, action, proof, decision)
      : null;
    await tx.pendingAction.update({
      where: {
        id,
        channel: action.channel,
        corsairOperationPath: action.corsairOperationPath,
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
            version: consumed!.version,
            attempts: 0,
            conversationId: proof.conversationId,
            paused: false,
            kind: "approval",
            ...(!blocked && { expiresAt: { gt: new Date() } }),
          }),
        },
        data: {
          state: reject ? "canceled" : invalid ? "failed" : "queued",
          result: blocked ? reason : null,
          ...(!blocked &&
            consumed && {
              scope: { revision: consumed.revision },
            }),
          ...(!blocked && {
            wakeAt: now,
            version: { increment: 1 },
          }),
        },
      });
  });
  if (reject || !invalid)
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

// Commit the claim before dispatch. A verification lease permits reads only.
export async function runApproved(
  taskId: string,
  userId: string,
  wake?: string,
) {
  const action = await db.pendingAction.findFirst({
    where: { userId, taskId, status: "approved" },
  });
  if (!action) return "skipped";
  const { id, kind } = action;
  const task = await db.assistantTask.findFirstOrThrow({
    where: { id: taskId, userId },
  });
  if (
    task.kind !== "approval" ||
    task.state !== "queued" ||
    task.attempts ||
    task.leaseUntil ||
    action.claimedAt ||
    action.resolvedAt ||
    task.paused
  )
    return "skipped";
  // Shared compare-and-set for both the compatibility hold and the first
  // dispatch. No prior run, receipt or ambiguous claim may be rearmed.
  const queued = {
    id: taskId,
    userId,
    state: "queued",
    workspace: task.workspace,
    conversationId: task.conversationId,
    scope: { equals: task.scope as Prisma.InputJsonValue },
    version: task.version,
    attempts: 0,
    kind: "approval",
    paused: false,
    leaseUntil: null,
    runs: { none: {} },
  } as const;
  const approved = {
    id,
    userId,
    taskId,
    kind,
    binding: action.binding,
    channel: action.channel,
    corsairOperationPath: action.corsairOperationPath,
    conversationId: action.conversationId,
    expiresAt: action.expiresAt,
    draftPayload: { equals: action.draftPayload as Prisma.InputJsonValue },
    status: "approved",
    claimedAt: null,
    resolvedAt: null,
  } as const;
  // An old approved but unclaimed channel draft may never start an effect.
  // Preserve prior receipts and leave uncertain claims to reconciliation.
  if (action.channel !== "web") {
    const message =
      "This channel can only receive notifications. Create a fresh draft in Hedwigs.";
    await db.$transaction(async (tx) => {
      if (wake && !(await lockWake(tx, taskId, userId, wake))) return;
      const held = await tx.assistantTask.updateMany({
        where: queued,
        data: {
          state: "failed",
          wakeAt: null,
          version: { increment: 1 },
          result: message,
        },
      });
      if (!held.count) return;
      await tx.pendingAction.update({
        where: approved,
        data: { status: "expired", resolvedAt: new Date(), outcome: message },
      });
      await tx.assistantEvent.create({
        data: { taskId, key: "notification-only", message },
      });
    });
    return "skipped";
  }
  if (needsReview(task)) {
    if (
      task.conversationId &&
      task.conversationId === action.conversationId &&
      action.expiresAt &&
      action.expiresAt > new Date()
    ) {
      const message =
        "Fresh review required. Ask “review draft” in the original chat.";
      await db.$transaction(async (tx) => {
        if (wake && !(await lockWake(tx, taskId, userId, wake))) return;
        const held = await tx.assistantTask.updateMany({
          where: { ...queued, expiresAt: { gt: new Date() } },
          data: {
            state: "waiting_for_approval",
            scope: {},
            wakeAt: null,
            version: { increment: 1 },
            result: message,
          },
        });
        if (!held.count) return;
        await tx.pendingAction.update({
          where: approved,
          data: { status: "pending" },
        });
        await tx.assistantEvent.create({
          data: { taskId, key: "review:" + (task.version + 1), message },
        });
      });
    }
    return "skipped";
  }
  const reservation = await reserveEffect(action, task, wake);
  if (!reservation) return "skipped";
  // Booking inspection can involve a private provider read. Check the receipt
  // before that read and always repeat the check inside the write claim.
  const blocked =
    !reservation.exhausted &&
    kind === "create_event" &&
    action.binding &&
    action.expiresAt &&
    (await db.$transaction((tx) => confirmed(tx, action, task)))
      ? await bookingBlocker(userId, action.draftPayload, action.binding)
      : null;
  const binding = await actionBinding(
    userId,
    kind,
    action.draftPayload,
    task.workspace,
  ).catch(() => null);
  const claimed = await db.$transaction(async (tx) => {
    const verified =
      !reservation.exhausted && (await confirmed(tx, action, task));
    const now = new Date();
    const authorized = Boolean(
      verified &&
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
        : "Approval expired or access changed. Review a fresh draft in the original chat.";
    const result = await tx.assistantTask.updateMany({
      where: { ...queued, expiresAt: { gt: now } },
      data: {
        state: valid ? "verifying" : "failed",
        leaseUntil: booking
          ? new Date(now.getTime() + approvalTimeoutMs)
          : valid && itemized(kind)
            ? new Date(
                now.getTime() + (kind === "snooze_thread" ? 135000 : 90000),
              )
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
    await sealDispatch(tx, action, reservation, valid && verified);
    await tx.pendingAction.update({
      where: approved,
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
  let response: Awaited<ReturnType<typeof executePendingAction>> | undefined;
  let stopped = false;
  const calls: Counters = { writes: 0, reads: 0 };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      inScope(
        {
          kind: "effect",
          root: taskId,
          version: task.version + 1,
          userId,
          workspace: task.workspace,
          account: action.binding,
          run: "1",
          step: id,
          check: async () => {
            if (
              deadline <= new Date() ||
              (await actionBinding(
                userId,
                kind,
                action.draftPayload,
                task.workspace,
              )) !== action.binding ||
              !(await stillAuthorized(action, task.workspace)) ||
              deadline <= new Date()
            )
              throw Error("Authorization changed");
          },
          signal: AbortSignal.timeout(executionTimeoutMs),
        },
        () =>
          executePendingAction(
            userId,
            kind,
            action.draftPayload,
            id,
            action.binding!,
            deadline,
            calls,
            () => stillAuthorized(action, task.workspace),
          ),
      ),
      new Promise<never>((_, fail) => {
        timer = setTimeout(
          () => fail(new Error("Timeout")),
          executionTimeoutMs,
        );
      }),
    ]);
    response = result;
  } catch (error) {
    stopped = error instanceof DispatchBlocked;
    /* An ambiguous outcome must never release the claim. */
  } finally {
    clearTimeout(timer);
  }
  if (!response && !stopped && itemized(kind)) {
    // Leave the original version sealed. Even a transport timeout only
    // schedules a read. A crashed process already has the same lease.
    const result =
      (calls.total
        ? (calls.verified ?? 0) + "/" + calls.total + " threads verified. "
        : "") +
      "Outcome uncertain. I’ll check the connected app once without repeating the change.";
    await db.assistantTask.updateMany({
      where: {
        id: taskId,
        userId,
        state: "verifying",
        attempts: 1,
        version: task.version + 1,
      },
      data: { result },
    });
    return "uncertain";
  }
  if (response) {
    // A failed commit may have succeeded. Never translate that ambiguity to
    // a second provider call, or overwrite an acknowledgment with a failure.
    const verified = response.verified ?? kind === "respond_invite";
    if (!(await recordAnswer(action, reservation, { ...response, verified })))
      return "skipped";
  }
  return finishApproval(
    { id, kind, userId, taskId },
    1,
    response?.summary,
    false,
    calls,
    stopped,
  );
}

export async function recoverReceipt(
  taskId: string,
  userId: string,
  wake?: string,
) {
  const persisted = await db.$transaction(async (tx) => {
    if (wake && !(await lockWake(tx, taskId, userId, wake))) return;
    return readAnswer(tx, taskId, userId);
  });
  if (persisted)
    return finishApproval(
      { ...persisted, userId, taskId },
      1,
      !persisted.valid
        ? undefined
        : persisted.phase === "verified"
          ? "Verified with the provider."
          : "The provider acknowledged the request.",
    );
  const now = new Date();
  const claim = await db.$transaction(async (tx) => {
    if (wake && !(await lockWake(tx, taskId, userId, wake))) return;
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
    if (await readAnswer(tx, taskId, userId)) return;
    const item = await tx.pendingAction.findFirst({
      where: {
        taskId,
        userId,
        status: "executing",
        kind: { in: ["bulk_archive", "bulk_label", "snooze_thread"] },
      },
      select: { kind: true, id: true },
    });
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
      version: task.version + 1,
      requested,
      actionId: item?.id ?? marker?.id,
      // Leases from before receipt markers were Calendar-only.
      kind: item?.kind ?? marker?.kind ?? "create_event",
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
  const calls: Counters = { writes: 0, reads: 0 };
  // Recheck the original grant before each provider read, including
  // the metadata lookup after an exact Sent search. A rejoin is a new grant.
  const permitted = async () =>
    (await receiptAccess(userId, claim.workspace)) &&
    db.$transaction(async (tx) => {
      const current = await tx.pendingAction.findFirst({
        where: {
          id: action.id,
          userId,
          taskId,
          status: action.status,
          expiresAt: { gt: new Date() },
        },
      });
      return (
        !!current &&
        sameEffect(tx, current, claim.workspace, !itemized(action.kind))
      );
    });
  if (
    action.binding &&
    action.claimedAt &&
    (await permitted()) &&
    action.expiresAt &&
    action.expiresAt > new Date()
  ) {
    const draft =
      action.kind === "create_event"
        ? primaryBooking(action.draftPayload)
        : null;
    const verified = await inScope(
      {
        kind: "effect",
        root: taskId,
        version: claim.version,
        userId,
        workspace: claim.workspace,
        run: String(claim.attempt),
        step: action.id,
        account: action.binding,
      },
      async () =>
        action.kind === "bulk_archive" || action.kind === "bulk_label"
          ? reconcileBulk(
              userId,
              action.kind,
              action.draftPayload,
              action.id,
              action.binding!,
              new Date(
                Math.min(
                  action.expiresAt!.getTime(),
                  Date.now() + executionTimeoutMs,
                ),
              ),
              calls,
              permitted,
            ).catch(() => null)
          : action.kind === "snooze_thread"
            ? reconcileArchive(userId, action.id).catch(() => null)
            : action.kind === "send_email"
              ? await readSent(
                  userId,
                  action.id,
                  action.binding!,
                  action.draftPayload,
                  action.expiresAt!,
                  calls,
                  permitted,
                ).catch(() => null)
              : draft
                ? await readBooking(
                    userId,
                    action.id,
                    action.binding!,
                    draft,
                    permitted,
                  ).catch(() => null)
                : null,
    );
    if (
      verified &&
      action.expiresAt > new Date() &&
      (!itemized(action.kind) || (await permitted()))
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
  calls?: Counters,
  stopped = false,
) {
  const ok = confirmed !== undefined;
  const summary = stopped
    ? "Access changed before dispatch. Nothing was sent. Review a new draft."
    : (confirmed ??
      (requested && kind === "send_email"
        ? "Send still uncertain. Check Gmail Sent before trying again. No email was resent."
        : requested
          ? "Booking still uncertain. Check Google Calendar before trying again. No new invite was sent."
          : calls?.total
            ? (calls.verified ?? 0) +
              "/" +
              calls.total +
              " threads verified. " +
              uncertain
            : uncertain));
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
      data: {
        state,
        result: summary,
        leaseUntil: null,
        ...(stopped && { scope: {} }),
      },
    });
    if (!count) return false;
    if (attempt > 1 || !ok)
      await recordDisposition(
        tx,
        id,
        taskId,
        attempt,
        stopped
          ? "blocked"
          : ok
            ? "verified"
            : ["send_email", "create_event"].includes(kind)
              ? "uncertain"
              : "intervention",
      );
    await tx.pendingAction.update({
      where: {
        id,
        userId,
        taskId,
        status: requested ? "uncertain" : "executing",
      },
      data: {
        status: stopped ? "blocked" : ok ? "executed" : "uncertain",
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
              reason: stopped
                ? "blocked"
                : !ok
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
  if (stopped) return "blocked";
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
