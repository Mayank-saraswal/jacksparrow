import { NextResponse, type NextRequest } from "next/server";

import { queueLinked } from "@/server/scale/linked";
import { telegramIngress } from "@/server/channels/telegram-proof";
import { inngest } from "@/inngest/client";
import {
  verifyTelegramSecret,
  answerTelegramCallback,
  sendTelegramTyping,
} from "@/server/channels/telegram";

interface TelegramUpdate {
  update_id?: number;
  message?: { text?: string; chat?: { id?: number | string; type?: string } };
  callback_query?: {
    id: string;
    data?: string;
    message?: { chat?: { id?: number | string; type?: string } };
  };
}

export async function POST(req: NextRequest) {
  if (
    !verifyTelegramSecret(req.headers.get("x-telegram-bot-api-secret-token"))
  ) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const update = (await req.json()) as TelegramUpdate;

  if (
    (update.message ?? update.callback_query?.message)?.chat?.type !== "private"
  )
    return NextResponse.json({ ok: true });
  // Button presses.
  if (update.callback_query) {
    const cq = update.callback_query;
    const chatId = cq.message?.chat?.id;
    const [decision, actionId] = (cq.data ?? "").split(":");
    await answerTelegramCallback(cq.id);
    if (chatId && decision && actionId) {
      await inngest.send({
        id: "telegram:" + cq.id,
        name: "channel/callback.received",
        data: {
          channel: "telegram",
          externalChatId: String(chatId),
          decision,
          actionId,
        },
      });
    }
    return NextResponse.json({ ok: true });
  }

  // Text messages.
  const text = update.message?.text;
  const chatId = update.message?.chat?.id;
  if (chatId && typeof text === "string") {
    // Instantly show typing indicator to acknowledge receipt while Inngest processes.
    const telegram = await telegramIngress(update.message);
    await sendTelegramTyping(chatId).catch(() => undefined);

    if (!update.update_id) return NextResponse.json({ ok: true });
    await queueLinked(
      {
        channel: "telegram",
        externalChatId: String(chatId),
        text,
        telegram: telegram ?? null,
      },
      String(update.update_id),
    );
  }
  return NextResponse.json({ ok: true });
}
