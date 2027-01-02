import "server-only";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  noticeHash,
  noticeJSON,
  rawNotice,
  type FeedPage,
  type Notice,
  type Progress,
  type ReadPlan,
} from "./notice-contract";

// Offline profile for Graph basic notifications. An independently pinned
// registration grants a folder delta read of id/changeKey, with evidence
// limited to one exact message. Never resolve a mailbox from a notification.
const guid = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,512}={0,2}$/);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const descriptor = z.strictObject({
  endpoint: z
    .string()
    .max(2048)
    .regex(/^https:\/\/[a-zA-Z0-9.-]+\/[A-Za-z0-9._/-]+$/),
  expires: z.int().positive().max(8640000000000000),
  tenantId: guid,
  subscriptionId: guid,
  userId: guid,
  folderId: identifier,
  messageId: identifier,
  clientStateHash: digest,
  folderDelta: z.literal(true),
});
export type Trust = Readonly<z.infer<typeof descriptor>>;

// No provider fields (including clientState and opaque tokens) in errors.
function invalid(): never {
  throw Error("Invalid Graph scope or response");
}

export function policy(t: Trust): string {
  if (
    !descriptor.safeParse(t).success ||
    t.expires <= Date.now() ||
    !URL.canParse(t.endpoint) ||
    new URL(t.endpoint).href !== t.endpoint
  )
    invalid();
  return noticeHash(
    "graph.policy/v1",
    t.endpoint,
    String(t.expires),
    t.tenantId,
    t.subscriptionId,
    t.userId,
    t.folderId,
    t.messageId,
    t.clientStateHash,
    String(t.folderDelta),
  );
}

// Rotation, reauthorization or a new target must not allow the same
// subscription ID to be enrolled as an unrelated channel.
export function identity(t: Trust): string {
  policy(t);
  return noticeHash("graph.subscription/v1", t.subscriptionId);
}

const etag = z.string().regex(/^(?:W\/)?"[A-Za-z0-9+/_=-]{1,512}"$/);
const messageType = z.enum([
  "#Microsoft.Graph.Message",
  "#microsoft.graph.message",
]);
// Bound arrays before constructing parser errors for every malformed row.
function bounded(input: unknown, max: number) {
  return (
    input !== null &&
    typeof input === "object" &&
    "value" in input &&
    Array.isArray(input.value) &&
    input.value.length <= max
  );
}
const authority = {
  subscriptionId: guid,
  tenantId: guid,
  subscriptionExpirationDateTime: z.iso
    .datetime()
    .max(28)
    .regex(/T\d\d:\d\d:\d\d(?:\.\d{1,3}0{0,4})?Z$/),
  clientState: z.string().regex(/^[A-Za-z0-9_-]{32,128}$/),
};
const gap = z.strictObject({
  value: z
    .array(
      z.strictObject({ ...authority, lifecycleEvent: z.literal("missed") }),
    )
    .min(1)
    .max(16),
});
const batch = z.strictObject({
  value: z
    .array(
      z.strictObject({
        id: identifier,
        ...authority,
        changeType: z.enum(["created", "updated", "deleted"]),
        resource: z.string().max(1024),
        resourceData: z.strictObject({
          id: identifier,
          "@odata.type": messageType,
          "@odata.id": z.string().max(1024).optional(),
          "@odata.etag": etag.optional(),
        }),
      }),
    )
    .min(1)
    .max(16),
});

function target(resource: string, t: Trust) {
  // Graph can include the tenant suffix on the directory object ID.
  const [users, account, messages, id, ...rest] = resource.split("/");
  return (
    !rest.length &&
    users?.toLowerCase() === "users" &&
    (account === t.userId || account === t.userId + "@" + t.tenantId) &&
    messages?.toLowerCase() === "messages" &&
    id === t.messageId
  );
}

// A clientState match is a shared-secret check, not a signature over the
// body. Only admit a hint for an authorized read. Registration and challenge
// requests never count as data, a renewal or permission to rebaseline.
export async function verify(
  request: Request,
  t: Trust,
): Promise<Notice | null> {
  try {
    const scope = policy(t);
    if (
      request.url !== t.endpoint ||
      request.signal.aborted ||
      [
        "authorization",
        "x-github-event",
        "x-hub-signature-256",
        "x-slack-signature",
        "x-goog-channel-id",
      ].some((name) => request.headers.has(name))
    )
      return null;
    const input = noticeJSON(await rawNotice(request));
    if (!bounded(input, 16)) return null;
    const pin = Buffer.from(t.clientStateHash, "hex");
    const trusted = (
      n:
        | z.infer<typeof gap>["value"][number]
        | z.infer<typeof batch>["value"][number],
    ) =>
      timingSafeEqual(
        pin,
        Buffer.from(noticeHash("graph.client-state/v1", n.clientState), "hex"),
      ) &&
      n.subscriptionId === t.subscriptionId &&
      n.tenantId === t.tenantId &&
      Date.parse(n.subscriptionExpirationDateTime) === t.expires;
    const missed = gap.safeParse(input);
    if (missed.success) {
      if (
        !missed.data.value.every(trusted) ||
        request.signal.aborted ||
        policy(t) !== scope
      )
        return null;
      // Graph supplies neither a resource version nor an ID for "missed".
      // Coalesce into one silent repair slot per subscription per 15 minutes.
      // Later replays may cause another bounded delta read, never an event.
      const key = noticeHash(
        "graph.missed/v1",
        scope,
        String(Math.floor(Date.now() / 900000)),
      );
      return { delivery: key, semantic: key };
    }
    const payload = batch.safeParse(input);
    if (!payload.success || request.signal.aborted || policy(t) !== scope)
      return null;
    const events = new Map<string, string>();
    for (const n of payload.data.value) {
      const data = n.resourceData;
      if (
        !trusted(n) ||
        !target(n.resource, t) ||
        data.id !== t.messageId ||
        (data["@odata.id"] !== undefined && !target(data["@odata.id"], t))
      )
        return null;
      // No monotonic version inferred from an ETag. Without one use the
      // event ID so two separate edits cannot collapse into a permanent hint.
      const semantic = noticeHash(
        "graph.hint/v1",
        n.changeType,
        data["@odata.etag"] ?? n.id,
      );
      if (events.has(n.id) && events.get(n.id) !== semantic) return null;
      events.set(n.id, semantic);
    }
    // Persist identity per notification even if Graph regroups batches.
    // The synthetic envelope digest is never the deduplication boundary.
    const members = [...events.keys()].sort().map((id) => ({
      delivery: noticeHash("graph.delivery/v1", scope, id),
      semantic: noticeHash("graph.semantic/v1", scope, events.get(id)!),
    }));
    if (members.length === 1) return members[0]!;
    return {
      members,
      delivery: noticeHash(...members.map((m) => m.delivery)),
      semantic: noticeHash(...members.map((m) => m.semantic)),
    };
  } catch {
    return null;
  }
}

function path(t: Trust) {
  return "users/" + t.userId + "/mailFolders/" + t.folderId + "/messages/delta";
}

// Validate the literal path and token envelope before use. URL parsing and
// reserialization can silently normalize traversal or mutate opaque tokens.
function scopedLink(t: Trust, url: string, token: "skip" | "delta") {
  const prefix =
    "https://graph.microsoft.com/v1.0/" + path(t) + "?$" + token + "token=";
  if (
    typeof url !== "string" ||
    url.length > 2048 ||
    !url.startsWith(prefix) ||
    !/^[A-Za-z0-9._~+/=-]+$/.test(decodeURIComponent(url.slice(prefix.length)))
  )
    invalid();
  return url;
}

export function plan(t: Trust, p: Progress): ReadPlan {
  policy(t);
  if (
    typeof p.reset !== "boolean" ||
    (p.reset && p.cursor !== null) ||
    (p.cursor === null && p.checkpoint !== null) ||
    (p.checkpoint !== null && !digest.safeParse(p.checkpoint).success)
  )
    invalid();
  const cursor = p.cursor === null ? null : scopedLink(t, p.cursor, "delta");
  const next = p.page === null ? null : scopedLink(t, p.page, "skip");
  const continuation = next ?? cursor;
  if (continuation)
    return { path: continuation, params: new URLSearchParams() };
  return {
    path: path(t),
    params: new URLSearchParams({ $select: "id,changeKey" }),
  };
}

const row = z.strictObject({
  id: identifier,
  "@odata.type": messageType.optional(),
  "@odata.etag": etag.optional(),
  changeKey: z
    .string()
    .regex(/^[A-Za-z0-9+/_-]{1,512}={0,2}$/)
    .optional(),
  "@removed": z
    .strictObject({ reason: z.enum(["deleted", "changed"]) })
    .optional(),
});
const page = z.strictObject({
  value: z.array(row).max(256),
  "@odata.context": z
    .literal("https://graph.microsoft.com/v1.0/$metadata#Collection(message)")
    .optional(),
  "@odata.nextLink": z.string().max(2048).optional(),
  "@odata.deltaLink": z.string().max(2048).optional(),
});

// A folder delta is unordered and may repeat rows. Never choose the last
// competing version, or infer deletion from a move out of this folder.
export function project(t: Trust, p: Progress, input: unknown): FeedPage {
  plan(t, p);
  if (!bounded(input, 256)) invalid();
  const parsed = page.safeParse(input);
  if (!parsed.success) invalid();
  const rawNext = parsed.data["@odata.nextLink"];
  const rawCursor = parsed.data["@odata.deltaLink"];
  if ((rawNext === undefined) === (rawCursor === undefined)) invalid();
  const next = rawNext === undefined ? null : scopedLink(t, rawNext, "skip");
  const cursor =
    rawCursor === undefined ? null : scopedLink(t, rawCursor, "delta");
  if (next !== null && next === p.page) invalid();
  let evidence: string | null = null;
  let tag: string | undefined;
  for (const item of parsed.data.value) {
    if (item["@removed"]) {
      if (item.changeKey !== undefined || item.id === t.messageId) invalid();
      continue;
    }
    if (!item.changeKey) invalid();
    if (item.id !== t.messageId) continue;
    const current = noticeHash(
      "graph.revision/v1",
      t.tenantId,
      t.userId,
      t.folderId,
      item.id,
      item.changeKey,
      item["@odata.etag"] ?? "",
    );
    if (evidence !== null && evidence !== current) invalid();
    if (item["@odata.etag"] !== undefined) {
      if (tag !== undefined && tag !== item["@odata.etag"]) invalid();
      tag = item["@odata.etag"];
    }
    evidence = current;
  }
  return { next, cursor, evidence };
}
