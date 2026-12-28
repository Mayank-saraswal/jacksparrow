import "server-only";
import { z } from "zod";
import type { ReminderStatusRequest } from "@/lib/reminder-status";
import { reminderStatus } from "./reminder-status";
import type { CancelReminderRequest } from "@/lib/cancel-reminder";
import { moveTime, type MoveRequest } from "@/lib/move-reminder";
import { db } from "@/server/db";
import { previousReply, reminderTag } from "./follow-up";
import type { Identity } from "./goals";
import { quietPrefix, summaryReminderPrefix } from "./quiet-hours";

const binding = z.object({
  id: z.string().min(1),
  version: z.number().int().nonnegative(),
  until: z.number().int(),
  phase: z.enum(["clarifying", "moved", "canceled", "status"]).optional(),
  options: z
    .object({
      am: z.string().datetime(),
      pm: z.string().datetime(),
      hinglish: z.boolean(),
    })
    .optional(),
});

function readBinding(cursor?: string | null) {
  if (!cursor?.startsWith(reminderTag)) return;
  try {
    return binding.parse(JSON.parse(cursor.slice(reminderTag.length)));
  } catch {
    return;
  }
}

export async function changeConfirmedReminder(
  { userId, conversationId, workspace }: Identity,
  incomingId: string,
  request:
    | MoveRequest
    | CancelReminderRequest
    | ReminderStatusRequest
    | undefined,
  choice: "am" | "pm" | undefined,
) {
  if (!conversationId || workspace || (!request && !choice)) return;
  const previous = await previousReply(
    db,
    userId,
    conversationId,
    incomingId,
    request?.action,
  );
  const ref = readBinding(previous?.cursor);
  if (!request && !ref) return; // A separate new reminder may be waiting for AM/PM.
  const hi = request?.hinglish ?? ref?.options?.hinglish;
  const stale = hi
    ? "Ye reminder verify nahi ho paya. Activity mein check karo."
    : "I couldn’t verify that reminder. Check Activity for its current status.";
  if (!ref || !previous?.cursor) return stale;
  const now = new Date();
  if (previous.expired || ref.until <= now.getTime())
    return hi
      ? "15 minute ho gaye. Activity mein reminder dekho."
      : "The 15-minute window expired. Check Activity for this reminder.";

  const { id, version, until, phase } = ref;
  if (request?.action === "status") {
    const text = await reminderStatus(
      userId,
      conversationId,
      id,
      request.hinglish,
    );
    if (!text) return stale;
    // Never refresh the version or expiry. A status question interrupts
    // an unresolved AM/PM choice, so a later bare "PM" cannot move it.
    const cursor =
      phase === "clarifying"
        ? reminderTag + JSON.stringify({ id, version, until, phase: "status" })
        : previous.cursor;
    return { text, cursor };
  }
  if (phase === "status") return stale;
  const privateTask = id.startsWith(summaryReminderPrefix);
  const prefix = privateTask ? quietPrefix : "";
  const target = {
    id,
    version,
    userId,
    conversationId,
    workspace: null,
    kind: "reminder",
  };
  // After a move, only cancellation is available. A cancellation receipt
  // authorizes a read of the saved result, never another state transition.
  if (
    (phase === "moved" || phase === "canceled") &&
    request?.action !== "cancel"
  )
    return stale;
  if (phase === "canceled") {
    const saved = await db.assistantTask.findFirst({
      where: { ...target, state: "canceled" },
      select: { id: true },
    });
    if (!saved) return stale;
    return {
      text:
        prefix +
        (hi
          ? "Ye reminder pehle hi cancel ho chuka hai."
          : "That reminder is already canceled."),
      cursor: previous.cursor,
    };
  }
  const where = {
    ...target,
    state: "waiting_for_event" as const,
    paused: false,
    attempts: 0,
    leaseUntil: null,
    wakeAt: { gt: now },
    expiresAt: { gt: now },
  };
  const task = await db.assistantTask.findFirst({
    where,
    select: { scope: true, wakeAt: true, timeZone: true, expiresAt: true },
  });
  if (!task?.wakeAt) return stale;
  const scope = task.scope;
  if (
    !scope ||
    typeof scope !== "object" ||
    Array.isArray(scope) ||
    scope.kind !== "reminder" ||
    scope.source !== "clock" ||
    scope.cadence ||
    scope.everyHours ||
    scope.stop !== "first delivery"
  )
    return stale;
  function receipt(text: string, phase: "moved" | "canceled") {
    return {
      text: prefix + text,
      cursor:
        reminderTag +
        JSON.stringify({ id, version: version + 1, until, phase }),
    };
  }
  // Follow-up questions keep the original deadline and version. The old
  // reminder stays live until an unambiguous change wins the update.
  function retry(text: string, options?: z.infer<typeof binding>["options"]) {
    return {
      text: prefix + text,
      cursor:
        reminderTag +
        JSON.stringify({ id, version, until, phase: "clarifying", options }),
    };
  }
  const zone = task.timeZone;
  const format = (at: Date) =>
    at.toLocaleString("en-US", {
      timeZone: zone,
      dateStyle: "medium",
      timeStyle: "short",
    }) +
    " (" +
    zone +
    ")";
  if (request?.action === "cancel") {
    if (phase === "clarifying" || ref.options)
      return hi
        ? "Time nahi badla. Reminder cancel karne ke liye Activity kholo."
        : "The original time is still active. To cancel the reminder, open Activity.";
    const checkedAt = new Date();
    if (checkedAt.getTime() >= until) return stale;
    // Only an unclaimed one-shot can be canceled here. A worker that
    // already claimed it owns a different version and may be delivering.
    const { count } = await db.assistantTask.updateMany({
      where: {
        ...where,
        wakeAt: { equals: task.wakeAt, gt: checkedAt },
        expiresAt: { gt: checkedAt },
      },
      data: { state: "canceled", version: { increment: 1 } },
    });
    if (!count) return stale;
    const when = format(task.wakeAt);
    return receipt(
      hi
        ? when + " wala reminder cancel kar diya."
        : "Canceled the reminder for " + when + ".",
      "canceled",
    );
  }
  const result = request
    ? moveTime(request, task.wakeAt, zone, now)
    : choice && ref.options
      ? { at: new Date(ref.options[choice]) }
      : undefined;
  if (result && "options" in result) {
    const am = format(new Date(result.options.am));
    const pm = format(new Date(result.options.pm));
    return retry(
      hi
        ? am + " ya " + pm + "? AM ya PM likho. Abhi time nahi badla."
        : am +
            " or " +
            pm +
            "? Reply AM or PM. The original time is still active.",
      { ...result.options, hinglish: !!hi },
    );
  }
  if (result && "question" in result) {
    if (!hi) return retry("Time unchanged. " + result.question);
    if (request?.shiftMinutes !== undefined)
      return retry("Time nahi badla. " + result.question);
  }
  if (
    !result ||
    !("at" in result) ||
    result.at <= now ||
    result.at >= task.expiresAt
  )
    return retry(
      hi
        ? "Time nahi badla. Kaunsa din aur time rakhu? Jaise “Wahi reminder kal shaam 6 baje kar do”."
        : "Time unchanged. Give a valid future time before expiry, like “Move that reminder to tomorrow at 6 PM”.",
    );
  const at = result.at;
  if (at.getTime() === task.wakeAt.getTime())
    return retry(
      hi
        ? "Reminder pehle se " + format(at) + " par hai."
        : "Already scheduled for " + format(at) + ".",
    );

  const checkedAt = new Date();
  if (checkedAt.getTime() >= ref.until || at <= checkedAt) return stale;
  const { count } = await db.assistantTask.updateMany({
    where: {
      ...where,
      wakeAt: { equals: task.wakeAt, gt: checkedAt },
      expiresAt: { gt: at },
    },
    data: {
      wakeAt: at,
      version: { increment: 1 },
      scope: { ...scope, at: at.toISOString() },
    },
  });
  if (!count) return stale;
  // A relative shift can land in either occurrence of a repeated local hour.
  const when =
    request?.shiftMinutes === undefined
      ? format(at)
      : at.toLocaleString("en-US", {
          timeZone: zone,
          year: "numeric",
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
          timeZoneName: "shortOffset",
        }) +
        " (" +
        zone +
        ")";
  const moved = hi
    ? "Reminder ka naya time " + when + " hai."
    : "Reminder moved to " + when + ".";
  return receipt(
    moved +
      (privateTask
        ? hi
          ? " Sirf Activity aur is chat mein."
          : " In Activity and this chat only."
        : ""),
    "moved",
  );
}
