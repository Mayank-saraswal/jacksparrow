import "server-only";

import { sendTelegramText } from "./telegram";
import { sendWhatsappText } from "./whatsapp";

export async function sendChannelText(
  channel: string,
  externalChatId: string,
  text: string,
): Promise<void> {
  if (channel === "telegram") return sendTelegramText(externalChatId, text);
  if (channel === "whatsapp") return sendWhatsappText(externalChatId, text);
}
