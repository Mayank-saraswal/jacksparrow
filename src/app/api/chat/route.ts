import { RoomError } from "@/server/bots/rooms";
import { health } from "@/server/scale/metrics";
import {
  admit,
  AdmissionError,
  dispatchIntent,
  status,
  cancelIntent,
  content,
  type Owner,
  draining,
} from "@/server/scale/intent";
import { runIntent } from "@/server/scale/worker";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { db } from "@/server/db";
import { turn } from "@/server/agent/runtime";
import { zone } from "@/lib/goal";

export const maxDuration = 35;
const body = z.object({
  requestId: z.string().uuid().optional(),
  audience: z.number().int().positive().optional(),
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
  const raw: unknown = await req.json().catch(() => null);
  const parsed = body.safeParse(raw);
  if (!parsed.success) return new Response("Invalid message", { status: 400 });
  const msg = latest.safeParse(parsed.data.messages.at(-1));
  if (
    !msg.success ||
    (parsed.data.requestId && !body.strict().safeParse(raw).success) ||
    ((parsed.data.requestId || parsed.data.draftRef) &&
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
    const {
      requestId,
      conversationId: existing,
      draftRef,
      attachment,
      timeZone,
    } = parsed.data;
    const scoped = existing?.startsWith("bot-") ?? false;
    if (
      scoped !== (parsed.data.audience !== undefined) ||
      (scoped &&
        (!requestId ||
          msg.data.content.length > 2400 ||
          attachment !== undefined ||
          draftRef !== undefined))
    )
      return new Response("Refresh this chat.", { status: 400 });
    if (requestId) {
      if (orgId && !workspace)
        return new Response("Membership required", { status: 403 });
      const owner = { userId, workspace };
      const input = content.parse({
        text: msg.data.content,
        draftRef,
        attachment,
        timeZone,
      });
      const result = await admit(
        owner,
        requestId,
        input,
        existing,
        undefined,
        parsed.data.audience,
      );
      if (result.fresh && !draining()) {
        if (
          !scoped &&
          !attachment &&
          ((draftRef &&
            /^(yes|no|haan|nahi|send|bhej|cancel|mat|okay|ok|approve|reject)\b/i.test(
              input.text,
            )) ||
            /^(?:review draft$|remind me tomorrow morning to [^\n]{1,180}$)/i.test(
              input.text,
            ))
        ) {
          if ((await runIntent(requestId, userId)) === "skipped")
            await dispatchIntent(requestId, userId);
        } else await dispatchIntent(requestId, userId);
      }
      return readTurn(owner, requestId);
    }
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
    if (e instanceof RoomError)
      return new Response("Refresh this chat.", { status: e.status });
    if (e instanceof AdmissionError)
      return new Response(
        e.status === 429
          ? "Too many requests. Try again later."
          : "Request unavailable",
        {
          status: e.status,
          headers: e.status === 429 ? { "Retry-After": "10" } : {},
        },
      );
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

async function readTurn(owner: Owner, id: string, after?: string | null) {
  const row = await status(owner, id);
  if (!row) return new Response(null, { status: 404 });
  const headers = {
    "Cache-Control": "private, no-store",
    "x-conversation-id": row.conversation,
    "x-request-id": id,
    "x-turn-version": String(row.version),
    "x-turn-state": row.state,
    "content-type": "text/plain; charset=utf-8",
  };
  if (after === String(row.version))
    return new Response(null, { status: 304, headers });
  if (row.state === "completed" && row.content)
    return new Response(row.content, { headers });
  if (["queued", "running"].includes(row.state))
    return new Response("Working…", {
      status: 202,
      headers: { ...headers, "Retry-After": "1" },
    });
  return new Response(
    row.state === "canceled"
      ? "Stopped."
      : "I couldn’t verify the result. Check Activity before retrying.",
    { status: 409, headers },
  );
}
async function lookup(req: Request, stop: boolean) {
  const { userId, orgId } = await auth();
  if (!userId) return new Response(null, { status: 401 });
  const params = new URL(req.url).searchParams;
  if (!stop && params.get("metrics") === "1") {
    const metrics = await health({ userId, workspace: orgId ?? null });
    return metrics
      ? Response.json(metrics, {
          headers: { "Cache-Control": "private, no-store" },
        })
      : new Response(null, { status: 404 });
  }
  const id = z.string().uuid().safeParse(params.get("requestId")).data;
  if (!id) return new Response(null, { status: 400 });
  const owner = { userId, workspace: orgId ?? null };
  if (stop) await cancelIntent(owner, id);
  return readTurn(owner, id, params.get("after"));
}
export const GET = (req: Request) => lookup(req, false);
export const DELETE = (req: Request) => lookup(req, true);
