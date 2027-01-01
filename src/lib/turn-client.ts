// Keep one key until a full answer is consumed. Reconciliation only reads.
// Only known terminal states become actionable notices. Keep uncertain
// outcomes on the existing reconciliation path.
export class TurnUnavailable extends Error {}
function checkCapacity(response: Response) {
  if (response.status !== 409 || response.headers.get("x-turn-state") !== "failed") return;
  const notice = response.headers.get("x-turn-notice");
  if (notice === "busy") throw new TurnUnavailable("The service is busy. I couldn’t complete this request.");
  if (notice === "budget") throw new TurnUnavailable("This request reached its usage limit. Try a narrower request.");
}

export type Attempt = { body: string; id: string; accepted?: string };
function key() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 15) | 64;
  bytes[8] = (bytes[8]! & 63) | 128;
  const s = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return [
    s.slice(0, 8),
    s.slice(8, 12),
    s.slice(12, 16),
    s.slice(16, 20),
    s.slice(20),
  ].join("-");
}
export async function sendTurn(
  ref: { current: Attempt | null },
  init: {
    body: string;
    signal: AbortSignal;
    onAccepted?: (id: string) => void;
  },
) {
  const { body, signal } = init;
  const payload = JSON.parse(body) as Record<string, unknown>;
  const prior = ref.current;
  const retry =
    prior?.accepted &&
    payload.conversationId === prior.accepted &&
    JSON.stringify({ ...payload, conversationId: undefined }) === prior.body;
  const attempt: Attempt =
    prior && (prior.body === body || retry) ? prior : { body, id: key() };
  ref.current = attempt;
  const requestId = attempt.id;
  const url = "/api/chat?requestId=" + requestId;
  const read = (after: string) =>
    fetch(url + "&after=" + encodeURIComponent(after), {
      signal,
      cache: "no-store",
      redirect: "error",
    });
  let response: Response;
  try {
    response = attempt.accepted
      ? await read("")
      : await fetch("/api/chat", {
          method: "POST",
          signal,
          redirect: "error",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...payload, requestId }),
        });
  } catch (e) {
    if (signal.aborted) throw e;
    response = await read("");
  }
  const conversation = response.headers.get("x-conversation-id");
  if (response.status === 202 && conversation) {
    attempt.accepted = conversation;
    init.onAccepted?.(conversation);
  }
  let version = "";
  while (response.status === 202 || response.status === 304) {
    version = response.headers.get("x-turn-version") ?? version;
    await new Promise((resolve) => setTimeout(resolve, 1000));
    signal.throwIfAborted();
    response = await read(version);
  }
  checkCapacity(response);
  return response;
}
