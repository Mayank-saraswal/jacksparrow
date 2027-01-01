import "server-only";
import { db } from "@/server/db";
import { question } from "@/server/agent/permission";
import { sendPreview } from "./telegram";
import { telegramIds, type TelegramAdmission } from "./telegram-proof";

// Keep transport receipts server-side. Receipt loss or an intervening turn
// leaves the visible question inert, even if Telegram delivered the text.
export async function deliverReview(
  userId: string,
  externalChatId: string,
  telegram: TelegramAdmission,
  ids?: string[],
) {
  const { conversationId, incoming } = telegramIds(userId, telegram);
  const ask = await question(
    { userId, conversationId, workspace: null, telegram },
    incoming,
    ids,
  );
  if (!ask.cursor || ask.text.length > 4096) return false;
  const link = {
    id: telegram.linkId,
    userId,
    externalChatId,
    channel: "telegram",
  };
  if (!(await db.channelLink.findFirst({ where: link })))
    throw Error("Link no longer active");
  const receipt = await sendPreview(externalChatId, telegram.linkId, ask.text);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM chat_conversations WHERE id=${conversationId} FOR UPDATE`;
    const [last, request] = await tx.chatMessage.findMany({
      where: { conversationId, conversation: { userId, workspace: null } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 2,
    });
    if (
      last?.role !== "assistant" ||
      request?.id !== incoming ||
      !(await tx.channelLink.findFirst({ where: link }))
    )
      throw Error("Preview no longer current");
    await tx.chatMessage.update({
      where: { id: last.id },
      data: {
        content: ask.text,
        summaryAfterId: "telegram/" + receipt + "/" + ask.cursor,
      },
    });
    return true;
  });
}
