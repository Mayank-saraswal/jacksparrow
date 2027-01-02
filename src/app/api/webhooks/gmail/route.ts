import { gmailFixture } from "@/server/scale/gmail-fixture";
import { verifyPush } from "@/server/scale/pubsub";

export const runtime = "nodejs";
function reply(status: number) {
  return new Response(null, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
export async function POST(request: Request) {
  const fixture = gmailFixture();
  if (!fixture) return reply(503);
  const verified = await verifyPush(request, fixture.trust);
  if (!verified) return reply(401);
  try {
    // Do not even initialize an account, database or provider client before authentication.
    const { acceptMailHint } = await import("@/server/scale/gmail-push");
    const status = await acceptMailHint(fixture, verified);
    return reply(
      status === "accepted" || status === "duplicate"
        ? 204
        : status === "conflict"
          ? 409
          : status === "unbound"
            ? 403
            : 503,
    );
  } catch {
    return reply(503);
  }
}
