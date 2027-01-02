import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  noticeHash,
  type Notice,
  type Progress,
  type ReadPlan,
  type FeedPage,
} from "./notice-contract";

// Narrow events.watch receipt, already established by the synthetic control
// plane. The fixed full-sync window is NOT a filter on subsequent deltas.
const id = z.string().regex(/^[0-9a-v]{5,120}$/);
const schema = z.strictObject({
  endpoint: z.url({ protocol: /^https$/ }).max(256),
  expires: z.int().positive(),
  channel: z.string().regex(/^[\w-]{1,64}$/),
  resource: z.string().regex(/^[\w-]{1,256}$/),
  tokenHash: z.string().regex(/^[a-f0-9]{64}$/),
  calendar: z.literal("primary"),
  target: id,
  since: z.iso.datetime(),
  until: z.iso.datetime(),
  metadataDeltas: z.literal(true),
});
export type Trust = Readonly<z.infer<typeof schema>>;
const uri = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
export function identity(t: Trust) {
  return noticeHash("calendar.channel/v1", t.channel);
}
export function policy(t: Trust) {
  const clean = schema.parse(t);
  const u = new URL(t.endpoint);
  const span = Date.parse(t.until) - Date.parse(t.since);
  if (
    u.href !== t.endpoint ||
    u.search ||
    u.hash ||
    u.username ||
    u.password ||
    !(span > 0 && span <= 7 * 86400000)
  )
    throw Error("Calendar scope");
  return noticeHash("calendar.metadata/v1", JSON.stringify(clean), uri);
}

// Possession of a channel secret is NOT a signature over these headers.
// No cancellation, timestamp, cursor or other fact is derived from a hint.
export async function verify(r: Request, t: Trust): Promise<Notice | null> {
  try {
    const p = policy(t);
    if (
      r.signal.aborted ||
      r.method !== "POST" ||
      r.url !== t.endpoint ||
      t.expires <= Date.now() ||
      r.headers.has("x-hub-signature-256") ||
      r.headers.has("x-slack-signature") ||
      r.headers.has("transfer-encoding") ||
      r.headers.has("content-encoding") ||
      r.headers.has("authorization") ||
      !["0", null].includes(r.headers.get("content-length"))
    )
      return null;
    const h = (k: string) => r.headers.get("x-goog-" + k) ?? "";
    const n = h("message-number"),
      state = h("resource-state"),
      token = h("channel-token");
    if (
      !/^[\w-]{43}$/.test(token) ||
      !timingSafeEqual(
        Buffer.from(noticeHash("calendar.secret/v1", token), "hex"),
        Buffer.from(t.tokenHash, "hex"),
      ) ||
      h("channel-id") !== t.channel ||
      h("resource-id") !== t.resource ||
      h("resource-uri") !== uri ||
      !["exists", "not_exists", "sync"].includes(state) ||
      !/^[1-9]\d{0,19}$/.test(n) ||
      BigInt(n) > 18446744073709551615n ||
      (n === "1") !== (state === "sync")
    )
      return null;
    if (r.body) {
      const reader = r.body.getReader();
      const deadline = AbortSignal.any([AbortSignal.timeout(2000), r.signal]);
      const cancel = () => {
        void reader.cancel().catch(() => undefined);
      };
      deadline.addEventListener("abort", cancel, { once: true });
      try {
        if (
          deadline.aborted ||
          !(await reader.read()).done ||
          deadline.aborted
        ) {
          cancel();
          return null;
        }
      } finally {
        deadline.removeEventListener("abort", cancel);
        reader.releaseLock();
      }
    }
    return {
      delivery: noticeHash("calendar.delivery/v1", t.channel, n),
      semantic: noticeHash("calendar.hint/v1", p, n, state),
    };
  } catch {
    return null;
  }
}

const opaque = z.string().regex(/^[\x21-\x7e]{1,2048}$/);
export function plan(t: Trust, p: Progress): ReadPlan {
  policy(t);
  if (
    t.expires <= Date.now() ||
    (!p.cursor && p.checkpoint) ||
    (p.reset && (p.cursor || p.checkpoint))
  )
    throw Error("Calendar fence");
  const params = new URLSearchParams({
    maxResults: "25",
    singleEvents: "true",
    showDeleted: "true",
    fields:
      "items(id,status,updated,recurringEventId,originalStartTime),nextPageToken,nextSyncToken",
  });
  if (p.cursor !== null) params.set("syncToken", opaque.parse(p.cursor));
  else {
    params.set("timeMin", t.since);
    params.set("timeMax", t.until);
  }
  if (p.page !== null) params.set("pageToken", opaque.parse(p.page));
  return { path: "calendars/primary/events", params };
}
const page = z.strictObject({
  items: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[a-zA-Z0-9_-]{1,1024}$/),
        status: z.enum(["confirmed", "tentative", "cancelled"]),
        updated: z.iso.datetime({ offset: true }).optional(),
        recurringEventId: z.string().optional(),
        originalStartTime: z.object({}).optional(),
      }),
    )
    .max(25),
  nextPageToken: opaque.optional(),
  nextSyncToken: opaque.optional(),
});
export function project(t: Trust, p: Progress, input: unknown): FeedPage {
  plan(t, p);
  const { items, nextPageToken, nextSyncToken } = page.parse(input);
  if (Boolean(nextPageToken) === Boolean(nextSyncToken))
    throw Error("Calendar checkpoint");
  let evidence: string | null = null;
  for (const row of items) {
    if (row.id !== t.target) continue;
    // An exact, non-recurring tombstone is only a change fingerprint.
    if (
      row.recurringEventId !== undefined ||
      row.originalStartTime !== undefined ||
      (!row.updated && row.status !== "cancelled")
    )
      throw Error("Ambiguous event");
    const change = noticeHash(
      "calendar.change/v1",
      policy(t),
      row.id,
      row.status,
      row.updated ?? "",
    );
    if (evidence && evidence !== change) throw Error("Conflicting event");
    evidence = change;
  }
  return {
    next: nextPageToken ?? null,
    cursor: nextSyncToken ?? null,
    evidence,
  };
}
