import { inngest } from "../client";
import { db } from "@/server/db";
import { env } from "@/env";
import { resolveOrLink, runChannelAgent } from "@/server/channels/agent";
import {
  sendChannelText,
  sendChannelApproval,
} from "@/server/channels/dispatch";
import { decide } from "@/server/agent/approval";
import { accountLabel } from "@/server/agent/binding";
import { summarizePendingAction } from "@/server/agent/pending";
/**
 * Command channels (Phase 10) — Telegram & WhatsApp. Inbound messages run the
 * agent (drafting PendingActions); callback button taps approve/reject/edit.
 */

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
    for (const p of agent.pending) {
      const preview = [
        summarizePendingAction(p.kind, p.draftPayload),
        accountLabel(p.binding),
        JSON.stringify(p.draftPayload),
        p.expiresAt?.toISOString(),
      ].join("\n");
      if (preview.length > 980) {
        await sendChannelText(
          channel,
          externalChatId,
          "Review the full draft in Hedwigs: " + env.APP_URL + "/activity",
        );
        continue;
      }
      await sendChannelApproval(channel, externalChatId, preview, p.id);
    }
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
    const { channel, externalChatId, decision, actionId } = event.data as {
      channel: string;
      externalChatId: string;
      decision: "approve" | "reject" | "edit";
      actionId: string;
    };

    const link = await db.channelLink.findUnique({
      where: { channel_externalChatId: { channel, externalChatId } },
    });
    if (!link) return { skipped: true };
    if (decision === "edit") {
      await sendChannelText(
        channel,
        externalChatId,
        "Edit your draft in Hedwigs: " + env.APP_URL + "/activity",
      );
      return { edit: true };
    }
    if (decision !== "approve" && decision !== "reject")
      return { skipped: true };
    const result = await decide(link.userId, actionId, decision, channel).catch(
      () => ({
        ok: false,
        summary: "Unable to confirm. Check Activity before retrying.",
      }),
    );
    await sendChannelText(channel, externalChatId, result.summary);
    return { ok: result.ok };
  },
);
