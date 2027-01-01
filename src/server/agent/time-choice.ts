import "server-only";
import { meridianReply } from "@/lib/reminder-time";
import { confirmedReminder, previousReply } from "./follow-up";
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
  direct = false,
) {
  if (!identity.conversationId) throw Error("Missing conversation");
  const question = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${identity.userId} FOR UPDATE`;
    await tx.assistantTask.updateMany({
      where: pending(identity),
      data: { state: "canceled", version: { increment: 1 } },
    });
    return tx.assistantTask.create({
      data: {
        ...identity,
        kind: "reminder",
        goal,
        state: "waiting_for_event",
        expiresAt: new Date(Date.now() + 900000),
        scope: {
          source: "Choose AM or PM in chat",
          options,
          ...(direct && { direct: true }),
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
  const text =
    "Did you mean " +
    local +
    " or " +
    local.replace("AM", "PM") +
    " (" +
    identity.timeZone +
    ")? Reply AM or PM in this chat within 15 minutes.";
  return { text, cursor: choiceCursor(question) };
}
function choiceCursor(t: { id: string; version: number }) {
  return "clock-question:v1:" + t.id + ":" + t.version;
}
export async function chooseMeridian(
  identity: Identity,
  text: string,
  incomingId: string,
  personal: boolean,
) {
  const explicit =
    /^(\d{1,2})(?::(\d{2}))? *(am|pm)(?: confirmed| pakka)?[.!]?$/i.exec(text);
  const answer = meridianReply(explicit?.[3] ?? text);
  if (!answer || !identity.conversationId) return;
  const where = { ...pending(identity), expiresAt: { gt: new Date() } };
  const [task, other] = await db.assistantTask.findMany({ where, take: 2 });
  if (!task)
    return "There isn’t a pending time question here. Please repeat the reminder with its time.";
  const { options, direct } = z
    .object({ options: optionsSchema, direct: z.boolean().optional() })
    .parse(task.scope);
  if (other || task.timeZone !== identity.timeZone || task.version !== 0)
    return "That time question changed. Repeat the reminder with the full time.";
  if (explicit || direct) {
    const previous =
      personal &&
      (await previousReply(
        db,
        identity.userId,
        identity.conversationId,
        incomingId,
      ));
    if (!previous || previous.expired || previous.cursor !== choiceCursor(task))
      return "I couldn’t match that reply to the last time question. Please repeat the reminder.";
  }
  const at = new Date(options[answer]);
  if (explicit) {
    const wall = at.toLocaleTimeString("en-US", {
      timeZone: task.timeZone,
      hour: "numeric",
      minute: "2-digit",
    });
    if (
      wall !==
      Number(explicit[1]) +
        ":" +
        (explicit[2] ?? "00") +
        " " +
        answer.toUpperCase()
    )
      return "That doesn’t match the time I asked about. Repeat the reminder with the full time.";
  }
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
