import "server-only";
import { stopPhrase, redirectPhrase } from "@/lib/turn-recovery";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { env } from "@/env";
import { db } from "@/server/db";

const numeric = z.number().int().positive().safe();
const message = z
  .object({
    message_id: numeric,
    date: numeric,
    chat: z.object({ id: numeric, type: z.literal("private") }),
    from: z.object({ id: numeric, is_bot: z.boolean() }),
    text: z.string().min(1).max(4096),
    entities: z.array(z.object({ type: z.string() })).optional(),
  })
  .passthrough();
const clean = (m: z.infer<typeof message>) =>
  ![
    "forward_origin",
    "forward_from",
    "forward_date",
    "forward_sender_name",
    "forward_from_chat",
    "is_automatic_forward",
    "via_bot",
    "sender_chat",
    "edit_date",
    "business_connection_id",
    "sender_business_bot",
    "external_reply",
    "quote",
    "reply_to_story",
    "message_thread_id",
    "is_topic_message",
    "checklist",
    "web_app_data",
  ].some((k) => k in m);

function hash(...values: unknown[]) {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}
export function previewReceipt(raw: unknown, linkId: string, external: string) {
  const m = message.parse(raw);
  if (
    !clean(m) ||
    !m.from.is_bot ||
    String(m.from.id) !== env.TELEGRAM_BOT_TOKEN?.split(":")[0] ||
    String(m.chat.id) !== external ||
    m.entities?.some(
      (e) =>
        ![
          "url",
          "email",
          "phone_number",
          "mention",
          "hashtag",
          "bot_command",
          "cashtag",
        ].includes(e.type),
    )
  )
    throw Error("Unverified preview");
  const ref = /\n\nDraft ref ([0-9a-f-]{36})$/.exec(m.text)?.[1];
  if (!ref) throw Error("Preview unavailable");
  return {
    receipt: hash(linkId, m.chat.id, m.from.id, m.message_id, m.date, m.text),
    ref,
    id: m.message_id,
    date: m.date,
    text: m.text,
  };
}
const claims = z
  .object({
    linkId: z.string().min(1),
    messageId: numeric,
    date: numeric,
    receipt: z.string().nullable(),
    ref: z.string().nullable(),
    unsafe: z.boolean(),
    target: z
      .strictObject({
        id: numeric,
        date: numeric,
        digest: z.string().regex(/^[0-9a-f]{64}$/),
      })
      .optional(),
  })
  .strict();
export type TelegramAdmission = z.infer<typeof claims>;
function signature(external: string, text: string, v: TelegramAdmission) {
  if (!env.TELEGRAM_WEBHOOK_SECRET) throw Error("Webhook unavailable");
  return createHmac("sha256", env.TELEGRAM_WEBHOOK_SECRET)
    .update(
      JSON.stringify([
        "private-reply-v1",
        external,
        text,
        v.linkId,
        v.messageId,
        v.date,
        v.receipt,
        v.ref,
        v.unsafe,
        ...(v.target ? [v.target.id, v.target.date, v.target.digest] : []),
      ]),
    )
    .digest("hex");
}
// Only the authenticated webhook mints this envelope. Never enqueue a quoted preview.
export async function telegramIngress(raw: unknown) {
  const m = message.safeParse(raw).data;
  if (!m || m.from.is_bot || m.from.id !== m.chat.id) return;
  const external = String(m.chat.id);
  const link = await db.channelLink.findUnique({
    where: {
      channel_externalChatId: { channel: "telegram", externalChatId: external },
    },
  });
  if (!link) return;
  const v: TelegramAdmission = {
    linkId: link.id,
    messageId: m.message_id,
    date: m.date,
    receipt: null,
    ref: null,
    unsafe: !clean(m) || m.date < Math.floor(link.linkedAt.getTime() / 1000),
  };
  if (m.reply_to_message && !v.unsafe) {
    try {
      const original = previewReceipt(m.reply_to_message, link.id, external);
      if (
        m.entities?.length ||
        original.id >= m.message_id ||
        original.date > m.date ||
        m.date - original.date > 900
      )
        v.unsafe = true;
      else {
        v.receipt = original.receipt;
        v.ref = original.ref;
      }
    } catch {
      // Only a direct reply to this sender's own recent, unedited message.
      // Bind a digest, never enqueue quoted text or accept it as a draft.
      const q = message.safeParse(m.reply_to_message).data;
      if (
        q &&
        (stopPhrase(m.text) || redirectPhrase(m.text)) &&
        !m.entities?.length &&
        clean(q) &&
        !q.from.is_bot &&
        q.from.id === m.from.id &&
        q.chat.id === m.chat.id &&
        !q.entities?.length &&
        !q.reply_to_message &&
        q.message_id < m.message_id &&
        q.date <= m.date &&
        q.date >= Math.floor(link.linkedAt.getTime() / 1000) &&
        m.date - q.date <= 300 &&
        !q.text.includes("Draft ref ")
      )
        v.target = { id: q.message_id, date: q.date, digest: hash(q.text) };
      // Ordinary replies may still ask a question. They get no permission reference.
      if (JSON.stringify(m.reply_to_message).includes("Draft ref "))
        v.unsafe = true;
    }
  }
  return { claims: v, signature: signature(external, m.text, v) };
}
export function admission(raw: unknown, external: string, text: string) {
  const signed = z
    .object({ claims, signature: z.string().regex(/^[a-f0-9]{64}$/) })
    .safeParse(raw).data;
  if (!signed) return;
  const v = signed.claims;
  if (
    !timingSafeEqual(
      Buffer.from(signed.signature),
      Buffer.from(signature(external, text, v)),
    )
  )
    return;
  const age = Date.now() / 1000 - v.date;
  if (age > 300 || age < -30) return;
  return v;
}
export function telegramConversation(userId: string, linkId: string) {
  return "tg-" + hash(userId, linkId);
}
export function telegramIds(userId: string, v: TelegramAdmission) {
  return {
    conversationId: telegramConversation(userId, v.linkId),
    incoming: "tg-" + hash(v.linkId, v.messageId),
  };
}
