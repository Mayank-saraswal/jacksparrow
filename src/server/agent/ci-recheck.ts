import "server-only";
import { z } from "zod";
import { ciRecheckKind, developerPrefix } from "@/lib/developer-request";
import { db } from "@/server/db";
import type { AssistantTask, Prisma } from "../../../generated/prisma";
import { pullTag } from "./follow-up";
import type { Identity } from "./goals";
import type { readScheduledCi } from "./personal-reader";

type Chat = Identity & { conversationId: string };
const scope = z.strictObject({
  incomingId: z.string().min(1),
  cursor: z.string().startsWith(pullTag),
});
export const closeCiRecheck = {
  scope: {},
  wakeAt: null,
  leaseUntil: null,
  version: { increment: 1 },
};

// Serialize scheduling, cancellation and delivery in the originating chat.
// AssistantTask.conversationId has no foreign key and the chat can disappear.
async function lockChat(
  tx: Prisma.TransactionClient,
  userId: string,
  conversationId: string,
) {
  const [chat] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM chat_conversations WHERE id=${conversationId}
      AND user_id=${userId} AND workspace IS NULL AND title NOT LIKE 'channel:%'
    FOR UPDATE`;
  return chat;
}

async function activeCheck(
  tx: Prisma.TransactionClient,
  { userId, conversationId, workspace }: Chat,
) {
  if (workspace != null || !(await lockChat(tx, userId, conversationId))) return;
  // Lock the version too, so cancellation can follow a concurrent worker claim.
  const [task] = await tx.$queryRaw<{ id: string; version: number }[]>`
    SELECT id, version FROM assistant_tasks
    WHERE user_id=${userId} AND conversation_id=${conversationId}
      AND workspace IS NULL AND kind=${ciRecheckKind} AND "expiresAt" > ${new Date()}
      AND state IN ('waiting_for_event', 'running') FOR UPDATE`;
  return { task };
}

export function cannotScheduleCi(hi: boolean) {
  return hi
    ? "CI recheck schedule nahi hua. PR ke CI results phir se poochho."
    : "I couldn’t schedule that recheck. Ask for the PR’s CI results again.";
}

export async function scheduleCiRecheck(
  identity: Chat,
  incomingId: string,
  reply: { id: string; cursor: string },
  minutes: number,
  hi: boolean,
) {
  if (minutes !== 5) return cannotScheduleCi(hi);
  const { userId, conversationId, timeZone } = identity;
  return db.$transaction(async (tx) => {
    const chat = await activeCheck(tx, identity);
    if (!chat) return cannotScheduleCi(hi);
    if (chat.task)
      return hi
        ? "Is chat mein CI recheck pehle se scheduled hai."
        : "A CI recheck is already scheduled in this chat.";
    const { count } = await tx.chatMessage.updateMany({
      where: {
        id: reply.id,
        conversationId,
        role: "assistant",
        summaryAfterId: reply.cursor,
      },
      data: { summaryAfterId: null },
    });
    if (!count) return cannotScheduleCi(hi);
    const wakeAt = new Date(Date.now() + minutes * 60_000);
    await tx.assistantTask.create({
      data: {
        userId,
        conversationId,
        timeZone,
        kind: ciRecheckKind,
        goal: "CI recheck",
        state: "waiting_for_event",
        scope: { incomingId, cursor: reply.cursor },
        budget: 1,
        wakeAt,
        expiresAt: new Date(+wakeAt + 15 * 60_000),
      },
    });
    return hi
      ? "5 minute baad usi commit ka CI ek baar check karunga. Jawab sirf isi chat mein aayega. Rokne ke liye “CI recheck cancel karo” likho."
      : "I’ll check CI once in 5 minutes on the same commit and reply only in this chat. To stop it, say “Cancel CI recheck”.";
  });
}

export async function cancelCiRecheck(identity: Chat, hi: boolean) {
  return db.$transaction(async (tx) => {
    const task = (await activeCheck(tx, identity))?.task;
    if (!task)
      return hi
        ? "Is chat mein koi CI recheck active nahi hai."
        : "There’s no active CI recheck in this chat.";
    await tx.assistantTask.update({
      where: task,
      data: { ...closeCiRecheck, state: "canceled" },
    });
    await tx.assistantRun.updateMany({
      where: { taskId: task.id, endedAt: null },
      data: { state: "canceled", endedAt: new Date() },
    });
    return hi
      ? "Is chat ka CI recheck cancel kar diya."
      : "I canceled the CI recheck in this chat.";
  });
}

export async function runCiRecheck(
  task: AssistantTask,
  read: typeof readScheduledCi,
) {
  const { id, userId, conversationId, timeZone, version } = task;
  const running = (now = new Date()) => ({
    id,
    userId,
    conversationId,
    workspace: task.workspace,
    version,
    kind: ciRecheckKind,
    state: "running" as const,
    paused: false,
    leaseUntil: { gt: now },
    expiresAt: { gt: now },
  });
  const chat = conversationId && task.workspace === null && {
    id: conversationId,
    userId,
    workspace: null,
    title: { not: { startsWith: "channel:" } },
  };
  const saved = scope.safeParse(task.scope).data;
  let message: string | undefined;
  // A reclaimed lease may already have spent the only authorized read.
  if (
    chat &&
    saved &&
    task.attempts === 1 &&
    task.budget === 1 &&
    (await db.chatConversation.findFirst({
      where: { ...chat, user: { tasks: { some: running() } } },
      select: { id: true },
    }))
  )
    message = await read(
      { userId, conversationId: chat.id, workspace: null, timeZone },
      saved.incomingId,
      saved.cursor,
    ).catch(() => undefined);

  // Generic settlement would copy the message to Activity and linked channels.
  return db.$transaction(async (tx) => {
    const state =
      chat && message && (await lockChat(tx, userId, chat.id))
        ? "completed"
        : "failed";
    const { count } = await tx.assistantTask.updateMany({
      where: running(),
      data: { ...closeCiRecheck, state },
    });
    if (!count) return 0;
    await tx.assistantRun.updateMany({
      where: { taskId: id, attempt: task.attempts, endedAt: null },
      data: { state, endedAt: new Date() },
    });
    if (state === "completed" && chat && message)
      await tx.chatConversation.update({
        where: chat,
        data: {
          updatedAt: new Date(),
          messages: {
            create: { role: "assistant", content: developerPrefix + message },
          },
        },
      });
    return 1;
  });
}
