import "server-only";

import { z } from "zod";
import { env } from "@/env";

const API = "https://api.telegram.org";

export function telegramConfigured(): boolean {
  return Boolean(env.TELEGRAM_BOT_TOKEN);
}

/** Verifies Telegram's X-Telegram-Bot-Api-Secret-Token header. */
export function verifyTelegramSecret(header: string | null): boolean {
  if (!env.TELEGRAM_WEBHOOK_SECRET) return false;
  return header === env.TELEGRAM_WEBHOOK_SECRET;
}

async function call(method: string, body: Record<string, unknown>) {
  if (!env.TELEGRAM_BOT_TOKEN) throw Error("Telegram unavailable");
  const result = await fetch(`${API}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    signal: AbortSignal.timeout(8000),
    redirect: "error",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!result.ok) throw Error("Delivery unavailable");
  return result;
}

export async function sendTelegramText(
  chatId: string | number,
  text: string,
): Promise<void> {
  const response = await call("sendMessage", { chat_id: chatId, text });
  const receipt = z
    .object({
      ok: z.literal(true),
      result: z.object({
        message_id: z.number().int().positive(),
        chat: z.object({ id: z.number().int().safe() }),
      }),
    })
    .parse(await response.json());
  if (String(receipt.result.chat.id) !== String(chatId))
    throw Error("Delivery not confirmed");
}
