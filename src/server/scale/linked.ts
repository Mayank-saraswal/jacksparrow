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
  z.string().trim().min(1).max(512).parse(externalId);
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
    {
      channel,
      linkId: link.id,
      envelope: data,
      original:
        verified?.target && !verified.unsafe
          ? {
              ...verified.target,
              key: "telegram-" + hash(externalChatId, verified.target.id),
            }
          : undefined,
    },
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
  await checkpoint(fence, "active");
  const result = await handleLinked(data, { task, fence });
  if ("skipped" in result) throw Error("Link no longer current");
  await checkpoint(fence, "complete");
  return result;
}
const ready = z
  .object({
    delivery: z
      .object({
        answer: z.string(),
        digest: z.string(),
        pending: z.array(z.string()).max(10),
        selection: z
          .object({
            id: z.string(),
            remote: z.boolean(),
            on: z.iso.date().optional(),
            match: z.string().regex(/^[a-f0-9]{64}$/).optional(),
            stamp: z.string().regex(/^[a-f0-9]{64}$/).optional(),
            transcriptOnly: z.boolean().optional(),
            refs: z
              .array(z.object({ id: z.string(), version: z.number().int() }))
              .max(32),
            space: z
              .object({
                userId: z.string(),
                workspace: z.null(),
                conversationId: z.string().optional(),
                channel: z.string(),
                link: z.string(),
              })
              .strict(),
          })
          .optional(),
      })
      .strict(),
  })
  .strict();

// A fresh attempt and a restarted worker deliver the same committed message.
// Only identifiers and the digest, never the draft or answer, are in progress.
async function prepared(task: Intent) {
  const { delivery: d } = ready.parse(task.progress);
  if (
    !task.conversation ||
    d.answer !== "out-" + task.id ||
    (d.selection &&
      (d.selection.space.userId !== task.owner_id ||
        d.selection.space.channel !== task.channel ||
        d.selection.space.link !== task.link_id ||
        (d.selection.space.conversationId &&
          d.selection.space.conversationId !== task.conversation)))
  )
    throw Error("Delivery changed");
  const answer = await db.chatMessage.findFirstOrThrow({
    where: {
      id: d.answer,
      role: "assistant",
      conversationId: task.conversation,
      conversation: {
        userId: task.owner_id,
        workspace: null,
        title: "channel:" + task.channel,
      },
    },
  });
  if (hash(answer.content) !== d.digest) throw Error("Answer changed");
  const pending = d.pending.length
    ? await db.pendingAction.findMany({
        where: {
          id: { in: d.pending },
          userId: task.owner_id,
          channel: task.channel,
          conversationId: task.conversation,
          status: "pending",
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      })
    : [];
  if (pending.length !== d.pending.length)
    throw Error("Pending action changed");
  return { selection: d.selection, text: answer.content, pending };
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

  if (!bound && !(data as { unlinked?: boolean }).unlinked)
    return { skipped: true };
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
  if (telegram && !bound?.task.progress) {
    const { incoming } = telegramIds(userId, telegram);
    if (
      await db.chatMessage.findUnique({
        where: { id: incoming },
        select: { id: true },
      })
    )
      return { skipped: true };
  }
  if (!bound) return { skipped: true };
  if (
    bound.task.channel !== channel ||
    !bound.task.conversation ||
    !(await db.chatConversation.findFirst({
      where: {
        id: bound.task.conversation,
        userId,
        workspace: null,
        title: "channel:" + channel,
      },
      select: { id: true },
    }))
  )
    return { skipped: true };
  if (!bound.task.progress) {
    await runChannelAgent(
      userId,
      channel,
      text,
      resolved.linkId,
      telegram,
      channel === "whatsapp"
        ? (bound.task.conversation ?? undefined)
        : undefined,
      bound.fence,
    );
    const [saved] = await db.$queryRaw<
      { progress: unknown }[]
    >`SELECT progress FROM assistant_intents
      WHERE id=${bound.task.id} AND version=${bound.fence.version} AND state='running'`;
    if (!saved) throw Error("Delivery unavailable");
    bound.task.progress = saved.progress;
  }
  const agent = await prepared(bound.task);
  await assertEvidence(db, agent.selection);
  if (
    !(await db.channelLink.findFirst({
      where: { id: bound.task.link_id!, userId, channel, externalChatId },
    }))
  )
    return { skipped: true };
  await checkpoint(bound.fence, "delivery");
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
      );
      if (!sent) await sendChannelText(channel, externalChatId, handoff());
      return { replied: true, review: sent };
    }
  }

  if (agent.text) {
    await assertEvidence(db, agent.selection);
    await sendChannelText(
      channel,
      externalChatId,
      agent.pending.length ? handoff() : agent.text,
    );
  }
  return { replied: true, pending: agent.pending.length };
}
