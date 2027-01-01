import {
  finalTurn,
  wakeTurns,
  discovery,
  stopPath,
  type Target,
  type Snapshot,
  type TurnRow,
} from "../../src/lib/turn-recovery.ts";
import { createTRPCUntypedClient, httpBatchLink } from "@trpc/client";
import superjson from "superjson";

// Only known terminal states become actionable notices. Keep uncertain
// outcomes on the existing reconciliation path.
export class TurnUnavailable extends Error {}
function checkCapacity(response: Response) {
  if (
    response.status !== 409 ||
    response.headers.get("x-turn-state") !== "failed"
  )
    return;
  const notice = response.headers.get("x-turn-notice");
  if (notice === "busy")
    throw new TurnUnavailable(
      "The service is busy. I couldn’t complete this request.",
    );
  if (notice === "budget")
    throw new TurnUnavailable(
      "This request reached its usage limit. Try a narrower request.",
    );
}

export type Message = { role: string; content: string };
export type Task = {
  routine?: import("../../src/lib/report-routine").RoutineView;
  watchStatus?: string;
  canRetryWatch?: boolean;
  canCheckBooking?: boolean;
  canCheckSent?: boolean;
  conversationId?: string | null;
  id: string;
  goal: string;
  state: string;
  kind: string;
  result?: string;
  version: number;
  paused: boolean;
  timeZone: string;
  wakeAt: Date | null;
  expiresAt: Date;
  scope: {
    choice?: string;
    at?: string;
    cents?: number;
    source?: string;
    sender?: string;
    threadId?: string;
    repository?: string;
    documentId?: string;
    phrase?: string;
    company?: string;
    jobId?: string;
    stop?: string;
    everyHours?: number;
    cadence?: string;
  };
};
export type Draft = {
  conversationId?: string | null;
  channel?: string;
  id: string;
  summary: string;
  account: string;
  draftPayload: Record<string, unknown>;
  expiresAt: Date | null;
};
export type Feed = {
  tasks: Task[];
  events: { id: string; message: string; delivery: string }[];
  prefs: {
    notify: boolean;
    scheduledMailAlerts?: boolean;
    recall: boolean;
    deliveryLinkId: string | null;
  } | null;
};
export type Memory = import("../../src/lib/memory-contract").MemoryRow;
export type Data = {
  feed: Feed;
  drafts: Draft[];
  history: { id: string; title: string }[];
};
export type Account = {
  links: { id: string; channel: string; externalChatId: string }[];
  memories: Memory[];
  workspace?: boolean;
  apps: { plugin: string; state: string }[];
};
import type { Roster, Timeline, BotChange } from "../../src/lib/bot-contract";
export type BotService = {
  list: () => Promise<Roster>;
  history: (id: string, before?: string, result?: string) => Promise<Timeline>;
  change: (body: BotChange) => Promise<{ id: string }>;
  stop: (id: string, room?: string, version?: number | null) => Promise<void>;
};
export type Turn = {
  redirect?: Target;
  observe?: (row: TurnRow) => void;
  audience?: number;
  requestId?: string;
  onAccepted?: (id: string) => void;
  reconnect?: boolean;
  signal?: AbortSignal;
  text: string;
  conversationId?: string;
  draftRef?: string;
  attachment?: string;
};
export type ReviewState = { reviewedAt: Date | null; reviewVersion: number };
export type ReviewFilter = "all" | "needsReview";
export type MailPage = {
  items: (ReviewState & {
    id: string;
    sendAt: Date;
    subject: string | null;
    recipient: string | null;
    recipientCount: number;
  })[];
  nextCursor: string | null;
};
export type Service = {
  bots?: BotService;
  discover?: (
    room?: string,
    before?: string,
    active?: boolean,
  ) => Promise<Snapshot>;
  interrupt?: (room: string, t: Target) => Promise<void>;
  reviewMail(before?: string, filter?: ReviewFilter): Promise<MailPage>;
  setMailReview(input: {
    id: string;
    reviewed: boolean;
    version: number;
  }): Promise<ReviewState>;
  load(): Promise<Data>;
  settings(): Promise<Account>;
  history(id: string): Promise<Message[]>;
  mutate(name: string, input: unknown): Promise<unknown>;
  chat(turn: Turn, onText: (s: string) => void): Promise<string>;
  live(signal: AbortSignal, refresh: () => void): Promise<void>;
};

export function origin(value: string, development = false) {
  const url = new URL(value);
  if (
    (url.protocol !== "https:" &&
      !(
        development &&
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "10.0.2.2"].includes(url.hostname)
      )) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw Error("Provide a trusted HTTPS origin");
  return url.origin;
}
export function service(
  url: string,
  getToken: () => Promise<string | null>,
  request: typeof fetch,
): Service {
  async function headers() {
    const token = await getToken();
    if (!token) throw Error("Sign in again");
    return { Authorization: "Bearer " + token };
  }
  const rpc = createTRPCUntypedClient({
    links: [
      httpBatchLink({
        url: url + "/api/trpc",
        transformer: superjson,
        headers,
        fetch: async (input, init) => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 18000);
          try {
            return await request(input as string, {
              ...init,
              redirect: "error",
              signal: controller.signal,
            });
          } finally {
            clearTimeout(timer);
          }
        },
      }),
    ],
  });
  const query = <T>(name: string, input?: unknown) =>
    rpc.query(name, input) as Promise<T>;
  async function botRequest<T>(
    path: string,
    method = "GET",
    body?: BotChange,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const r = await request(url + path, {
        method,
        headers: { ...(await headers()), "Content-Type": "application/json" },
        redirect: "error",
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      if (
        method === "DELETE"
          ? r.headers.get("x-turn-state") !== "canceled"
          : !r.ok
      )
        throw Error("Check chat access and refresh.");
      return (method === "DELETE" ? undefined : await r.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    discover: (room, before, active) =>
      botRequest<Snapshot>(discovery(room, before, undefined, active)),
    interrupt: (room, t) => botRequest(stopPath(room, t), "DELETE"),
    bots: {
      list: () => botRequest("/api/bots"),
      change: (body) => botRequest("/api/bots", "POST", body),
      history: (id, before, result) =>
        botRequest(
          "/api/bots?room=" +
            encodeURIComponent(id) +
            (before ? "&before=" + encodeURIComponent(before) : "") +
            (result ? "&result=" + encodeURIComponent(result) : ""),
        ),
      stop: (id, room, version) =>
        botRequest(
          room && version
            ? stopPath(room, { id, version })
            : "/api/chat?requestId=" + encodeURIComponent(id),
          "DELETE",
        ),
    },
    async load() {
      const [feed, drafts, history] = await Promise.all([
        query<Feed>("assistant.list"),
        query<Draft[]>("pending.list"),
        query<Data["history"]>("chat.getConversations"),
      ]);
      return { feed, drafts, history };
    },
    setMailReview: (input) =>
      rpc.mutation("scheduling.setReviewed", input) as Promise<ReviewState>,
    reviewMail: (before, filter) =>
      query<MailPage>("scheduling.reviewPage", {
        ...(before && { before }),
        ...(filter === "needsReview" && { filter }),
      }),
    async settings() {
      const [links, memories, apps, scope] = await Promise.all([
        query<Account["links"]>("channels.links"),
        query<Memory[]>("assistant.memories"),
        query<Account["apps"]>("integrations.status"),
        query<{ workspace: boolean }>("assistant.memoryScope"),
      ]);
      return { links, memories, apps, workspace: scope.workspace };
    },
    async history(conversationId) {
      return (
        await query<{ messages: Message[] }>("chat.getConversation", {
          conversationId,
        })
      ).messages;
    },
    mutate: (name, input) => rpc.mutation(name, input),
    async chat(
      {
        requestId,
        redirect,
        observe,
        onAccepted,
        audience,
        reconnect,
        conversationId,
        text,
        attachment,
        draftRef,
        signal,
      },
      onText,
    ) {
      const controller = new AbortController();
      const stop = () => controller.abort();
      if (signal?.aborted) throw Error("Stopped");
      signal?.addEventListener("abort", stop, { once: true });
      const timer = setTimeout(() => controller.abort(), 42000);
      try {
        let response: Response;
        const read = (after: string) =>
          headers().then((auth) =>
            request(
              url +
                "/api/chat?requestId=" +
                encodeURIComponent(requestId!) +
                "&after=" +
                encodeURIComponent(after),
              {
                method: "GET",
                redirect: "error",
                headers: auth,
                signal: controller.signal,
              },
            ),
          );
        try {
          response =
            requestId && reconnect
              ? await read("")
              : await request(url + "/api/chat", {
                  method: "POST",
                  signal: controller.signal,
                  redirect: "error",
                  headers: {
                    ...(await headers()),
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify({
                    requestId,
                    redirect,
                    audience,
                    messages: [{ role: "user", content: text }],
                    conversationId,
                    attachment,
                    draftRef,
                    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                  }),
                });
        } catch (e) {
          if (!requestId || controller.signal.aborted) throw e;
          response = await read("");
        }
        const accepted = response.headers.get("x-conversation-id");
        if (requestId && accepted && response.status === 202)
          onAccepted?.(accepted);
        if (requestId)
          response = await finalTurn(
            response,
            requestId,
            controller.signal,
            read,
            observe,
          );
        if (response.status === 412)
          throw new TurnUnavailable(
            "This changed before I could stop it. Check the latest reply and Activity.",
          );
        if (
          response.status === 409 &&
          response.headers.get("x-turn-state") === "canceled"
        )
          throw new TurnUnavailable("Stopped.");
        checkCapacity(response);
        const id = response.headers.get("x-conversation-id");
        if (!response.ok || !id) throw Error("Could not confirm the response");
        let textSoFar = "";
        if (response.body) {
          const reader = response.body.getReader(),
            decoder = new TextDecoder();
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            textSoFar += decoder.decode(value, { stream: true });
            if (!requestId) onText(textSoFar);
          }
          textSoFar += decoder.decode();
        } else textSoFar = await response.text();
        if (!textSoFar.trim()) throw Error("No answer");
        onText(textSoFar);
        return id;
      } finally {
        signal?.removeEventListener("abort", stop);
        clearTimeout(timer);
      }
    },
    async live(signal, refresh) {
      const res = await request(url + "/api/live", {
        signal,
        redirect: "error",
        headers: await headers(),
      });
      if (!res.ok || !res.body) throw Error("Live updates unavailable");
      if (!signal.aborted) wakeTurns();
      const reader = res.body.getReader(),
        decoder = new TextDecoder();
      let rest = "";
      while (!signal.aborted) {
        const { done, value } = await reader.read();
        if (done || signal.aborted) break;
        const frames = (rest + decoder.decode(value, { stream: true })).split(
          "\n\n",
        );
        rest = frames.pop()!.slice(-1024);
        if (
          frames.some((f) => /^data: (assistant|refresh|turn)$/.test(f.trim()))
        )
          wakeTurns();
        if (frames.some((f) => /^data: (assistant|refresh)$/.test(f.trim())))
          refresh();
      }
    },
  };
}
