import "server-only";
import { goalInput, zone } from "@/lib/goal";
import { nextReminder, routineLabel } from "@/lib/routine";
import { reminderStatusPrefix } from "@/lib/reminder-status";
import { db } from "@/server/db";
import type { TaskState } from "../../../generated/prisma";

type Snapshot = {
  state: TaskState;
  paused: boolean;
  expired: boolean;
  wakeAt: Date | null;
  timeZone: string;
  delivery: string | null;
  cadence: string | null;
  anchor: string | null;
  withinLimits: boolean | null;
};

function completed(delivery: string, hi: boolean) {
  const activity = hi
    ? "Reminder ka alert Activity mein save hai."
    : "This reminder ran. You can find the alert in Activity.";
  switch (delivery) {
    case "sent":
      return (
        activity +
        (hi ? " Linked chat par bheja gaya." : " Sent to your linked chat.")
      );
    case "summarized":
      return (
        activity +
        (hi
          ? " Summary mein sirf count bheja gaya."
          : " Included in a count-only summary.")
      );
    case "summary_queued":
      return (
        activity +
        (hi ? " Summary abhi queue mein hai." : " A summary is queued.")
      );
    case "queued":
      return (
        activity +
        (hi
          ? " Notification abhi queue mein hai."
          : " The notification is queued.")
      );
    case "skipped":
      return (
        activity +
        (hi
          ? " Notification nahi bheja gaya."
          : " The notification was skipped.")
      );
    case "in_app":
      return activity;
    default:
      return (
        activity +
        (hi
          ? " Notification ki delivery confirm nahi hui."
          : " Notification delivery is unconfirmed.")
      );
  }
}

// The worker also saves retry times in wakeAt. Both status views verify
// the next local occurrence, respecting future starts chosen in Automations.
export function matchesCalendarWake(
  cadence: Parameters<typeof nextReminder>[0],
  anchor: string,
  timeZone: string,
  wakeAt: Date,
  now: number,
) {
  const slot = nextReminder(
    cadence,
    anchor,
    timeZone,
    new Date(Math.max(now, Date.parse(anchor) - 1)),
  );
  return +slot === +wakeAt;
}

function describe(task: Snapshot, hi: boolean) {
  const parsed = goalInput.shape.cadence.safeParse(task.cadence ?? undefined);
  if (!parsed.success) return;
  const cadence = parsed.data;
  if (task.state === "completed") {
    if (!task.delivery) return;
    const receipt = completed(task.delivery, hi);
    if (!cadence) return receipt;
    return (
      receipt + (hi ? " Schedule khatam ho gaya." : " The schedule has ended.")
    );
  }
  if (task.state === "failed")
    return hi
      ? "Reminder fail ho gaya. Activity dekho."
      : "This reminder failed. Check Activity.";
  if (task.expired)
    return hi ? "Reminder expire ho gaya." : "This reminder expired.";
  if (task.state === "canceled")
    return hi ? "Reminder cancel ho chuka hai." : "This reminder is canceled.";
  if (task.paused)
    return hi ? "Reminder pause par hai." : "This reminder is paused.";
  if (task.state === "running" || task.state === "verifying")
    return hi
      ? "Reminder process ho raha hai. Delivery confirm nahi hui."
      : "This reminder is being processed. Delivery is unconfirmed.";
  if (task.state !== "waiting_for_event" || !task.wakeAt) return;
  const now = Date.now();
  if (task.wakeAt.getTime() <= now) {
    // An overdue routine may skip missed slots. Only the worker can say
    // which alert ran and save the next wake.
    if (cadence)
      return hi
        ? "Schedule ka check baaki hai. Agla alert abhi confirm nahi hua."
        : "A schedule check is due. The next alert is unconfirmed.";
    return hi
      ? "Reminder ka time ho gaya hai. Abhi process hona baaki hai."
      : "This reminder is due and waiting to run.";
  }
  if (!task.withinLimits || !zone.safeParse(task.timeZone).success) return;
  const date = task.wakeAt.toLocaleString("en-US", {
    timeZone: task.timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  });
  if (cadence) {
    const anchor = goalInput.shape.at.safeParse(task.anchor);
    if (
      !anchor.success ||
      !anchor.data ||
      !matchesCalendarWake(
        cadence,
        anchor.data,
        task.timeZone,
        task.wakeAt,
        now,
      )
    )
      return;
    const offset = new Intl.DateTimeFormat("en-US", {
      timeZone: task.timeZone,
      timeZoneName: "shortOffset",
    })
      .formatToParts(task.wakeAt)
      .find((p) => p.type === "timeZoneName")?.value;
    const when =
      date + " (" + task.timeZone + (offset ? ", " + offset : "") + ")";
    const label = routineLabel(cadence);
    const next = hi
      ? label + " · Agla alert " + when + " par hai."
      : label + " · Next alert on " + when + ".";
    return task.delivery ? next + "\n\n" + completed(task.delivery, hi) : next;
  }
  const when = date + " (" + task.timeZone + ")";
  return hi
    ? "Reminder active hai. Agla alert " + when + "."
    : "This reminder is scheduled for " + when + ".";
}

// The version may have changed on another device. Read the current state
// and the exact wake receipt together without loading goal or event text.
export async function reminderStatus(
  userId: string,
  conversationId: string,
  id: string,
  hi: boolean,
) {
  const [task] = await db.$queryRaw<Snapshot[]>`
    SELECT t.state::text, t.paused, t."wakeAt", t."timeZone", e.delivery,
      t.scope->>'cadence' AS cadence, t.scope->>'at' AS anchor,
      t."wakeAt" < t."expiresAt" AND t.attempts < t.budget AS "withinLimits",
      CASE WHEN t.state = 'canceled' THEN t.result IS NOT DISTINCT FROM 'Expired'
        ELSE t."expiresAt" <= ${new Date()}::timestamptz END AS expired
    FROM assistant_tasks t
    LEFT JOIN assistant_events e ON e."taskId" = t.id
      AND e.key = 'wake:' || t.attempts::text AND t.attempts > 0
      AND e.message = 'Reminder · ' || t.goal
    WHERE t.id = ${id} AND t.user_id = ${userId} AND t.conversation_id = ${conversationId}
      AND t.workspace IS NULL AND t.kind = 'reminder'
      AND t.scope->>'kind' = 'reminder' AND t.scope->>'source' = 'clock'
      AND NOT (t.scope ? 'everyHours')
      AND ((t.scope->>'stop' = 'first delivery' AND NOT (t.scope ? 'cadence'))
        OR (t.scope->>'stop' = 'expiry or check limit'
          AND jsonb_typeof(t.scope->'cadence') = 'string'
          AND jsonb_typeof(t.scope->'at') = 'string'))`;
  const answer = task && describe(task, hi);
  return answer && reminderStatusPrefix + answer;
}
