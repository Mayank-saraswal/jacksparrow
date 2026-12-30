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
    const { channel, externalChatId, text } = event.data as {
      channel: string;
      externalChatId: string;
      text: string;
    };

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
    const agent = await runChannelAgent(userId, channel, text, resolved.linkId);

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
