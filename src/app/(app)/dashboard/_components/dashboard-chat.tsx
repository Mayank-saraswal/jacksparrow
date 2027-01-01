"use client";
import { useAuth } from "@clerk/nextjs";
import { useTurnJournal, stopRequest } from "@/hooks/use-turn-journal";
import {
  working as isWorking,
  wakeTurns,
  position,
  currentTarget,
  label,
  redirectPhrase,
  stopPhrase,
  type Target,
  type TurnRow,
} from "@/lib/turn-recovery";
import { TurnUnavailable, sendTurn, type Attempt } from "@/lib/turn-client";
import { useState, useEffect, useRef } from "react";
import { ArrowUp, Paperclip, X, ArrowUpRight } from "@phosphor-icons/react";
import Link from "next/link";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import { api } from "@/trpc/react";
import { ChatWelcome, ChatShortcuts } from "./chat-home";
import "./chat-home.css";
import { takeLandingDraft } from "@/lib/landing-draft";

interface Msg {
  role: "user" | "assistant";
  content: string;
}
export function DashboardChat(props: {
  firstName: string;
  initialMessages?: Msg[];
  conversationId?: string;
}) {
  const { userId, orgId, sessionId, isLoaded } = useAuth();
  const identity = JSON.stringify([userId, orgId, sessionId]);
  const initial = useRef<string | null>(null);
  if (isLoaded === false || !userId)
    return <p role="status">Checking chat access…</p>;
  initial.current ??= identity;
  return (
    <Conversation
      key={identity}
      {...(initial.current === identity ? props : { firstName: "" })}
    />
  );
}
function Conversation({
  firstName,
  initialMessages = [],
  conversationId: initial,
}: {
  firstName: string;
  initialMessages?: Msg[];
  conversationId?: string;
}) {
  const request = useRef<AbortController | null>(null);
  const [messages, setMessages] = useState(initialMessages);
  const [thread, setThread] = useState(initial);
  const attempt = useRef<Attempt | null>(null);
  const journal = useTurnJournal(thread);
  const [local, track] = useState<TurnRow>();
  const row = journal?.items.find(isWorking);
  const remote = currentTarget(journal ?? undefined, thread);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [picked, setPicked] = useState("");
  const [reading, setReading] = useState(false);
  const [file, setFile] = useState<{ name: string; text: string }>();
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null),
    ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (initial) return;
    const draft =
      new URLSearchParams(location.search).get("mail") === "priorities"
        ? "Summarize my priority emails"
        : takeLandingDraft();
    if (draft) {
      setInput(draft);
      ta.current?.focus();
    }
  }, [initial]);
  const utils = api.useUtils();
  const feed = api.assistant.list.useQuery();
  const history = api.chat.getConversation.useQuery(
    { conversationId: thread ?? "" },
    { enabled: Boolean(thread) && !busy },
  );
  useEffect(() => {
    if (history.error) {
      setMessages([]);
      return;
    }
    if (
      !busy &&
      history.data?.id === thread &&
      history.data &&
      !history.isFetching
    )
      setMessages(history.data.messages as Msg[]);
  }, [history.data, history.error, history.isFetching, busy, thread]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages]);
  const empty = !messages.length;
  const foreground =
    local && (!row || (local.id === row.id && local.version > row.version))
      ? local
      : row;
  const control =
    thread &&
    journal !== null &&
    !journal?.ambiguous &&
    !(journal?.task && (row || local)) &&
    (!local || !row || local.id === row.id) &&
    (journal?.items.filter(isWorking).length ?? 0) < 2
      ? foreground
        ? foreground.canStop
          ? position(foreground)
          : undefined
        : remote
      : undefined;
  const [stopping, wait] = useState(false);
  useEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [],
  );
  useEffect(() => {
    if (journal && thread && !busy)
      void utils.chat.getConversation.invalidate({ conversationId: thread });
  }, [journal, thread, busy, utils]);
  async function stop(t: Target) {
    if (!thread || stopping) return;
    wait(true);
    try {
      await stopRequest(thread, t);
      if (attempt.current?.id === t.id) {
        attempt.current = null;
        request.current?.abort();
        request.current = null;
        setBusy(false);
        track(undefined);
      }
      setMessages((m) => m.filter((x) => x.content));
      setError("Stopped.");
      void utils.chat.invalidate();
      void utils.pending.invalidate();
      void utils.assistant.list.invalidate();
    } catch {
      setError("Couldn’t confirm a stop. Check the latest reply and Activity.");
      wakeTurns();
    } finally {
      wait(false);
    }
  }
  const tasks = feed.data?.tasks ?? [];
  const updates =
    feed.data?.prefs?.notify === false ? [] : (feed.data?.events ?? []);
  const working = tasks.filter((t) =>
    ["running", "queued", "verifying"].includes(t.state),
  ).length;
  const waiting = tasks.filter((t) => t.state === "waiting_for_approval");
  async function send(replace = false) {
    const content = input.trim();
    if (!content || stopping || reading) return;
    const steer = replace || redirectPhrase(content);
    if (steer || stopPhrase(content)) {
      if (!control || !thread || file) {
        setError("Choose one current request or open Activity.");
        return;
      }
      if (!steer) {
        setInput("");
        return stop(control);
      }
    }
    if (busy && !steer) return;
    if (steer) {
      request.current?.abort();
      attempt.current = null;
      track(undefined);
    }

    const user: Msg = { role: "user", content };
    const next = [...messages.filter((m) => m.content), user];
    const controller = new AbortController();
    request.current = controller;
    const timeout = setTimeout(() => controller.abort(), 42000);
    setBusy(true);
    setError("");
    setInput("");
    setPicked("");
    setMessages([...next, { role: "assistant", content: "" }]);
    try {
      const res = await sendTurn(attempt, {
        signal: controller.signal,
        observe(turn) {
          if (request.current === controller) track(turn);
        },
        onAccepted(id) {
          if (request.current !== controller) return;
          if (!thread) {
            setThread(id);
            window.history.replaceState(
              {},
              "",
              "/dashboard/c/" + encodeURIComponent(id),
            );
          }
        },
        body: JSON.stringify({
          messages: [user],
          redirect: steer ? control : undefined,
          draftRef:
            !steer && messages.at(-1)?.role === "assistant"
              ? messages
                  .at(-1)
                  ?.content.match(/Draft ref ([a-f0-9-]{36})$/)?.[1]
              : undefined,
          attachment: file?.text,
          conversationId: thread,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      if (request.current !== controller) return;
      if (!res.ok || !res.body) throw Error("Request failed");
      const id = res.headers.get("x-conversation-id");
      if (id && !thread) {
        setThread(id);
        window.history.replaceState({}, "", "/dashboard/c/" + id);
      }
      setFile(undefined);
      const answer = await res.text();
      if (!answer) throw Error("No response");
      if (controller !== request.current) return;
      setMessages([...next, { role: "assistant", content: answer }]);
      attempt.current = null;
    } catch (error) {
      if (controller !== request.current) return;
      setError(
        error instanceof TurnUnavailable
          ? error.message
          : "Couldn’t confirm a result. Check Activity before retrying.",
      );
      setMessages(
        (attempt.current?.accepted ? next : messages).filter((m) => m.content),
      );
      if (!attempt.current?.accepted) setInput((draft) => draft || content);
      if (error instanceof TurnUnavailable) attempt.current = null;
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) {
        track(undefined);
        wakeTurns();
        request.current = null;
        setBusy(false);
        void utils.chat.invalidate();
        void utils.assistant.list.invalidate();
        void utils.pending.invalidate();
      }
    }
  }
  return (
    <main id="tour-chat" className="flex h-full min-h-0 flex-col">
      <nav aria-label="Assistant" className="px-5 pt-3 text-sm md:px-8">
        <Link
          href="/dashboard?room=roster"
          className="hover:bg-muted inline-flex min-h-10 items-center gap-2 rounded-full border px-4 font-medium"
        >
          <span className="bg-primary size-2 rounded-full" aria-hidden="true" />{" "}
          Hedwigs · Bots
        </Link>
      </nav>
      {(!empty || !!working || !!waiting.length) && (
        <header className="text-muted-foreground flex items-center justify-between px-5 py-3 text-xs md:px-8 md:py-5">
          <span>{empty ? "New chat" : "Conversation"}</span>
          <Link href="/activity" className="flex items-center gap-2">
            {!!working && (
              <span className="bg-primary size-2 rounded-full motion-safe:animate-pulse" />
            )}
            {working
              ? working + " working"
              : waiting.length
                ? waiting.length + " to review"
                : "Activity"}
            <ArrowUpRight size={14} />
          </Link>
        </header>
      )}
      {!empty && (
        <div className="min-h-0 flex-1 overflow-y-auto px-5">
          <div className="mx-auto max-w-2xl py-4">
            {messages.map((m, i) =>
              m.role === "user" ? (
                <div
                  key={i}
                  className="bg-muted my-6 ml-auto w-fit max-w-[85%] rounded-3xl rounded-br-md px-5 py-3 [overflow-wrap:anywhere] whitespace-pre-wrap"
                >
                  {m.content}
                </div>
              ) : (
                <div key={i} className="prose-answer mb-7 text-[15px]">
                  {m.content.includes("Draft for review ·") ? (
                    <div
                      role="status"
                      className="[overflow-wrap:anywhere] whitespace-pre-wrap"
                    >
                      {m.content.replace(/\n\nDraft ref [a-f0-9-]{36}$/, "")}
                    </div>
                  ) : m.content ? (
                    <Markdown
                      remarkPlugins={[gfm]}
                      components={{
                        img: ({ alt }) => <span>{alt}</span>,
                        a: ({ href, children }) => (
                          <a href={href} target="_blank" rel="noreferrer">
                            {children}
                          </a>
                        ),
                      }}
                    >
                      {m.content}
                    </Markdown>
                  ) : (
                    <span
                      role="status"
                      className="text-muted-foreground motion-safe:animate-pulse"
                    >
                      Working…
                    </span>
                  )}
                </div>
              ),
            )}

            {waiting.some(
              (t) => t.kind !== "approval" && t.conversationId === thread,
            ) && (
              <Link href="/automations" className="text-primary">
                Review automation →
              </Link>
            )}
            <div ref={end} />
          </div>
        </div>
      )}
      <div className={empty ? "letter-home" : "letter-footer"}>
        <div className="letter-column">
          {empty && <ChatWelcome firstName={firstName} />}
          {!thread && !busy && journal?.items[0] && (
            <Link
              className="block py-2 text-sm underline"
              href={
                "/dashboard/c/" +
                encodeURIComponent((row ?? journal.items[0]).conversation)
              }
            >
              {row ? "Open ongoing chat" : "Open recent chat"}
            </Link>
          )}
          {thread && journal === null && (
            <p role="status">
              Can’t sync this chat.{" "}
              <button onClick={wakeTurns} className="underline">
                Reconnect
              </button>
            </p>
          )}
          {thread &&
            journal?.items[0] &&
            !busy &&
            !row &&
            ["review", "failed", "expired", "canceled"].includes(
              journal.items[0].state,
            ) &&
            !error && (
              <p role="status">
                {journal.items[0].state === "canceled"
                  ? "Stopped."
                  : "Couldn’t verify this request. Check Activity before retrying."}
              </p>
            )}
          {thread && (control ?? row) && (
            <div
              className="flex flex-wrap items-center gap-3 py-2 text-sm"
              role="status"
            >
              {row && !busy && (
                <span>
                  {row.state === "queued" ? "Waiting to start…" : "Working…"}
                </span>
              )}
              {control ? (
                <>
                  <button
                    className="min-h-10 underline"
                    disabled={stopping}
                    onClick={() => void stop(control)}
                  >
                    {label(control)}
                  </button>
                  {input.trim() && !file && (
                    <button
                      className="min-h-10 underline"
                      disabled={stopping}
                      onClick={() => void send(true)}
                    >
                      Stop and send instead
                    </button>
                  )}
                </>
              ) : (
                <span>
                  Check Activity before retrying. Work may already have started.
                </span>
              )}
            </div>
          )}
          {!!error && (
            <p role="alert" className="text-destructive mb-2 text-sm">
              {error}
            </p>
          )}
          <div className="letter-composer">
            {file && (
              <button
                aria-label={"Remove " + file.name}
                disabled={busy}
                className="bg-muted flex min-h-10 max-w-full items-center gap-2 rounded-xl px-3 py-2 text-xs"
                onClick={() => setFile(undefined)}
              >
                <span className="truncate">{file.name}</span>
                <X className="shrink-0" />
              </button>
            )}
            <textarea
              ref={ta}
              aria-label="Message Hedwigs"
              rows={2}
              maxLength={16000}
              value={input}
              placeholder={
                empty ? "What can I take off your plate?" : "Message Hedwigs…"
              }
              className="letter-input"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <div className="flex items-center justify-between">
              <label className="letter-attach">
                <Paperclip size={19} aria-hidden />{" "}
                {reading ? "Reading…" : "Attach"}
                <input
                  disabled={busy || reading}
                  aria-label="Attach text file"
                  className="sr-only"
                  type="file"
                  accept=".txt,.csv,.md"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    if (f.size > 24000 || !/[.](txt|csv|md)$/i.test(f.name)) {
                      setError("Choose a TXT, Markdown or CSV up to 24 KB.");
                      return;
                    }
                    setError("");
                    setReading(true);
                    try {
                      setFile({ name: f.name, text: await f.text() });
                    } catch {
                      setError("Couldn’t read this file. Try another one.");
                    } finally {
                      setReading(false);
                    }
                  }}
                />
              </label>
              {busy && !control && (
                <button
                  type="button"
                  className="text-sm underline"
                  onClick={() => request.current?.abort()}
                >
                  Stop waiting
                </button>
              )}
              <button
                aria-label="Send"
                disabled={
                  stopping ||
                  (busy && !redirectPhrase(input) && !stopPhrase(input)) ||
                  reading ||
                  !input.trim()
                }
                onClick={() => void send()}
                className="letter-send"
              >
                <ArrowUp weight="bold" size={20} />
              </button>
            </div>
          </div>
          {empty && !!updates.length && (
            <Link href="/activity" className="letter-event">
              <span aria-hidden />
              <span>{updates[0]?.message}</span>
              <ArrowUpRight size={17} aria-hidden />
            </Link>
          )}
          {empty && (
            <ChatShortcuts
              locked={reading || !!file || (!!input.trim() && input !== picked)}
              onPick={(prompt) => {
                setPicked(prompt);
                setInput(prompt);
                ta.current?.focus();
              }}
            />
          )}
        </div>
      </div>
    </main>
  );
}
