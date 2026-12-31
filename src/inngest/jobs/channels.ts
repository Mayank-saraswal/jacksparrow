import { z } from "zod";
import { runIntent } from "@/server/scale/worker";
import { inngest } from "../client";
import { db } from "@/server/db";
import { env } from "@/env";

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
    if ("turnId" in event.data) {
      const pointer = z
        .object({
          turnId: z.string(),
          userId: z.string(),
          channel: z.enum(["telegram", "whatsapp"]),
        })
        .strict()
        .safeParse(event.data).data;
      if (!pointer?.turnId.startsWith(pointer.channel + "-"))
        return { skipped: true };
      return runIntent(pointer.turnId, pointer.userId);
    }
    // A wake is only a pointer. Never execute raw or historical envelopes.
    return { skipped: true };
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
