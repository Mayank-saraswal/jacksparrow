import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { pairNotifications } from "@/server/channels/pair";
import { verifyTelegramSecret } from "@/server/channels/telegram";

const integer = z.number().int().positive().safe();
const setup = z
  .object({
    update_id: z.number().int().nonnegative().safe(),
    message: z
      .object({
        message_id: integer,
        date: integer,
        chat: z.object({ id: integer, type: z.literal("private") }),
        from: z.object({ id: integer, is_bot: z.literal(false) }),
        text: z.string().max(16),
        entities: z
          .array(z.object({ type: z.literal("bot_command") }))
          .max(1)
          .optional(),
      })
      .passthrough(),
  })
  .strict();

export async function POST(req: NextRequest) {
  if (!verifyTelegramSecret(req.headers.get("x-telegram-bot-api-secret-token")))
    return NextResponse.json({ ok: false }, { status: 401 });

  // Accept only a direct setup command, including the QR deep link.
  // Acknowledge replies, old buttons, edits and messages without processing them.
  const m = setup.safeParse(await req.json().catch(() => null)).data?.message;
  if (
    m &&
    m.from.id === m.chat.id &&
    !Object.keys(m).some((k) =>
      /^(forward_|reply_|quote|edit_date|via_bot|sender_|business_|is_automatic_forward|external_reply|web_app_data|message_thread_id|is_topic_message)/.test(
        k,
      ),
    )
  )
    await pairNotifications("telegram", String(m.chat.id), m.text, m.date);
  return NextResponse.json({ ok: true });
}
