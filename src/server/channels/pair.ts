import "server-only";
import { db } from "@/server/db";
import { sendChannelText } from "./dispatch";

// This is the entire inbound capability of a notification destination.
// No free-form text, link code or remote message is handed to a job.
export async function pairNotifications(
  channel: "telegram" | "whatsapp",
  externalChatId: string,
  text: string,
  timestamp: number,
) {
  const code = (
    channel === "telegram"
      ? /^\/(?:link|start) ([A-HJ-NP-Z2-9]{6})$/i
      : /^([A-HJ-NP-Z2-9]{6})$/i
  )
    .exec(text)?.[1]
    ?.toUpperCase();
  if (!code || !Number.isSafeInteger(timestamp)) return;
  const now = new Date();
  const seconds = Math.floor(now.getTime() / 1000);
  if (timestamp > seconds + 30 || timestamp < seconds - 600) return;
  const linked = await db.$transaction(async (tx) => {
    const ticket = await tx.linkCode.findUnique({ where: { code } });
    if (
      ticket?.channel !== channel ||
      ticket.expiresAt <= now ||
      timestamp < Math.floor(ticket.createdAt.getTime() / 1000)
    )
      return;
    const current = await tx.channelLink.findUnique({
      where: { channel_externalChatId: { channel, externalChatId } },
    });
    if (current) return;
    // A duplicate delivery, concurrent unlink or replaced code loses the claim.
    const claim = await tx.linkCode.deleteMany({
      where: { id: ticket.id, channel, code, expiresAt: { gt: new Date() } },
    });
    if (!claim.count) return;
    const result = await tx.channelLink.createMany({
      data: [{ userId: ticket.userId, channel, externalChatId }],
      skipDuplicates: true,
    });
    return result.count === 1;
  });
  if (linked) {
    // Best-effort setup acknowledgment only. Linking does not opt into alerts.
    await sendChannelText(
      channel,
      externalChatId,
      "Connected for notifications. Choose alerts in Hedwigs Settings. Open Hedwigs to chat or review actions.",
    ).catch(() => undefined);
  }
}
