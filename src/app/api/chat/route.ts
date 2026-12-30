import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { db } from "@/server/db";
import { turn } from "@/server/agent/runtime";
import { zone } from "@/lib/goal";

export const maxDuration = 35;
const body = z.object({
  conversationId: z.string().min(1).max(128).optional(),
  timeZone: zone.optional(),
  messages: z.array(z.unknown()).min(1),
  draftRef: z.string().uuid().optional(),
  attachment: z.string().max(24000).optional(),
});
const latest = z.object({
  role: z.literal("user"),
  content: z.string().trim().min(1).max(16000),
});

export async function POST(req: Request) {
  const { userId, orgId } = await auth();
  if (!userId) return new Response("Unauthorized", { status: 401 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response("Invalid message", { status: 400 });
  const msg = latest.safeParse(parsed.data.messages.at(-1));
  if (
    !msg.success ||
    (parsed.data.draftRef &&
      (parsed.data.messages.length !== 1 ||
        !latest.strict().safeParse(parsed.data.messages[0]).success))
  )
    return new Response("Enter a message under 16,000 characters.", {
      status: 400,
    });
  const workspace =
    orgId && (await db.membership.findFirst({ where: { orgId, userId } }))
      ? orgId
      : null;
  try {
    const { response, conversationId } = await turn({
      userId,
      workspace,
      channel: "web",
      // A missing membership can make workspace null even in an org session.
      personalSession: !orgId,
      text: msg.data.content,
      conversationId: parsed.data.conversationId,
      timeZone: parsed.data.timeZone,
      draftRef: parsed.data.draftRef,
      attachment: parsed.data.attachment,
    });
    response.headers.set("x-conversation-id", conversationId);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (e) {
    if (e instanceof Error && e.message === "Conversation unavailable")
      return new Response(e.message, { status: 404 });
    if (e instanceof Error && e.message === "limit_exceeded")
      return new Response("Usage limit reached", { status: 403 });
    return new Response(
      "I couldn’t finish that request. Check Activity before trying again.",
      { status: 503 },
    );
  }
}
