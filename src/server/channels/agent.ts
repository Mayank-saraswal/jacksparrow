import "server-only";
import { turn } from "@/server/agent/runtime";
import { db } from "@/server/db";
export interface ResolveResult {
  userId: string | null;
  justLinked: boolean;
}

/**
 * Maps an inbound chat to a user. If unlinked, tries to interpret the message as
 * a one-time link code (`/link CODE` on Telegram, or just the code on WhatsApp).
 */
export async function resolveOrLink(
  channel: string,
  externalChatId: string,
  text: string,
): Promise<ResolveResult> {
  const link = await db.channelLink.findUnique({
    where: { channel_externalChatId: { channel, externalChatId } },
  });
  if (link) return { userId: link.userId, justLinked: false };

  const code = text
    .replace(/^\/(link|start)\s+/i, "")
    .trim()
    .toUpperCase();
  if (code.length >= 4 && code.length <= 12) {
    const lc = await db.linkCode.findUnique({ where: { code } });
    if (lc?.channel === channel && lc.expiresAt > new Date()) {
      await db.channelLink.upsert({
        where: { channel_externalChatId: { channel, externalChatId } },
        create: { userId: lc.userId, channel, externalChatId },
        update: { userId: lc.userId },
      });
      await db.linkCode.delete({ where: { id: lc.id } }).catch(() => undefined);
      return { userId: lc.userId, justLinked: true };
    }
  }
  return { userId: null, justLinked: false };
}

export async function runChannelAgent(
  userId: string,
  channel: string,
  text: string,
) {
  const result = await turn({ userId, channel, text: text.slice(0, 16000) });
  const answer = await result.response.text();
  const pending = await db.pendingAction.findMany({
    where: { userId, channel, status: "pending", id: { in: result.drafts } },
  });
  return {
    text:
      answer ||
      (pending.length
        ? "Review your draft below."
        : "I couldn’t confirm a result."),
    pending,
  };
}
