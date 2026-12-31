import "server-only";

import { z } from "zod";
import crypto from "node:crypto";

import { env } from "@/env";

const GRAPH = "https://graph.facebook.com/v21.0";

export function whatsappConfigured(): boolean {
  return Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);
}

/** Verifies the X-Hub-Signature-256 HMAC over the raw request body. */
export function verifyWhatsappSignature(
  raw: string,
  signature: string | null,
): boolean {
  if (!env.WHATSAPP_APP_SECRET) return false;
  if (!signature) return false;
  const expected =
    "sha256=" +
    crypto
      .createHmac("sha256", env.WHATSAPP_APP_SECRET)
      .update(raw)
      .digest("hex");
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function send(payload: Record<string, unknown>): Promise<void> {
  if (!whatsappConfigured()) throw Error("WhatsApp unavailable");
  const result = await fetch(
    `${GRAPH}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
    {
      signal: AbortSignal.timeout(8000),
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
    },
  );
  if (!result.ok) throw Error("Delivery unavailable");
  const receipt = z
    .object({
      messages: z.array(z.object({ id: z.string().trim().min(1) })).length(1),
      contacts: z.array(z.object({ input: z.string() })).length(1),
    })
    .parse(await result.json());
  if (receipt.contacts[0]?.input !== payload.to)
    throw Error("Delivery not confirmed");
}

export async function sendWhatsappText(
  to: string,
  body: string,
): Promise<void> {
  await send({ to, type: "text", text: { body: body.slice(0, 4096) } });
}
