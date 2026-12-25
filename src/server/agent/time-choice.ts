import "server-only";
import { meridianReply } from "@/lib/reminder-time";
import { confirmedReminder } from "./follow-up";
import { z } from "zod";
import { db } from "@/server/db";
import { day, type Identity } from "./goals";

const optionsSchema = z.object({
  am: z.string().datetime(),
  pm: z.string().datetime(),
});
function pending(identity: Identity) {
  return {
    userId: identity.userId,
    workspace: identity.workspace ?? null,
    conversationId: identity.conversationId,
    kind: "reminder",
    state: "waiting_for_event" as const,
    wakeAt: null,
    paused: false,
  };
}
export function confirmation(at: Date, timeZone: string) {
  return (
    "Reminder set for " +
    at.toLocaleString("en-US", {
      timeZone,
      dateStyle: "medium",
      timeStyle: "short",
    }) +
    " (" +
    timeZone +
    ")."
  );
}
export async function askMeridian(
  identity: Identity,
  goal: string,
  options: z.infer<typeof optionsSchema>,
) {
  if (!identity.conversationId) throw Error("Missing conversation");
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${identity.userId} FOR UPDATE`;
    await tx.assistantTask.updateMany({
      where: pending(identity),
      data: { state: "canceled", version: { increment: 1 } },
    });
    await tx.assistantTask.create({
      data: {
        ...identity,
        kind: "reminder",
        goal,
        state: "waiting_for_event",
        expiresAt: new Date(Date.now() + 900000),
        scope: {
          source: "Choose AM or PM in chat",
          options,
          stop: "reply or 15 minutes",
        },
      },
    });
  });
  const local = new Date(options.am).toLocaleTimeString("en-US", {
    timeZone: identity.timeZone,
    hour: "numeric",
    minute: "2-digit",
  });
  return (
    "Did you mean " +
    local +
    " or " +
    local.replace("AM", "PM") +
    " (" +
    identity.timeZone +
    ")? Reply AM or PM in this chat within 15 minutes."
  );
}
export async function chooseMeridian(identity: Identity, text: string) {
  const answer = meridianReply(text);
  if (!answer || !identity.conversationId) return;
  const where = { ...pending(identity), expiresAt: { gt: new Date() } };
  const task = await db.assistantTask.findFirst({ where });
  if (!task)
    return "There isn’t a pending time question here. Please repeat the reminder with its time.";
  const { options } = z.object({ options: optionsSchema }).parse(task.scope);
  const at = new Date(options[answer]);
  if (at.getTime() <= Date.now())
    return "That time has passed. Please give a future reminder time.";
  const { count } = await db.assistantTask.updateMany({
    where: {
      ...where,
      id: task.id,
      version: task.version,
      expiresAt: { gt: new Date() },
    },
    data: {
      wakeAt: at,
      expiresAt: new Date(Date.now() + 366 * day),
      version: { increment: 1 },
      scope: {
        source: "clock",
        kind: "reminder",
        goal: task.goal,
        at: at.toISOString(),
        stop: "first delivery",
      },
    },
  });
  return count
    ? confirmedReminder(confirmation(at, task.timeZone), {
        id: task.id,
        version: task.version + 1,
      })
    : "That reminder has changed. Check Activity.";
}
