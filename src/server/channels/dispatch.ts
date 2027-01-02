import "server-only";

import { sendTelegramText } from "./telegram";
import { sendWhatsappText } from "./whatsapp";

export async function sendChannelText(
  channel: string,
  externalChatId: string,
  text: string,
): Promise<void> {
  // Defense in depth for an accidental internal invocation of a staged build.
  if (process.env.HEDWIGS_BUILD_STAGE === "verify")
    throw new Error("Hedwigs maintenance");
  if (channel === "telegram") return sendTelegramText(externalChatId, text);
  if (channel === "whatsapp") return sendWhatsappText(externalChatId, text);
}
