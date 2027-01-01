// Transport-neutral. The server owns the durable journal. Clients retain only
// opaque positions, and treat any push as a hint to re-authorize and read.
export type Cursor = { id: string; version: number };
export type Target =
  | Cursor
  | (Cursor & { kind: "work" })
  | (Cursor & { kind: "approval"; action: string });
export type TurnRow = Cursor & {
  state: string;
  conversation: string;
  canStop: boolean;
};
export type Snapshot = {
  items: TurnRow[];
  next: string | null;
  task: Target | null;
  ambiguous?: boolean;
};
export const working = (r: TurnRow) =>
  r.state === "queued" || r.state === "running";
export const redirectPhrase = (s: string) =>
  /^(?:pehle wali rok do,? sirf summary|stop (?:the )?(?:previous|current) (?:one|request|task),? (?:just|only) (?:a )?summary)[.!]?$/i.test(
    s.trim(),
  );
export const stopPhrase = (s: string) =>
  /^(?:pehle wali rok do|is (?:run|task|request) ko (?:stop karo|rok do)|stop (?:this (?:run|task|request)|(?:the )?(?:current|previous) (?:request|task|run)))[.!]?$/i.test(
    s.trim(),
  );
export function position(row: TurnRow): Cursor {
  return { id: row.id, version: row.version };
}
export const discovery = (
  room?: string,
  before?: string,
  audience?: number,
  active = false,
) =>
  "/api/chat?resume=1" +
  (room ? "&conversationId=" + encodeURIComponent(room) : "") +
  (before ? "&before=" + encodeURIComponent(before) : "") +
  (audience ? "&audience=" + audience : "") +
  (active ? "&active=1" : "");
export function stopPath(room: string, t: Target) {
  return (
    "/api/chat?requestId=" +
    encodeURIComponent(t.id) +
    "&conversationId=" +
    encodeURIComponent(room) +
    "&version=" +
    t.version +
    ("kind" in t
      ? "&kind=" +
        t.kind +
        (t.kind === "approval" ? "&action=" + encodeURIComponent(t.action) : "")
      : "")
  );
}
// Volatile invalidation counter only. A hint can race an older HTTP 304.
let invalidation = 0;
const listeners = new Set<() => void>();
export function onTurn(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function wakeTurns() {
  invalidation++;
  for (const fn of [...listeners]) fn();
}
export const delayFor = (n: number, background = false, cap = 13000) =>
  Math.round(
    (background ? 25000 : Math.min(cap, 1000 * 2 ** Math.min(n, 4))) *
      (0.9 + Math.random() * 0.2),
  );

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const off = onTurn(finish);
    const timer = setTimeout(finish, ms);
    function finish() {
      off();
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
    signal.addEventListener("abort", finish, { once: true });
    if (signal.aborted) finish();
  });
}
export async function finalTurn(
  first: Response,
  id: string,
  signal: AbortSignal,
  read: (after: string) => Promise<Response>,
  observe?: (turn: TurnRow) => void,
) {
  let checked = invalidation;
  let response = first,
    cursor = 0,
    quiet = 0,
    room = "",
    latest = 0,
    recoveries = 0;
  for (;;) {
    if (signal.aborted) throw Error("Disconnected");
    const h = response.headers;
    const version = Number(h.get("x-turn-version") ?? cursor);
    const accepted = h.get("x-conversation-id");
    if (
      (h.has("x-request-id") && h.get("x-request-id") !== id) ||
      (room && accepted && room !== accepted) ||
      !Number.isSafeInteger(version) ||
      version < cursor
    )
      throw Error("Turn changed");
    if (accepted) room = accepted;
    if (response.status !== 202 && response.status !== 304) {
      if (response.status !== 200) return response;
      if (!room || (cursor > 0 && h.has("x-turn-state") && version <= cursor))
        throw Error("Stale answer");
      try {
        const body = await response.text();
        if (
          signal.aborted ||
          !body.trim() ||
          (h.has("x-turn-bytes") &&
            new TextEncoder().encode(body).length !==
              Number(h.get("x-turn-bytes")))
        )
          throw Error("Incomplete response");
        return new Response(body, { headers: h });
      } catch (error) {
        if (signal.aborted || recoveries++ >= 1) throw error;
        response = await read("");
        continue;
      }
    }
    if (response.status === 304 && version !== cursor) {
      if (recoveries++ >= 1) throw Error("Cursor gap");
      response = await read("");
      continue;
    }
    if (version > cursor) quiet = 0;
    cursor = version;
    if (
      room &&
      version > 0 &&
      (response.status === 202 || h.has("x-can-stop"))
    ) {
      observe?.({
        id,
        conversation: room,
        version,
        canStop: h.get("x-can-stop") === "1",
        state: h.get("x-turn-state") ?? "queued",
      });
    }
    const hidden = typeof document !== "undefined" && document.hidden;
    // A visible in-flight answer needs a tighter bound when LISTEN drops.
    // Keep background and idle journal polling unchanged.
    if (checked === invalidation) {
      await wait(delayFor(quiet++, hidden, 8000), signal);
    }
    // Coalesce bursts of stale, duplicate or out-of-order notifications.
    const rest = 350 - (Date.now() - latest);
    if (rest > 0) await new Promise<void>((done) => setTimeout(done, rest));
    if (signal.aborted) throw Error("Disconnected");
    checked = invalidation;
    latest = Date.now();
    response = await read(cursor ? String(cursor) : "");
  }
}

// A missed hint cannot strand an observer. Re-read the head on every
// reconnect, keep one read in flight and collapse a burst into one trailing read.
export function watchJournal(
  load: () => Promise<Snapshot>,
  publish: (snapshot: Snapshot | null) => void,
  background: () => boolean = () => false,
) {
  let disposed = false,
    inFlight = false,
    dirty = false,
    waiting = 0,
    last = "",
    attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const versions = new Map<string, number>();
  function schedule(delay: number) {
    if (disposed) return;
    clearTimeout(timer);
    timer = setTimeout(() => void refresh(), delay);
  }
  function hint() {
    if (inFlight) dirty = true;
    else if (!dirty) {
      dirty = true;
      schedule(140);
    }
  }
  async function refresh() {
    if (disposed || inFlight) return;
    inFlight = true;
    dirty = false;
    try {
      const page = await load();
      if (disposed) return;
      if (
        !Array.isArray(page.items) ||
        page.items.length > 32 ||
        new Set(page.items.map((r) => r.id)).size !== page.items.length ||
        page.items.some(
          (x) =>
            !Number.isSafeInteger(x.version) ||
            x.version < (versions.get(x.id) ?? 1),
        )
      )
        throw Error("Refresh needed");
      versions.clear();
      for (const x of page.items) versions.set(x.id, x.version);
      const stamp = JSON.stringify(page);
      waiting = page.items.some(working) || !!page.task ? 1 : 0;
      if (stamp !== last) {
        last = stamp;
        attempt = 0;
        publish(page);
      }
    } catch {
      if (!disposed) {
        last = "";
        waiting = 1;
        publish(null);
      }
    } finally {
      inFlight = false;
      schedule(
        dirty
          ? 140
          : waiting
            ? delayFor(attempt++, background())
            : 45000 + Math.random() * 10000,
      );
      dirty = false;
    }
  }
  const off = onTurn(hint);
  void refresh();
  return () => {
    off();
    disposed = true;
    clearTimeout(timer);
  };
}
export function currentTarget(
  snapshot: Snapshot | undefined,
  room: string | undefined,
): Target | undefined {
  if (!room || !snapshot || snapshot.ambiguous) return;
  const active = snapshot.items.filter(
    (x) => working(x) && x.conversation === room,
  );
  if (active.length)
    return !snapshot.task && active.length === 1 && active[0]!.canStop
      ? position(active[0]!)
      : undefined;
  return snapshot.task ?? undefined;
}
export function label(t: Target) {
  return "kind" in t
    ? t.kind === "approval"
      ? "Stop draft"
      : "Stop report"
    : "Stop request";
}
