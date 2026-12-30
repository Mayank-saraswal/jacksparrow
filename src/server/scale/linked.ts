import { admission, telegramIds } from "@/server/channels/telegram-proof";
import { deliverReview } from "@/server/channels/telegram-review";
import { inngest } from "@/inngest/client";
import { db } from "@/server/db";
import { env } from "@/env";
import { assertEvidence } from "@/server/memory/recall";
import { resolveOrLink, runChannelAgent } from "@/server/channels/agent";
import { sendChannelText } from "@/server/channels/dispatch";
const handoff = () =>
  "I can’t verify permission from this channel. Review in Hedwigs Activity and request a new draft in private chat. " +
  env.APP_URL +
  "/activity";

import { admit, checkpoint, hash, type Intent, type Fence } from "./intent";
import { z } from "zod";
const incoming = z
  .object({
    channel: z.enum(["telegram", "whatsapp"]),
    text: z.string().min(1).max(16000),
    externalChatId: z.string().min(1),
    telegram: z.unknown().optional(),
  })
  .strict();
export async function queueLinked(
  data: z.infer<typeof incoming>,
  externalId: string,
) {
  const { channel, text, externalChatId } = incoming.parse(data);
  const link = await db.channelLink.findUnique({
    where: { channel_externalChatId: { channel, externalChatId } },
  });
  if (!link) {
    // A link code must never appear in workflow event history.
    await handleLinked({ ...data, unlinked: true });
    return;
  }
  const verified =
    channel === "telegram"
      ? admission(data.telegram, externalChatId, text)
      : undefined;
  if (channel === "telegram" && verified?.linkId !== link.id) return;
  const conv = verified
    ? telegramIds(link.userId, verified).conversationId
    : "wa-" + hash(link.userId, link.id);
  const id =
    channel + "-" + hash(externalChatId, verified?.messageId ?? externalId);
  const accepted = await admit(
    { userId: link.userId, workspace: null },
    id,
    { text },
    conv,
    { channel, linkId: link.id, envelope: data },
  );
  if (accepted.fresh)
    await inngest
      .send({
        name: "channel/message.received",
        id,
        data: { turnId: id, userId: link.userId, channel },
      })
      .catch(() => undefined);
}
export async function runLinked(task: Intent, fence: Fence) {
  const data = incoming.parse(task.input);
  await checkpoint(fence, "executing");
  const result = await handleLinked(data, { task, fence });
  if ("skipped" in result) throw Error("Link no longer current");
  await checkpoint(fence, "complete");
  return result;
}
export async function handleLinked(
  data: unknown,
  bound?: { task: Intent; fence: Fence },
) {
  const {
    channel,
    externalChatId,
    text,
    telegram: raw,
  } = data as {
    channel: string;
    externalChatId: string;
    text: string;
    telegram?: unknown;
  };

  const telegram =
    channel === "telegram" && raw
      ? admission(raw, externalChatId, text)
      : undefined;
  if (raw && !telegram) return { skipped: true };
  if (
    telegram &&
    !(await db.channelLink.findFirst({
      where: { id: telegram.linkId, channel, externalChatId },
    }))
  )
    return { skipped: true };
  // Never reinterpret queued text as a pairing code if the link was
  // revoked between the claim and this second identity check.
  const resolved = await resolveOrLink(channel, externalChatId, text, !bound);

  if (
    !bound &&
    resolved.userId &&
    !resolved.justLinked &&
    (data as { unlinked?: boolean }).unlinked
  )
    return { skipped: true };
  if (
    bound &&
    (resolved.userId !== bound.task.owner_id ||
      resolved.linkId !== bound.task.link_id)
  )
    return { skipped: true };
  if (!resolved.userId) {
    await sendChannelText(
      channel,
      externalChatId,
      "Link this chat first: open Hedwigs → Settings → Connect, then send me the code (Telegram: /link CODE).",
    );
    return { needsLink: true };
  }

  if (resolved.justLinked) {
    await sendChannelText(
      channel,
      externalChatId,
      "✅ Connected! Ask me to triage email, draft replies, or schedule events.",
    );
    return { linked: true };
  }

  const userId = resolved.userId;
  if (raw === null || (telegram && resolved.linkId !== telegram.linkId))
    return { skipped: true };
  if (telegram) {
    const { incoming } = telegramIds(userId, telegram);
    if (
      await db.chatMessage.findUnique({
        where: { id: incoming },
        select: { id: true },
      })
    )
      return { skipped: true };
  }
  const agent = await runChannelAgent(
    userId,
    channel,
    text,
    resolved.linkId,
    telegram,
    channel === "whatsapp"
      ? (bound?.task.conversation ?? undefined)
      : undefined,
    bound?.fence,
  ).catch(async (error: unknown) => {
    if (
      telegram &&
      (await db.chatMessage.findUnique({
        where: { id: telegramIds(userId, telegram).incoming },
        select: { id: true },
      }))
    ) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "P2002"
      )
        return;
      // An accepted turn might already have staged a proposal. Never rerun it.
      if (
        await db.channelLink.findFirst({
          where: { id: telegram.linkId, userId, channel, externalChatId },
        })
      ) {
        await sendChannelText(
          channel,
          externalChatId,
          "I couldn’t verify the outcome. Check Hedwigs Activity before trying again.",
        );
      }
      return;
    }
    throw error;
  });
  if (!agent) return { skipped: true };
  await assertEvidence(db, agent.selection);
  if (bound) await checkpoint(bound.fence, "delivery");
  if (telegram) {
    if (
      !(await db.channelLink.findFirst({
        where: { id: telegram.linkId, userId, channel, externalChatId },
      }))
    )
      return { skipped: true };
    const refresh = !telegram.unsafe && /^review draft$/i.test(text);
    if (agent.pending.length || refresh) {
      const sent = await deliverReview(
        userId,
        externalChatId,
        telegram,
        refresh ? undefined : agent.pending.map((p) => p.id),
      ).catch(() => false);
      if (!sent) await sendChannelText(channel, externalChatId, handoff());
      return { replied: true, review: sent };
    }
  }

  if (agent.text) {
    await assertEvidence(db, agent.selection);
    await sendChannelText(channel, externalChatId, agent.text);
  }
  if (agent.pending.length)
    await sendChannelText(channel, externalChatId, handoff());
  return { replied: true, pending: agent.pending.length };
}
