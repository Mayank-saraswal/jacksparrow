import { Changed, interrupt, resume, target } from "@/server/scale/control";
import { sensitive } from "@/server/privacy/content";
import { available, visibleSince } from "@/server/privacy/access";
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

import { zone } from "@/lib/goal";

export const maxDuration = 35;
const body = z.object({
  redirect: target.optional(),
  requestId: z.string().uuid().toLowerCase().optional(),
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
    ((parsed.data.requestId || parsed.data.draftRef) &&
      (!body.strict().safeParse(raw).success ||
        parsed.data.messages.length !== 1 ||
        !latest.strict().safeParse(parsed.data.messages[0]).success))
  )
    return new Response("Enter a message under 16,000 characters.", {
      status: 400,
    });
  if (parsed.data.redirect && !parsed.data.requestId)
    return new Response(null, { status: 400 });
  if (sensitive(msg.data.content) || sensitive(parsed.data.attachment ?? ""))
    return new Response(
      "I didn’t save that. Remove credentials and retry. Use Connectors for private keys.",
      { status: 400 },
    );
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
        return new Response(
          "Membership required. Open your personal chat or refresh access.",
          { status: 403 },
        );
      const owner = { userId, workspace };
      const input = content.parse({
        text: msg.data.content,
        draftRef,
        attachment,
        timeZone,
        redirect: parsed.data.redirect,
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
          if (
            (await runIntent(requestId, userId, undefined, !workspace)) ===
            "skipped"
          )
            await dispatchIntent(requestId, userId);
        } else await dispatchIntent(requestId, userId);
      }
      return readTurn(owner, requestId);
    }
    // Legacy clients may only inspect explicit task status. This path never
    // enters turn(), creates a transcript, calls a model or runs a command.
    const match =
      /^(?:task status|status of task|task ka status) #?([a-z0-9_-]{6,128})[?]?$/i.exec(
        msg.data.content,
      );
    if (
      !match ||
      attachment !== undefined ||
      draftRef ||
      (orgId && !workspace) ||
      parsed.data.messages.length !== 1 ||
      !body.strict().safeParse(raw).success ||
      !latest.strict().safeParse(parsed.data.messages[0]).success
    )
      return new Response(
        "Include a requestId for this turn. Refresh your chat client.",
        { status: 428 },
      );
    if (!(await available(userId))) return new Response(null, { status: 403 });
    const task = await db.assistantTask.findFirst({
      where: {
        id: match[1]!,
        ...(await visibleSince(userId, workspace)),
        userId,
        workspace,
        expiresAt: { gt: new Date() },
        ...(existing ? { conversationId: existing } : {}),
        OR: [
          { conversationId: null },
          { conversationId: { not: { startsWith: "bot-" } } },
        ],
      },
      select: { state: true, paused: true },
    });
    return new Response(
      task
        ? "Task · " + (task.paused ? "paused" : task.state.replaceAll("_", " "))
        : "Task unavailable",
      {
        status: task ? 200 : 404,
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } catch (e) {
    if (e instanceof AdmissionError && e.status === 410) return expiredTurn();
    if (e instanceof Changed) return changed();
    if (e instanceof RoomError)
      return new Response("Refresh this chat.", { status: e.status });
    if (e instanceof AdmissionError)
      return new Response(
        e.status === 429
          ? "Too many requests. Try again later."
          : "Request unavailable. Check your personal chat or workspace.",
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

function changed() {
  return new Response(
    "This request changed or may have already started. Check the latest reply and Activity.",
    { status: 412, headers: { "Cache-Control": "private, no-store" } },
  );
}
function expiredTurn() {
  return new Response(
    "This request expired. Check Activity before starting a new request.",
    {
      status: 410,
      headers: {
        "Cache-Control": "private, no-store",
        "x-turn-state": "expired",
      },
    },
  );
}
async function readTurn(owner: Owner, id: string, after?: string | null) {
  const row = await status(owner, id).catch((error: unknown) => {
    if (error instanceof AdmissionError && error.status === 410) return null;
    throw error;
  });
  if (row === null || row?.state === "expired") return expiredTurn();
  if (!row) return new Response(null, { status: 404 });
  const headers = {
    "Cache-Control": "private, no-store",
    "x-conversation-id": row.conversation,
    "x-request-id": id,
    "x-turn-version": String(row.version),
    "x-turn-state": row.state,
    "x-can-stop": row.canStop ? "1" : "0",
    ...(row.notice && { "x-turn-notice": row.notice }),
    "content-type": "text/plain; charset=utf-8",
  };
  if (after === String(row.version))
    return new Response(null, { status: 304, headers });
  if (row.state === "completed" && row.content)
    return new Response(row.content, {
      headers: {
        ...headers,
        "x-turn-bytes": String(Buffer.byteLength(row.content)),
      },
    });
  if (["queued", "running"].includes(row.state))
    return new Response(row.content ?? "Working…", {
      status: 202,
      headers: { ...headers, "Retry-After": "1" },
    });
  return new Response(
    row.state === "canceled"
      ? "Stopped."
      : (row.content ??
          "I couldn’t verify the result. Check Activity and Connectors before retrying."),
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
  const owner = { userId, workspace: orgId ?? null };
  if (!stop && params.has("resume"))
    return resume(owner, params).catch((e: unknown) =>
      e instanceof Changed ? changed() : new Response(null, { status: 503 }),
    );
  if (stop && params.has("version")) {
    if (req.headers.get("sec-fetch-site") === "cross-site")
      return new Response(null, { status: 403 });
    const kind = params.get("kind");
    const t = target.safeParse({
      id: params.get("requestId"),
      version: /^\d+$/.test(params.get("version")!)
        ? Number(params.get("version"))
        : null,
      ...(kind ? { kind } : {}),
      ...(params.has("action") ? { action: params.get("action") } : {}),
    }).data;
    const room = params.get("conversationId") ?? undefined;
    if (!t || !room || room.length > 128 || params.has("after"))
      return new Response(null, { status: 400 });
    try {
      await db.$transaction((tx) => interrupt(tx, owner, room, t, false));
      if ("kind" in t)
        return new Response(null, {
          status: 204,
          headers: {
            "x-turn-state": "canceled",
            "Cache-Control": "private, no-store",
          },
        });
      return readTurn(owner, t.id);
    } catch (e) {
      return e instanceof Changed
        ? changed()
        : new Response(null, { status: 503 });
    }
  }
  const id = z
    .string()
    .uuid()
    .toLowerCase()
    .safeParse(params.get("requestId")).data;
  if (!id) return new Response(null, { status: 400 });
  if (stop) {
    if (
      Array.from(params.keys()).some(
        (k) => !["requestId", "after"].includes(k),
      ) ||
      req.headers.get("sec-fetch-site") === "cross-site"
    )
      return new Response(null, { status: 400 });
    await cancelIntent(owner, id);
  }
  return readTurn(owner, id, params.get("after"));
}
export const GET = (req: Request) => lookup(req, false);
export const DELETE = (req: Request) => lookup(req, true);
