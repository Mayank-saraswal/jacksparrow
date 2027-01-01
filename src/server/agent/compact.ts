import "server-only";
import type { ModelMessage } from "ai";

// A conservative, model-independent engineering envelope, not a tokenizer or
// a price estimate. Count one input unit per UTF-8 byte, including escaping.
// The paid gateway enforces its own independent lower model and cost limits.
export function contextMode() {
  const mode = process.env.HEDWIGS_CONTEXT_MODE;
  return mode === "compact" || mode === "shadow" ? mode : "off";
}
export const wireBytes = (v: unknown) =>
  Buffer.byteLength(JSON.stringify(v), "utf8");
const maxWindow = 96 * 1024;
const overhead = 4096;
class BeforeDispatch extends Error {}
export function contextDeclined(err: unknown) {
  // Only a local error instance, never provider-supplied string metadata.
  for (let depth = 0; depth < 4 && err instanceof Error; depth++) {
    if (err instanceof BeforeDispatch) return true;
    err = err.cause;
  }
  return false;
}
function invalid(): never {
  throw new BeforeDispatch(
    "Context incomplete or too large. Narrow the request and try again.",
  );
}

// Called on the actual serialized SDK body on every generation step, after
// system/tool/schema expansion and before network access or paid reservation.
export function checkEnvelope(
  body: unknown,
  url?: Parameters<typeof fetch>[0],
) {
  if (contextMode() !== "compact") return;
  if (url) {
    const path = new URL(
      typeof url === "string" || url instanceof URL ? url : url.url,
    ).pathname;
    if (path === "/v1/embeddings") return;
    if (!["/v1/chat/completions", "/v1/responses"].includes(path)) invalid();
  }
  if (typeof body !== "string" || Buffer.byteLength(body) > maxWindow)
    invalid();
  let parsed: unknown;
  try {
    parsed = JSON.parse(body) as unknown;
  } catch {
    invalid();
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) invalid();
  const request = parsed as {
    messages?: unknown;
    input?: unknown;
    max_output_tokens?: unknown;
    max_completion_tokens?: unknown;
    max_tokens?: unknown;
  };
  if (!Array.isArray(request.messages) && !Array.isArray(request.input))
    invalid();
  const reserve =
    request.max_output_tokens ??
    request.max_completion_tokens ??
    request.max_tokens ??
    8192;
  if (
    typeof reserve !== "number" ||
    !Number.isSafeInteger(reserve) ||
    reserve < 1 ||
    Buffer.byteLength(body) + reserve + overhead > maxWindow
  )
    invalid();
}

// Reserve synchronously before the executor reaches its first await.
// Tool histories can only be validated as pairs on the next SDK step.
export function toolGuard() {
  const seen = new Set<string>();
  return (id: string) => {
    if (contextMode() !== "compact") return;
    if (
      typeof id !== "string" ||
      !id.trim() ||
      seen.has(id) ||
      id.length > 512 ||
      seen.size >= 64
    )
      throw Error("Tool request unavailable. Please try again.");
    seen.add(id);
  };
}

// A user turn, its assistant steps and their tool replies are indivisible.
// Preserve all system messages and the complete current request. Never trim
// the current chain or borrow a result from a different call.
export function compactMessages(
  messages: ModelMessage[],
  byteBudget: number,
): ModelMessage[] {
  if (!Number.isSafeInteger(byteBudget) || byteBudget < 2) invalid();
  const prefix: ModelMessage[] = [],
    turns: ModelMessage[][] = [];
  const pending = new Map<string, string>(),
    seen = new Set<string>();
  for (const m of messages) {
    if (m.role === "system") {
      if (turns.length) invalid();
      prefix.push(m);
      continue;
    }
    if (pending.size && m.role !== "tool") invalid();
    if (m.role === "user") turns.push([]);
    const turn = turns.at(-1);
    if (!turn) invalid();
    if (m.role === "assistant" && Array.isArray(m.content)) {
      for (const part of m.content) {
        if (part.type === "tool-result") invalid();
        if (part.type !== "tool-call") continue;
        if (!part.toolCallId || !part.toolName || seen.has(part.toolCallId))
          invalid();
        seen.add(part.toolCallId);
        pending.set(part.toolCallId, part.toolName);
      }
    }
    if (m.role === "tool") {
      if (!m.content.length) invalid();
      for (const part of m.content) {
        if (
          part.type !== "tool-result" ||
          !pending.has(part.toolCallId) ||
          pending.get(part.toolCallId) !== part.toolName
        )
          invalid();
        pending.delete(part.toolCallId);
      }
    }
    turn.push(m);
  }
  if (pending.size || !turns.length) invalid();
  if (wireBytes(messages) <= byteBudget) return messages;
  let kept = turns.pop()!;
  if (wireBytes([...prefix, ...kept]) > byteBudget) invalid();
  for (const turn of turns.reverse()) {
    if (wireBytes([...prefix, ...turn, ...kept]) > byteBudget) break;
    kept = [...turn, ...kept];
  }
  return [...prefix, ...kept];
}
