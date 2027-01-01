import { NextResponse, type NextRequest } from "next/server";

import { pairNotifications } from "@/server/channels/pair";
import { z } from "zod";
import { env } from "@/env";
import { verifyWhatsappSignature } from "@/server/channels/whatsapp";

// Meta webhook verification handshake.
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");
  if (mode === "subscribe" && token && token === env.WHATSAPP_VERIFY_TOKEN) {
    return new NextResponse(challenge ?? "", { status: 200 });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

const plain = z.object({
  id: z.string().min(1).max(512),
  type: z.literal("text"),
  from: z.string().regex(/^[1-9]\d{4,19}$/),
  timestamp: z.string().regex(/^\d{1,12}$/),
  text: z.object({ body: z.string().length(6) }),
  context: z.never().optional(),
  interactive: z.never().optional(),
  referral: z.never().optional(),
  button: z.never().optional(),
  group_id: z.never().optional(),
});
const batch = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(
    z.object({
      changes: z.array(
        z.object({
          field: z.string(),
          value: z.object({
            messaging_product: z.string().optional(),
            metadata: z.object({ phone_number_id: z.string() }).optional(),
            messages: z.array(z.unknown()).optional(),
          }),
        }),
      ),
    }),
  ),
});

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!verifyWhatsappSignature(raw, req.headers.get("x-hub-signature-256")))
    return NextResponse.json({ ok: false }, { status: 401 });

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: true });
  }
  // Status receipts, buttons, replies and arbitrary messages are transport-only.
  for (const entry of batch.safeParse(data).data?.entry ?? []) {
    for (const { field, value } of entry.changes) {
      if (
        field !== "messages" ||
        value.messaging_product !== "whatsapp" ||
        !env.WHATSAPP_PHONE_NUMBER_ID ||
        value.metadata?.phone_number_id !== env.WHATSAPP_PHONE_NUMBER_ID
      )
        continue;
      for (const message of value.messages ?? []) {
        const m = plain.safeParse(message).data;
        if (m)
          await pairNotifications(
            "whatsapp",
            m.from,
            m.text.body,
            Number(m.timestamp),
          );
      }
    }
  }
  return NextResponse.json({ ok: true });
}
