"use client";
import { useState, useEffect, useRef } from "react";
import {
  ArrowUp,
  Paperclip,
  X,
  SunHorizon,
  BellSimple,
  EnvelopeSimple,
  ArrowUpRight,
} from "@phosphor-icons/react";
import Link from "next/link";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import { api } from "@/trpc/react";
import { Reviews } from "@/app/_components/review";

interface Msg {
  role: "user" | "assistant";
  content: string;
}
const suggestions = [
  [
    SunHorizon,
    "Plan my day",
    "Plan my day around my calendar and flag time-sensitive email.",
  ],
  [
    EnvelopeSimple,
    "Catch me up",
    "Summarize important unread emails and show what needs my attention.",
  ],
  [BellSimple, "Set a reminder", "Remind me tomorrow morning to "],
] as const;

function Bird() {
  return (
    <svg
      viewBox="0 0 120 96"
      className="mb-4 h-20 drop-shadow-[0_8px_10px_#ff651720]"
      aria-hidden
    >
      <path fill="#ffa537" d="M4 31 62 46 81 78 43 61Z" />
      <path fill="#e75115" d="m4 31 39 30 38 17-53-14Z" />
      <path fill="#ff7026" d="m28 9 48 35 5 34-28-23Z" />
      <path fill="#bd3508" d="M53 55 81 78 72 57Z" />
      <path fill="#ff8735" d="m81 78-9-21 18-28 8 23Z" />
      <path fill="#f45e13" d="m90 29 14 9 12 14-18 0Z" />
      <path fill="#b83d0c" d="m104 38 12 14-13-4Z" />
    </svg>
  );
}
export function DashboardChat({
  firstName,
  initialMessages = [],
  conversationId: initial,
}: {
  firstName: string;
  initialMessages?: Msg[];
  conversationId?: string;
}) {
  const [messages, setMessages] = useState(initialMessages);
  const [thread, setThread] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [file, setFile] = useState<{ name: string; text: string }>();
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null),
    ta = useRef<HTMLTextAreaElement>(null);
  const utils = api.useUtils();
  const feed = api.assistant.list.useQuery();
  const history = api.chat.getConversation.useQuery(
    { conversationId: thread ?? "" },
    { enabled: Boolean(thread) && !busy },
  );
  useEffect(() => {
    if (!busy && history.data && history.data.messages.length > messages.length)
      setMessages(history.data.messages as Msg[]);
  }, [history.data, busy, messages.length]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages]);
  const empty = !messages.length;
  const tasks = feed.data?.tasks ?? [];
  const updates =
    feed.data?.prefs?.notify === false ? [] : (feed.data?.events ?? []);
  const working = tasks.filter((t) =>
    ["running", "queued", "verifying"].includes(t.state),
  ).length;
  const waiting = tasks.filter((t) => t.state === "waiting_for_approval");
  async function send() {
    const content = input.trim();
    if (!content || busy) return;
    const user: Msg = { role: "user", content };
    const next = [...messages, user];
    setBusy(true);
    setError("");
    setInput("");
    setMessages([...next, { role: "assistant", content: "" }]);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [user],
          attachment: file?.text,
          conversationId: thread,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      if (!res.ok || !res.body) throw Error("Request failed");
      const id = res.headers.get("x-conversation-id");
      if (id && !thread) {
        setThread(id);
        window.history.replaceState({}, "", "/dashboard/c/" + id);
      }
      setFile(undefined);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let answer = "";
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        answer += chunk.value;
        setMessages([...next, { role: "assistant", content: answer }]);
      }
      if (!answer) throw Error("No response");
    } catch {
      setError("Couldn’t confirm a result. Check Activity before retrying.");
      setMessages(next);
      setInput(content);
    } finally {
      setBusy(false);
      void utils.chat.invalidate();
      void utils.assistant.list.invalidate();
      void utils.pending.invalidate();
    }
  }
  return (
    <main id="tour-chat" className="flex h-full min-h-0 flex-col">
      <header className="text-muted-foreground flex items-center justify-between px-5 py-3 text-xs md:px-8 md:py-5">
        <span>{empty ? "New chat" : "Conversation"}</span>
        <Link href="/activity" className="flex items-center gap-2">
          {!!working && (
            <span className="bg-primary size-2 animate-pulse rounded-full" />
          )}
          {working
            ? working + " working"
            : waiting.length
              ? waiting.length + " to review"
              : "Activity"}
          <ArrowUpRight size={14} />
        </Link>
      </header>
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
                  {m.content ? (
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
                      className="text-muted-foreground animate-pulse"
                    >
                      Thinking…
                    </span>
                  )}
                </div>
              ),
            )}
            <Reviews conversationId={thread} />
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
      <div
        className={
          empty
            ? "flex min-h-0 flex-1 flex-col items-center justify-center overflow-auto px-5 pb-[9vh]"
            : "px-4 pb-5"
        }
      >
        {empty && (
          <>
            <Bird />
            <h1 className="mb-8 text-center font-serif text-4xl tracking-[-.045em] sm:text-5xl">
              Hello, {firstName}.
            </h1>
          </>
        )}
        <div className="mx-auto w-full max-w-2xl">
          {!!error && (
            <p role="alert" className="text-destructive mb-2 text-sm">
              {error}
            </p>
          )}
          <div className="border-foreground/15 bg-card focus-within:border-foreground/30 rounded-[26px] border p-3 shadow-[0_8px_36px_-15px_#432e151f,0_2px_6px_#20150308]">
            {file && (
              <button
                className="bg-muted flex items-center gap-2 rounded-xl px-3 py-2 text-xs"
                onClick={() => setFile(undefined)}
              >
                {file.name}
                <X />
              </button>
            )}
            <textarea
              ref={ta}
              aria-label="Message Hedwigs"
              rows={empty ? 3 : 2}
              maxLength={16000}
              value={input}
              placeholder="Ask anything, or give me something to do…"
              className="placeholder:text-muted-foreground/80 w-full resize-none bg-transparent px-2 py-1.5 outline-none"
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
              <label className="text-muted-foreground hover:bg-muted relative flex cursor-pointer items-center gap-2 rounded-full p-2 focus-within:ring">
                <Paperclip size={20} />
                <input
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
                    setFile({ name: f.name, text: await f.text() });
                  }}
                />
              </label>
              <button
                aria-label="Send"
                disabled={busy || !input.trim()}
                onClick={() => void send()}
                className="bg-foreground text-background grid size-10 place-items-center rounded-full disabled:opacity-30"
              >
                <ArrowUp weight="bold" size={20} />
              </button>
            </div>
          </div>
          {empty && (
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {suggestions.map(([Icon, label, prompt]) => (
                <button
                  key={label}
                  onClick={() => {
                    setInput(prompt);
                    ta.current?.focus();
                  }}
                  className="hover:bg-muted flex items-center gap-2 rounded-full border px-3 py-2 text-[13px]"
                >
                  <Icon size={16} className="text-primary" />
                  {label}
                </button>
              ))}
            </div>
          )}
          {empty && !!updates.length && (
            <Link
              href="/activity"
              className="bg-muted/70 mx-auto mt-9 flex max-w-lg items-center gap-3 rounded-xl px-4 py-3 text-sm"
            >
              <span className="bg-primary size-2 shrink-0 rounded-full" />
              <span className="truncate">{updates[0]?.message}</span>
              <ArrowUpRight className="ml-auto shrink-0" />
            </Link>
          )}
        </div>
      </div>
    </main>
  );
}
