import { admission, telegramIds } from "@/server/channels/telegram-proof";
import { deliverReview } from "@/server/channels/telegram-review";
import { inngest } from "../client";
import { db } from "@/server/db";
import { env } from "@/env";
import { resolveOrLink, runChannelAgent } from "@/server/channels/agent";
import { sendChannelText } from "@/server/channels/dispatch";
const handoff = () =>
  "I can’t verify permission from this channel. Review in Hedwigs Activity and request a new draft in private chat. " +
  env.APP_URL +
  "/activity";

export const channelMessageReceived = inngest.createFunction(
  {
    id: "channel-message-received",
    retries: 2,
    triggers: { event: "channel/message.received" },
  },
  async ({ event }) => {
    const {
      channel,
      externalChatId,
      text,
      telegram: raw,
    } = event.data as {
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
    const resolved = await resolveOrLink(channel, externalChatId, text);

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
      await sendChannelText(channel, externalChatId, agent.text);
    }
    if (agent.pending.length)
      await sendChannelText(channel, externalChatId, handoff());
    return { replied: true, pending: agent.pending.length };
  },
);

export const channelCallbackReceived = inngest.createFunction(
  {
    id: "channel-callback-received",
    retries: 2,
    triggers: { event: "channel/callback.received" },
  },
  async ({ event }) => {
    const { channel, externalChatId } = event.data as {
      channel: string;
      externalChatId: string;
    };
    const link = await db.channelLink.findUnique({
      where: { channel_externalChatId: { channel, externalChatId } },
    });
    if (!link) return { skipped: true };
    await sendChannelText(channel, externalChatId, handoff());
    return { skipped: true };
  },
);
