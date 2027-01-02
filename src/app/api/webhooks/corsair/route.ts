import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { noticeJSON } from "@/server/scale/notice-contract";
import { env } from "@/env";
import {
  acceptSignal,
  signalHash,
  signalsEnabled,
  type Signal,
} from "@/server/scale/connector-events";

const limit = 64 * 1024;
const reject = (status: number) =>
  Response.json(
    { ok: false },
    { status, headers: status === 503 ? { "Retry-After": "60" } : {} },
  );
const decimal = z.string().regex(/^\d{10}\.\d{6}$/);
const team = z.string().regex(/^T[A-Z0-9]{5,31}$/);
const auth = z.object({
  team_id: team,
  user_id: z.string().regex(/^U[A-Z0-9]{5,31}$/),
  is_bot: z.literal(true),
  is_enterprise_install: z.literal(false),
  enterprise_id: z.null().optional(),
});
const envelope = z.object({
  type: z.literal("event_callback"),
  team_id: team,
  api_app_id: z.string().regex(/^A[A-Z0-9]{5,31}$/),
  event_id: z.string().regex(/^Ev[A-Za-z0-9]{4,60}$/),
  authorizations: z.tuple([auth]),
  is_ext_shared_channel: z.literal(false),
  context_team_id: team.optional(),
  context_enterprise_id: z.null().optional(),
  event_time: z.number().int().positive(),
  event: z.object({
    type: z.literal("message"),
    channel: z.string().regex(/^C[A-Z0-9]{5,31}$/),
    channel_type: z.literal("channel").optional(),
    team: team.optional(),
    source_team: team.optional(),
    event_ts: decimal,
    ts: decimal.optional(),
    deleted_ts: decimal.optional(),
    subtype: z.enum(["message_changed", "message_deleted"]).optional(),
    message: z
      .object({ ts: decimal, edited: z.object({ ts: decimal }) })
      .optional(),
  }),
});
function normalize(body: unknown, issued: number): Signal | undefined {
  const item = envelope.safeParse(body).data;
  if (!item) return;
  const e = item.event,
    install = item.authorizations[0];
  if (
    [e.team, e.source_team, item.context_team_id, install.team_id].some(
      (k) => k !== undefined && k !== item.team_id,
    )
  )
    return;
  const kind = !e.subtype
    ? "new"
    : e.subtype === "message_deleted"
      ? "remove"
      : "edit";
  if (
    (kind === "edit") !== !!e.message ||
    (kind === "remove") !== !!e.deleted_ts
  )
    return;
  // Numeric microseconds only. Dispatch time, transport ID and arrival
  // order say nothing about the ordering of revisions of one message.
  const resource =
    kind === "edit" ? e.message?.ts : kind === "remove" ? e.deleted_ts : e.ts;
  const changed =
    kind === "edit" ? e.message?.edited.ts : kind === "new" ? e.ts : e.event_ts;
  if (
    !resource ||
    !changed ||
    resource > changed ||
    changed > e.event_ts ||
    Number(e.event_ts.slice(0, 10)) > item.event_time + 5 ||
    item.event_time > issued + 5
  )
    return;
  return {
    // Signed scheduling scope only. SQL still authorizes the exact route.
    tenant: signalHash("slack/team/v1", item.api_app_id, item.team_id),
    route: signalHash(
      "slack.channel.activity/v1",
      item.api_app_id,
      item.team_id,
      install.user_id,
      e.channel,
    ),
    delivery: signalHash("slack/delivery/v1", item.api_app_id, item.event_id),
    resource: signalHash(
      "slack/resource/v1",
      item.team_id,
      e.channel,
      resource,
    ),
    version: BigInt(changed.replace(".", "")),
    kind,
  };
}
async function boundedBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return;
  const chunks: Uint8Array[] = [];
  const guard = AbortSignal.any([AbortSignal.timeout(1500), request.signal]);
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  guard.addEventListener("abort", cancel, { once: true });
  let length = 0;
  try {
    while (!guard.aborted) {
      const { done, value } = await reader.read();
      if (done) return guard.aborted ? undefined : Buffer.concat(chunks);
      length += value.byteLength;
      if (!value.byteLength || length > limit) break;
      chunks.push(value);
    }
    cancel();
    return;
  } finally {
    guard.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

// Raw v0 authentication precedes JSON parsing, challenge reflection and
// account lookup. An unknown plugin or an email address is never authority.
export async function POST(request: Request) {
  const stamp = request.headers.get("x-slack-request-timestamp");
  const signature = request.headers.get("x-slack-signature");
  if (
    new URL(request.url).search ||
    !stamp ||
    !/^\d{10}$/.test(stamp) ||
    Math.abs(Math.floor(Date.now() / 1000) - Number(stamp)) > 300 ||
    !signature ||
    !/^v0=[a-f0-9]{64}$/.test(signature)
  )
    return reject(401);
  if (!signalsEnabled() || !env.SLACK_SIGNING_SECRET) return reject(503);
  if (
    !/^application\/json(?:\s*;|$)/i.test(
      request.headers.get("content-type") ?? "",
    )
  )
    return reject(415);
  if (
    [
      "x-goog-channel-id",
      "x-goog-resource-id",
      "x-github-event",
      "x-hub-signature-256",
    ].some((k) => request.headers.has(k))
  )
    return reject(400);
  let body: unknown;
  try {
    const bytes = await boundedBody(request);
    if (!bytes) return reject(413);
    if (Math.abs(Math.floor(Date.now() / 1000) - Number(stamp)) > 300)
      return reject(401);
    const mac = createHmac("sha256", env.SLACK_SIGNING_SECRET)
      .update("v0:" + stamp + ":")
      .update(bytes)
      .digest();
    if (!timingSafeEqual(mac, Buffer.from(signature.slice(3), "hex")))
      return reject(401);
    body = noticeJSON(bytes);
  } catch {
    return reject(400);
  }
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    "message" in body ||
    "value" in body ||
    "subscription" in body ||
    "tenantId" in body
  )
    return reject(400);
  if ("type" in body && body.type === "url_verification") {
    const challenge = z
      .strictObject({
        type: z.literal("url_verification"),
        token: z.string().optional(),
        challenge: z.string().regex(/^[a-zA-Z0-9._-]{1,256}$/),
      })
      .safeParse(body).data;
    return challenge
      ? new Response(challenge.challenge, {
          headers: {
            "Content-Type": "text/plain",
            "Cache-Control": "no-store",
          },
        })
      : reject(400);
  }
  const hint = normalize(body, Number(stamp));
  if (!hint) return reject(400);
  try {
    const state = await acceptSignal(
      hint,
      () =>
        !request.signal.aborted &&
        Math.abs(Math.floor(Date.now() / 1000) - Number(stamp)) <= 300,
    );
    if (state === "accepted" || state === "duplicate")
      return Response.json({ ok: true });
    if (state === "full" || state === "disabled" || state === "busy")
      return reject(503);
    return reject(state === "conflict" ? 409 : 403);
  } catch {
    return reject(503);
  }
}
