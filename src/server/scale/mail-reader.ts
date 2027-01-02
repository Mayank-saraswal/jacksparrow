import "server-only";
import { z } from "zod";
import {
  possibleReplyHeaders,
  isIncomingGmail,
} from "@/server/mail/gmail-reply";
import { parseAddress } from "@/lib/email";
import { hash } from "./intent";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,192}$/);
export const historyId = z.string().regex(/^[1-9][0-9]{0,23}$/);
const headers = z
  .array(z.object({ name: z.string().max(128), value: z.string().max(2048) }))
  .max(32);
const message = z.object({
  id,
  threadId: id.optional(),
  labelIds: z.array(z.string()).max(256).optional(),
  internalDate: z
    .string()
    .regex(/^\d{13}$/)
    .optional(),
  payload: z.object({ headers: headers.optional() }).optional(),
});
const thread = z.object({ id, messages: z.array(message).min(1).max(500) });
const change = z
  .array(z.object({ message: z.object({ threadId: id }) }))
  .max(500)
  .optional();
export const changes = z.object({
  historyId,
  nextPageToken: z.string().min(1).max(2048).optional(),
  history: z
    .array(z.object({ messagesAdded: change, labelsAdded: change }))
    .max(100)
    .default([]),
});
export type Reader = (
  path: string,
  params: URLSearchParams,
) => Promise<unknown>;
export class Oversize extends Error {}
export class Gap extends Error {}
export class Inactive extends Error {}

// Enforce a byte bound before parsing even with no content-length or a
// compressed/chunked response. No body, snippets or arbitrary headers requested.
export async function readJson(response: Response, parse?: (text: string) => unknown) {
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw Object.assign(Error("Provider metadata unavailable"), {
      status: response.status,
      headers: { "retry-after": response.headers.get("retry-after") },
    });
  }
  const stream = response.body?.getReader();
  if (!stream) throw new Gap();
  let text = "",
    size = 0;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    for (;;) {
      const part = await stream.read();
      if (part.done) break;
      size += part.value.length;
      if (size > 524288) throw new Oversize();
      text += decoder.decode(part.value, { stream: true });
    }
    text += decoder.decode();
    return parse ? parse(text) : (JSON.parse(text) as unknown);
  } finally {
    await stream.cancel().catch(() => undefined);
  }
}
const fields = "id,threadId,labelIds,internalDate,payload/headers";
function metadata(mask: string) {
  const params = new URLSearchParams({ format: "metadata", fields: mask });
  for (const name of ["From", "Auto-Submitted", "Content-Type"])
    params.append("metadataHeaders", name);
  return params;
}
export type Target = {
  id: string;
  version: number;
  thread: string;
  position: number;
  batch: string | null;
  failures: number;
  since: Date;
};
type Hit = { sender: string; messageId: string; at: Date; labels: string[] };

// Gmail threads.get has no page token. If the mask isn't honoured, use a
// bounded ID-only index and page only that thread's metadata, never inbox q.
export async function inspectThread(
  t: Target,
  read: Reader,
  details: number,
  accept: (hit: Hit) => Promise<number>,
  observed?: (ids: string[]) => void,
) {
  const path = "threads/" + id.parse(t.thread);
  let raw;
  try {
    raw = await read(path, metadata("id,messages(" + fields + ")"));
  } catch (e) {
    if (!(e instanceof Oversize)) throw e;
    details--;
    raw = await read(
      path,
      new URLSearchParams({
        format: "minimal",
        fields: "id,messages(id,labelIds)",
      }),
    );
  }
  const result = thread.parse(raw);
  if (result.id !== t.thread) throw new Gap();
  const all = result.messages;
  if (
    new Set(all.map((m) => m.id)).size !== all.length ||
    all.some((m) => m.threadId !== undefined && m.threadId !== t.thread)
  )
    throw new Gap();
  all.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (observed) {
    if (all.some((m) => m.threadId !== t.thread)) throw new Gap();
    observed(all.map((m) => m.id));
  }
  const batch = hash(all.map((m) => [m.id, m.labelIds]));
  const start = batch === t.batch ? t.position : 0;
  const hits: Hit[] = [];
  let next = 0,
    incomplete = false;
  for (let n = start; n < all.length; n++) {
    let m = all[n]!;
    if (
      m.labelIds &&
      (!m.labelIds.includes("INBOX") ||
        m.labelIds.some((l) => ["SENT", "SPAM", "TRASH", "DRAFT"].includes(l)))
    )
      continue;
    if (m.internalDate && Number(m.internalDate) <= t.since.getTime()) continue;
    if (!m.internalDate || !m.payload?.headers || !m.labelIds) {
      if (details-- <= 0) {
        if (!n) throw new Gap();
        next = n;
        break;
      }
      const d = message.parse(await read("messages/" + m.id, metadata(fields)));
      if (d.id !== m.id || d.threadId !== t.thread) throw new Gap();
      m = d;
    }
    if (!m.internalDate || !m.payload?.headers || !m.labelIds) throw new Gap();
    const at = new Date(Number(m.internalDate)),
      h = m.payload.headers;
    if (+at <= +t.since || !possibleReplyHeaders(h)) continue;
    if (+at > Date.now()) {
      incomplete = true;
      continue;
    }
    // A metadata response has no child MIME parts to rule out a calendar reply.
    if (
      h.some(
        (x) =>
          x.name.toLowerCase() === "content-type" &&
          /^\s*multipart\/alternative/i.test(x.value),
      )
    ) {
      incomplete = true;
      continue;
    }
    const sender = parseAddress(
      h.find((x) => x.name.toLowerCase() === "from")!.value,
    ).email.toLowerCase();
    if (isIncomingGmail(sender, at, m.labelIds))
      hits.push({ sender, at, messageId: m.id, labels: m.labelIds });
  }
  for (const hit of hits.sort((x, y) => +x.at - +y.at))
    if (await accept(hit)) break;
  if (incomplete) throw new Gap();
  return { position: next, batch: next ? batch : null };
}
