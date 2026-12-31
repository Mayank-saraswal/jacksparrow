import { verifyWebhook } from "@clerk/nextjs/webhooks";
import { NextResponse, type NextRequest } from "next/server";
import { inngest } from "@/inngest/client";
import { mirror, mirrorOrg, update } from "@/server/privacy/membership";
export async function POST(req: NextRequest) {
  let evt;
  try {
    evt = await verifyWebhook(req);
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }
  const type = evt.type,
    d = evt.data as unknown as Record<string, unknown>;
  const at = (evt as unknown as { timestamp: number }).timestamp;
  try {
    if (type.startsWith("organization.")) {
      if (!Number.isSafeInteger(at) || typeof d.id !== "string") throw Error();
      await mirrorOrg({ eventType: type, id: d.id, name: d.name, at });
    } else if (type.startsWith("organizationMembership.")) {
      const data = update.parse({
        eventType: type,
        source: d.id,
        at,
        revision: d.updated_at ?? at,
        orgId: (d.organization as { id?: string })?.id,
        userId: (d.public_user_data as { user_id?: string })?.user_id,
        role: d.role === "org:admin" ? "admin" : "member",
      });
      if (await mirror(data))
        await inngest.send({
          id: "membership-" + data.source + "-" + at + "-" + type,
          name: "clerk/membership.sync",
          data,
        });
    }
  } catch {
    // Clerk retries a non-2xx. An identical event can redrive a lost notification.
    return NextResponse.json(
      { error: "Membership synchronization incomplete" },
      { status: 503 },
    );
  }
  return NextResponse.json({ received: true });
}
