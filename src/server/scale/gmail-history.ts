import "server-only";
import { z } from "zod";
import { signalHash } from "./connector-events";
import { Gap } from "./mail-reader";

// Gmail returns unsigned decimal strings, strictly increasing but with gaps.
// Only use the final response historyId. Pub/Sub watermarks and intermediate
// page historyIds do not establish that the scope has been checked.
export const historyNumber = z
  .string()
  .regex(/^[1-9]\d{0,19}$/)
  .refine((s) => BigInt(s) <= 18446744073709551615n);
const id = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/);
const change = z
  .array(z.strictObject({ message: z.strictObject({ id, threadId: id }) }))
  .max(500)
  .optional();
const page = z.strictObject({
  historyId: historyNumber,
  nextPageToken: z
    .string()
    .regex(/^[!-~]{1,2048}$/)
    .optional(),
  history: z
    .array(
      z.strictObject({
        id: historyNumber,
        messagesAdded: change,
        labelsAdded: change,
      }),
    )
    .max(50)
    .optional(),
});
export type Progress = {
  history_id: string;
  last_record: string | null;
  pending: string | null;
  page: string | null;
  thread: string;
  visited: string[];
  candidates: string[];
};
export async function readPage(
  c: Progress,
  read: (path: string, params: URLSearchParams) => Promise<unknown>,
) {
  const params = new URLSearchParams({
    startHistoryId: c.history_id,
    maxResults: "50",
    fields:
      "historyId,nextPageToken,history(id,messagesAdded/message(id,threadId),labelsAdded/message(id,threadId))",
  });
  params.append("historyTypes", "messageAdded");
  params.append("historyTypes", "labelAdded");
  if (c.page) params.set("pageToken", c.page);
  const response = page.parse(await read("history", params));
  const high = BigInt(response.historyId);
  let last = BigInt(c.last_record ?? c.history_id);
  if (high < last || (c.pending && high < BigInt(c.pending))) throw new Gap();
  const candidates = new Set(c.candidates);
  for (const h of response.history ?? []) {
    const rows = [...(h.messagesAdded ?? []), ...(h.labelsAdded ?? [])];
    if (!rows.length || BigInt(h.id) <= last || BigInt(h.id) > high)
      throw new Gap();
    last = BigInt(h.id);
    for (const { message: m } of rows)
      if (m.threadId === c.thread)
        candidates.add(signalHash("gmail.message/v1", m.id));
    if (candidates.size > 256) throw new Gap();
  }
  const token = response.nextPageToken ?? null,
    visited = [...c.visited];
  if (token) {
    const digest = signalHash("gmail.page/v1", token);
    if (visited.includes(digest) || visited.length >= 12) throw new Gap();
    visited.push(digest);
  }
  return {
    token,
    visited,
    last: String(last),
    candidates: [...candidates],
    high: response.historyId,
  };
}
