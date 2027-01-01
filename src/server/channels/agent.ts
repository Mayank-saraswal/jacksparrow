import { adapter, currentScope, inScope } from "@/server/scale/scope";
import { randomUUID } from "node:crypto";
import "server-only";
import type { Fence } from "@/server/scale/intent";
import type { TelegramAdmission } from "./telegram-proof";
import { turn } from "@/server/agent/runtime";
import { db } from "@/server/db";
export interface ResolveResult {
  userId: string | null;
  justLinked: boolean;
  linkId?: string;
}

/**
 * Maps an inbound chat to a user. If unlinked, tries to interpret the message as
 * a one-time link code (`/link CODE` on Telegram, or just the code on WhatsApp).
 */
export async function resolveOrLink(
  channel: string,
  externalChatId: string,
  text: string,
  allowLink = true,
): Promise<ResolveResult> {
  const link = await db.channelLink.findUnique({
    where: { channel_externalChatId: { channel, externalChatId } },
  });
  if (link) return { userId: link.userId, justLinked: false, linkId: link.id };

  if (!allowLink) return { userId: null, justLinked: false };
  const code = text
    .replace(/^\/(link|start)\s+/i, "")
    .trim()
    .toUpperCase();
  if (code.length >= 4 && code.length <= 12) {
    const lc = await db.linkCode.findUnique({ where: { code } });
    if (lc?.channel === channel && lc.expiresAt > new Date()) {
      const linked = await db.$transaction(async (tx) => {
        const claim = await tx.linkCode.deleteMany({
          where: { id: lc.id, channel, expiresAt: { gt: new Date() } },
        });
        if (!claim.count) return false;
        await tx.channelLink.create({
          data: { userId: lc.userId, channel, externalChatId },
        });
        return true;
      });
      if (!linked) return { userId: null, justLinked: false };
      return { userId: lc.userId, justLinked: true };
    }
  }
  return { userId: null, justLinked: false };
}

export async function runChannelAgent(
  userId: string,
  channel: string,
  text: string,
  channelLinkId?: string,
  telegram?: TelegramAdmission,
  conversationId?: string,
  linkedFence?: Fence,
) {
  const active = currentScope();
  const owner = { userId, workspace: null };
  if (
    linkedFence &&
    active &&
    (active.kind !== "turn" ||
      active.root !== linkedFence.id ||
      active.version !== linkedFence.version)
  )
    throw Error("Linked turn changed");
  const invoke = () =>
    turn({
      userId,
      channel,
      channelLinkId,
      linkedFence,
      conversationId,
      telegram,
      text: text.slice(0, 16000),
    });
  // A detached, already claimed turn must still use its original budget and
  // lease. Unkeyed compatibility calls have no durable turn to resume.
  const result =
    linkedFence && !active
      ? await inScope(
          {
            ...owner,
            kind: "turn",
            root: linkedFence.id,
            version: linkedFence.version,
            signal: linkedFence.signal,
          },
          invoke,
        )
      : await adapter(owner, active?.root ?? randomUUID(), invoke);
  const answer = await result.response.text();
  const pending = await db.pendingAction.findMany({
    where: { userId, channel, status: "pending", id: { in: result.drafts } },
  });
  return {
    selection: "selection" in result ? result.selection : undefined,
    text:
      answer ||
      (pending.length
        ? "Review your draft below."
        : "I couldn’t confirm a result."),
    pending,
  };
}
