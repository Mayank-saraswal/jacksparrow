import { createHash } from "node:crypto";

type Hint = { delivery: string; semantic: string };
export type Notice = Hint & { members?: readonly Hint[] };
export type Progress = {
  cursor: string | null;
  page: string | null;
  reset: boolean;
  checkpoint: string | null;
};
export type ReadPlan = { path: string; params: URLSearchParams };
export type FeedPage = {
  next: string | null;
  cursor: string | null;
  evidence: string | null;
};

export function noticeHash(...fields: string[]) {
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}

export async function rawNotice(request: Request): Promise<Uint8Array> {
  const max = 96 * 1024;
  const n = request.headers.get("content-length");
  if (
    request.method !== "POST" ||
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
      request.headers.get("content-type") ?? "",
    ) ||
    (request.headers.get("content-encoding") ?? "identity").toLowerCase() !==
      "identity" ||
    (n !== null && (!/^[1-9]\d{0,4}$/.test(n) || Number(n) > max))
  )
    throw Error("notice headers");
  const reader = request.body?.getReader();
  if (!reader) throw Error("missing notice");
  const bytes = Buffer.alloc(max);
  const deadline = AbortSignal.any([AbortSignal.timeout(2500), request.signal]);
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  deadline.addEventListener("abort", cancel, { once: true });
  let size = 0;
  try {
    while (!deadline.aborted) {
      const { done, value } = await reader.read();
      if (done) {
        if (deadline.aborted || !size || (n !== null && Number(n) !== size))
          break;
        return bytes.subarray(0, size);
      }
      if (!value.byteLength || size + value.byteLength > max) break;
      bytes.set(value, size);
      size += value.byteLength;
    }
    cancel();
    throw Error("incomplete notice");
  } finally {
    deadline.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

// Count object keys from the wire and from the parser. JSON.parse silently
// collapses repeated keys, including escaped spellings of the same key.
export function noticeJSON(bytes: Uint8Array): unknown {
  const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    bytes,
  );
  return parseNotice(raw);
}
export function parseNotice(raw: string): unknown {
  let keys = -1;
  const parsed: unknown = JSON.parse(
    raw,
    function (this: unknown, k: string, v: unknown) {
      if (!Array.isArray(this)) keys++;
      if (k === "__proto__" || k === "constructor" || k === "prototype")
        throw Error("unsafe notice key");
      return v;
    },
  );
  // Scan only complete string tokens. Never rescan a sequence of escaped
  // quotes, or count a colon inside provider text as an object member.
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '"') {
      while (++i < raw.length && raw[i] !== '"') if (raw[i] === "\\") i++;
    } else if (raw[i] === ":") keys--;
  }
  if (keys !== 0) throw Error("duplicate notice key");
  return parsed;
}
