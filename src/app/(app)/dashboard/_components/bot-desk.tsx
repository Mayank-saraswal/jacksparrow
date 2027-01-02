"use client";
import { composing } from "@/lib/ime";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@clerk/nextjs";
import { useChatScroll } from "@/app/_components/use-chat-scroll";
import {
  ArrowLeft,
  ArrowUp,
  Plus,
  MagnifyingGlass,
  SlidersHorizontal,
} from "@phosphor-icons/react";
import type {
  BotChange,
  BotProfile,
  BotRole,
  Room,
  Roster,
  Timeline,
} from "@/lib/bot-contract";
import {
  onTurn,
  delayFor,
  stopPath,
  redirectPhrase,
  stopPhrase,
  wakeTurns,
} from "@/lib/turn-recovery";
import { TurnUnavailable, sendTurn, type Attempt } from "@/lib/turn-client";

const button =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-medium hover:bg-muted focus-visible:ring-2 disabled:opacity-50 max-md:min-h-11 max-md:min-w-11 max-md:rounded-full";
const field = "min-h-11 rounded-xl border px-3 bg-background text-base w-full";
const link = (id: string) => "/dashboard?room=" + encodeURIComponent(id);
async function resource<T>(path: string, body?: BotChange): Promise<T> {
  const r = await fetch("/api/bots" + path, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    ...(body
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!r.ok)
    throw Error(
      r.status === 403
        ? "Check your workspace or reconnect Gmail."
        : r.status === 409
          ? "Refresh Bots and check the name. If Gmail changed, turn access off and save before connecting again."
          : "Couldn’t load this chat. Check access and try again.",
    );
  return (await r.json()) as T;
}

export function BotDesk(props: { selected: string; result?: string }) {
  const { userId, orgId, sessionId } = useAuth();
  return (
    <Desk
      key={JSON.stringify([
        userId,
        orgId,
        sessionId,
        props.selected,
        props.result,
      ])}
      {...props}
    />
  );
}
function Desk({ selected, result }: { selected: string; result?: string }) {
  const [data, set] = useState<Roster>(),
    [error, fail] = useState(""),
    [search, filter] = useState(""),
    [editor, edit] = useState<"bot" | "group" | Room>();
  const load = useCallback(async () => {
    fail("");
    try {
      set(await resource<Roster>(""));
    } catch {
      set(undefined);
      fail("Couldn’t load your Bots. Check your connection and access.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const chosen = data?.rooms.find((r) => r.id === selected);
  const rooms =
    data?.rooms.filter((r) =>
      r.name.toLowerCase().includes(search.trim().toLowerCase()),
    ) ?? [];
  return (
    <main className="mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col px-3 pt-1 pb-2.5 md:px-8 md:pt-3 md:pb-5">
      <header className="mb-2 flex shrink-0 items-center gap-3 border-b pb-1 md:mb-3 md:pb-3">
        <Link
          className={button}
          href={selected === "roster" ? "/dashboard" : link("roster")}
        >
          <ArrowLeft /> {selected === "roster" ? "Hedwigs" : "Bots"}
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">
          {chosen?.name ?? "My Bots"}
        </h1>
        <Link
          className="text-muted-foreground text-sm max-md:inline-flex max-md:min-h-11 max-md:items-center"
          href="/activity"
        >
          Activity
        </Link>
      </header>
      {error ? (
        <div role="alert">
          {error}{" "}
          <button className={button} onClick={() => void load()}>
            Retry
          </button>
        </div>
      ) : !data ? (
        <p role="status">Loading chats…</p>
      ) : selected !== "roster" ? (
        chosen?.open ? (
          result !== undefined ? (
            <Result key={result} room={chosen} id={result} />
          ) : (
            <Thread key={selected} roster={data} room={chosen} />
          )
        ) : (
          <p role="alert">
            This chat is unavailable. Return to Bots to check access.
          </p>
        )
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto pb-4">
          {editor ? (
            <Editor
              data={data}
              choice={editor}
              close={() => edit(undefined)}
              save={() => {
                edit(undefined);
                void load();
              }}
            />
          ) : (
            <>
              <Link
                href="/dashboard"
                className="bg-muted mb-5 flex min-h-20 items-center gap-4 rounded-2xl px-4"
              >
                <span className="bg-primary text-primary-foreground grid size-10 place-items-center rounded-full font-serif text-xl">
                  H
                </span>
                <span>
                  <b>Hedwigs</b>
                  <span className="text-muted-foreground block text-sm">
                    Primary · {data.workspace ? "Workspace" : "Personal"} chat
                  </span>
                </span>
              </Link>
              <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap">
                <label className="relative col-span-2 min-w-36 flex-1">
                  <MagnifyingGlass className="absolute top-3.5 left-3" />
                  <input
                    className={field + " pl-9"}
                    type="search"
                    value={search}
                    onChange={(e) => filter(e.target.value)}
                    placeholder="Search chats"
                    aria-label="Search Bots and groups"
                  />
                </label>
                <button className={button} onClick={() => edit("bot")}>
                  <Plus />
                  New Bot
                </button>
                <button
                  className={button}
                  disabled={
                    !data.bots.some((b) => b.enabled && b.role !== "primary")
                  }
                  onClick={() => edit("group")}
                >
                  New group
                </button>
              </div>
              {!rooms.length && (
                <p className="text-muted-foreground mt-8 text-sm">
                  {search
                    ? "No matches."
                    : "Create a specialist for writing, planning or analysis. Your private chats stay separate."}
                </p>
              )}
              {rooms.map((r) => {
                const b = data.bots.find((b) => b.id === r.lead);
                const row = (
                  <>
                    <span className="bg-muted grid size-10 shrink-0 place-items-center rounded-full font-serif text-lg">
                      {r.kind === "group" ? "@" : r.name[0]}
                    </span>
                    <span className="min-w-0">
                      <b className="block truncate">{r.name}</b>
                      <span className="text-muted-foreground block truncate text-sm">
                        {r.kind === "group"
                          ? r.members.length + " Bots · shared text"
                          : b?.role +
                            (b?.gmail ? " · Gmail" : "") +
                            (b?.reminders ? " · reminders" : "")}{" "}
                        {!r.open
                          ? " · unavailable"
                          : r.busy
                            ? " · working"
                            : r.unread
                              ? " · unread"
                              : ""}
                      </span>
                    </span>
                  </>
                );
                return (
                  <div
                    key={r.id}
                    className="flex items-center gap-2 border-b py-3"
                  >
                    {r.open ? (
                      <Link
                        href={link(r.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 max-md:min-h-11"
                      >
                        {row}
                      </Link>
                    ) : (
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        {row}
                      </div>
                    )}
                    <button
                      className={button}
                      aria-label={"Manage " + r.name}
                      onClick={() => edit(r)}
                    >
                      <SlidersHorizontal size={18} />
                    </button>
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
    </main>
  );
}
function Editor({
  choice,
  data,
  save,
  close,
}: {
  choice: "bot" | "group" | Room;
  data: Roster;
  save: () => void;
  close: () => void;
}) {
  const room = typeof choice === "string" ? undefined : choice;
  const group = choice === "group" || room?.kind === "group";
  const bot =
    room && !group ? data.bots.find((b) => b.id === room.lead) : undefined;
  const [name, set] = useState(room?.name ?? ""),
    [role, pick] = useState<BotRole>(
      bot && bot.role !== "primary" ? bot.role : "analyst",
    );
  const [gmail, mail] = useState(!!bot?.gmail),
    [reminders, remind] = useState(!!bot?.reminders),
    [enabled, enable] = useState(bot?.enabled ?? true);
  const [members, select] = useState(
    group ? (room?.members.filter((id) => id !== room.lead) ?? []) : [],
  );
  const [busy, lock] = useState(false),
    [error, fail] = useState("");
  async function submit() {
    if (busy) return;
    lock(true);
    const fields = { name, role, gmail, reminders };
    const command: BotChange = group
      ? room
        ? { action: "members", id: room.id, revision: room.revision, members }
        : { action: "group", name, members }
      : bot
        ? {
            action: "edit",
            ...fields,
            id: bot.id,
            revision: bot.revision,
            enabled,
          }
        : { action: "create", ...fields };
    try {
      await resource("", command);
      save();
    } catch (e) {
      fail(e instanceof Error ? e.message : "Check the details and try again.");
      lock(false);
    }
  }
  return (
    <form
      className="mx-auto grid max-w-md gap-4 py-4 max-md:[&>label]:min-h-11 max-md:[&>label>input[type=checkbox]]:size-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h2 className="font-serif text-2xl">
        {room ? "Manage " : "New "}
        {group ? "group" : "Bot"}
      </h2>
      {(!room || !group) && (
        <label>
          Name
          <input
            className={field}
            value={name}
            maxLength={group ? 48 : 24}
            pattern={group ? undefined : "[A-Za-z][A-Za-z0-9_\\-]{0,23}"}
            onChange={(e) => set(e.target.value)}
            required
          />
          {!group && (
            <small>Start with a letter. Use letters, numbers, _ or -.</small>
          )}
        </label>
      )}
      {group ? (
        <>
          <p>
            Hedwigs coordinates this group. Only text shared here is available.
            Choose up to five specialists.
          </p>
          {data.bots
            .filter((b) => b.role !== "primary")
            .map((b) => (
              <label key={b.id} className="flex min-h-10 items-center gap-3">
                <input
                  type="checkbox"
                  checked={members.includes(b.id)}
                  disabled={
                    !members.includes(b.id) &&
                    (!b.enabled || members.length >= 5)
                  }
                  onChange={(e) =>
                    select(
                      e.target.checked
                        ? [...members, b.id]
                        : members.filter((id) => id !== b.id),
                    )
                  }
                />
                {b.name}
                {!b.enabled && " · disabled"}
              </label>
            ))}
        </>
      ) : (
        <>
          <label>
            Role
            <select
              className={field}
              value={role}
              onChange={(e) => pick(e.target.value as BotRole)}
            >
              <option value="analyst">Analyst</option>
              <option value="planner">Planner</option>
              <option value="writer">Writer</option>
            </select>
          </label>
          <p className="text-muted-foreground text-sm">
            This Bot sees its own chat. It cannot approve actions or send
            messages.
          </p>
          {!data.workspace && (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={gmail}
                  onChange={(e) => mail(e.target.checked)}
                />{" "}
                Read synced priorities from my connected Gmail account
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={reminders}
                  onChange={(e) => remind(e.target.checked)}
                />{" "}
                Set one-time morning reminders in this chat
              </label>
            </>
          )}
          {bot && (
            <label>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => enable(e.target.checked)}
              />{" "}
              Enabled
            </label>
          )}
        </>
      )}
      {room && (
        <small>
          Changes stop pending work and start a fresh group history for the
          updated audience. Existing scheduled reminders stay in Automations.
        </small>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={close}
        >
          Back
        </button>
        <button
          className={
            button + " bg-primary text-primary-foreground hover:text-foreground"
          }
          disabled={busy || (group && !members.length)}
        >
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

function Result({ room, id }: { room: Room; id: string }) {
  const [page, set] = useState<Timeline | null>();
  useEffect(() => {
    let revision = 0;
    const refresh = () => {
      const here = ++revision;
      void resource<Timeline>(
        "?room=" + room.id + "&result=" + encodeURIComponent(id),
      ).then(
        (data) => {
          if (here === revision)
            set(data.room.revision === room.revision ? data : null);
        },
        () => {
          if (here === revision) set(null);
        },
      );
    };
    refresh();
    const off = onTurn(refresh);
    const timer = setInterval(refresh, 45000);
    window.addEventListener("focus", refresh);
    return () => {
      revision++;
      off();
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [id, room]);
  const turn = page?.turns[0];
  return (
    <section className="space-y-4 overflow-y-auto pb-4 [overflow-wrap:anywhere]">
      <Link href={link(room.id)} className={button}>
        Open full chat
      </Link>
      {page === undefined ? (
        <p role="status">Loading reply…</p>
      ) : turn?.id === id && turn.result ? (
        <>
          <h2 className="font-medium">{turn.actor}</h2>
          <p className="whitespace-pre-wrap">{turn.result}</p>
        </>
      ) : (
        <p role="alert">This reply is unavailable.</p>
      )}
    </section>
  );
}

function Thread({ room, roster }: { room: Room; roster: Roster }) {
  const [timeline, show] = useState<Timeline>(),
    [input, write] = useState(""),
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  const [older, prepend] = useState<Timeline["turns"]>([]),
    [more, hasMore] = useState(true);
  const waits = useRef(0);
  const pending = useRef<Attempt | null>(null),
    request = useRef<AbortController | null>(null),
    generation = useRef(0);
  const load = useCallback(async () => {
    const n = ++generation.current;
    try {
      const data = await resource<Timeline>("?room=" + room.id);
      if (generation.current !== n) return;
      if (data.room.revision !== room.revision) throw Error("Changed");
      show(data);
      const last = [...data.turns]
        .reverse()
        .find((t) => t.state === "completed");
      if (last && data.room.unread)
        void resource("", {
          action: "seen",
          id: room.id,
          revision: room.revision,
          seq: last.seq,
        }).catch(() => undefined);
    } catch {
      if (n === generation.current) {
        show(undefined);
        prepend([]);
        fail(
          "Chat access changed or you’re offline. Return to Bots to refresh.",
        );
      }
    }
  }, [room.id, room.revision]);
  const invalidate = useCallback(() => {
    generation.current++;
  }, []);
  useEffect(() => {
    void load();
    const refresh = () => {
      if (!document.hidden) void load();
    };
    let timer: ReturnType<typeof setTimeout>;
    const off = onTurn(() => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 140);
    });
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      invalidate();
      request.current?.abort();
      request.current = null;
      off();
      clearTimeout(timer);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [load, invalidate]);
  useEffect(() => {
    if (busy) return;
    if (!timeline?.room.busy) waits.current = 0;
    const timer = setTimeout(
      () => void load(),
      timeline?.room.busy ? delayFor(waits.current++, document.hidden) : 45000,
    );
    return () => clearTimeout(timer);
  }, [busy, timeline, load]);
  const last = timeline?.turns.at(-1);
  const scroll = useChatScroll(last ? last.id + ":" + last.state : undefined);
  const readOlder = async () => {
    const ticket = generation.current;
    const first = older[0] ?? timeline?.turns[0];
    if (!first) return;
    try {
      const page = await resource<Timeline>(
        "?room=" + room.id + "&before=" + first.seq,
      );
      if (page.room.revision !== room.revision) throw Error("Changed");
      if (ticket !== generation.current) return;
      prepend((rows) => [
        ...page.turns.filter((t) => !rows.some((old) => old.id === t.id)),
        ...rows,
      ]);
      hasMore(page.turns.length === 40);
    } catch {
      fail("Couldn’t load older messages.");
    }
  };
  const active = timeline?.turns.filter((t) =>
    ["running", "queued"].includes(t.state),
  );
  const target =
    active?.length === 1 && active[0]?.version
      ? { id: active[0].id, version: active[0].version }
      : undefined;
  const send = async (instead = false) => {
    const text = input.trim();
    if (!text || !timeline) return;
    const steer = instead || redirectPhrase(text);
    if ((steer || stopPhrase(text)) && !target) {
      fail("Choose one active request first.");
      return;
    }
    if (!steer && stopPhrase(text) && target) {
      write("");
      return stop(target.id, target.version);
    }
    if (busy && !steer) return;
    if (steer) {
      request.current?.abort();
      pending.current = null;
    }
    const c = new AbortController();
    request.current = c;
    lock(true);
    scroll.follow();
    fail("");
    write("");
    const timeout = setTimeout(() => c.abort(), 42000);
    try {
      const response = await sendTurn(pending, {
        signal: c.signal,
        body: JSON.stringify({
          conversationId: room.id,
          audience: room.revision,
          redirect: steer ? target : undefined,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          messages: [{ role: "user", content: text }],
        }),
        onAccepted: () => {
          if (request.current === c) void load();
        },
      });
      await response.text();
      if (request.current !== c) return;
      if (!response.ok) {
        pending.current = null;
        throw Error("Rejected");
      }
      pending.current = null;
    } catch (err) {
      if (request.current !== c || (c.signal.aborted && !pending.current))
        return;
      fail(
        err instanceof TurnUnavailable
          ? err.message
          : c.signal.aborted
            ? "Check the latest status below."
            : "Couldn’t verify a reply. Check the chat before retrying.",
      );
      if (!pending.current?.accepted) write(text);
    } finally {
      clearTimeout(timeout);
      if (request.current === c) {
        request.current = null;
        lock(false);
        await load();
      }
    }
  };
  const stop = async (id: string, version?: number | null) => {
    try {
      if (!version) throw Error("Refresh");
      const res = await fetch(stopPath(room.id, { id, version }), {
        method: "DELETE",
        signal: AbortSignal.timeout(12000),
        redirect: "error",
      });
      if (res.headers.get("x-turn-state") !== "canceled")
        throw Error("Unverified");
      if (pending.current?.id === id) {
        pending.current = null;
        request.current?.abort();
      }
      await load();
    } catch {
      fail("Couldn’t verify the stop. Refresh this chat.");
      wakeTurns();
    }
  };
  const group = room.kind === "group";
  const people = roster.bots.filter((b) => room.members.includes(b.id));
  return (
    <>
      <div className="text-muted-foreground mb-1 shrink-0 text-sm max-md:px-1 md:mb-3">
        {group ? (
          <>
            Shared text only. Start with one or two @names
            <span className="hidden md:inline"> for their input</span>.
          </>
        ) : (
          "Private · " + scopeLabel(people[0])
        )}
        {group && (
          <div className="mt-1 flex gap-2 max-md:-mx-1 max-md:overflow-x-auto max-md:overscroll-x-contain max-md:p-1 md:mt-2 md:flex-wrap">
            {people.map((b) => (
              <button
                className={button + " shrink-0"}
                key={b.id}
                onClick={() => write((v) => "@" + b.name + " " + v)}
              >
                @{b.name}
              </button>
            ))}
          </div>
        )}
      </div>
      <div
        ref={scroll.attach}
        tabIndex={0}
        className="min-h-0 min-w-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-1 py-2 [overflow-wrap:anywhere] md:py-4"
        aria-label="Conversation"
        role="log"
      >
        {!timeline && !error ? (
          <p role="status">Loading conversation…</p>
        ) : timeline && !timeline.turns.length ? (
          <p className="text-muted-foreground mt-12 text-center">
            Start a conversation with {room.name}.
          </p>
        ) : null}
        {timeline?.turns.length === 40 && more && (
          <button className={button} onClick={() => void readOlder()}>
            Earlier messages
          </button>
        )}
        {timeline &&
          [...older, ...timeline.turns].map((t) => (
            <section
              key={t.id}
              className="space-y-1 [overflow-wrap:anywhere] whitespace-pre-wrap md:space-y-3"
            >
              <div className="bg-muted ml-auto w-fit max-w-[85%] rounded-2xl px-4 py-3 max-md:rounded-3xl max-md:rounded-br-md max-md:py-2.5">
                {t.text}
              </div>
              <div className="flex items-center justify-between gap-2 font-medium">
                {t.actor}
                {t.result && (
                  <Link
                    prefetch={false}
                    className="text-muted-foreground shrink-0 text-sm underline max-md:inline-flex max-md:min-h-11 max-md:items-center"
                    href={link(room.id) + "&result=" + t.id}
                  >
                    Open reply
                  </Link>
                )}
              </div>
              {t.result ? (
                <p>{t.result}</p>
              ) : t.state === "queued" || t.state === "running" ? (
                <div role="status" className="flex items-center gap-3 text-sm">
                  <span className="motion-safe:animate-pulse">
                    {t.state === "queued" ? "Waiting to start…" : "Working…"}
                  </span>
                  <button
                    className={button}
                    onClick={() => void stop(t.id, t.version)}
                  >
                    Stop
                  </button>
                </div>
              ) : (
                <p>
                  {t.state === "limit"
                    ? "Monthly AI allowance reached. Check your plan before retrying."
                    : t.state === "canceled"
                      ? "Stopped."
                      : "No verified result. Check access and try again."}
                </p>
              )}
            </section>
          ))}
      </div>
      {error && (
        <p
          role="alert"
          className="max-md:max-h-24 max-md:overflow-auto max-md:text-sm"
        >
          {error}{" "}
          <button
            className={button}
            onClick={() => {
              fail("");
              void load();
            }}
          >
            Refresh
          </button>
        </p>
      )}
      <form
        className="flex shrink-0 items-end gap-2 pt-2 max-md:flex-wrap md:pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <textarea
          className={
            field +
            " max-h-40 resize-y py-3 max-md:[field-sizing:content] max-md:max-h-[min(142px,calc(var(--app-height,100dvh)*.22))] max-md:min-w-0 max-md:flex-1 max-md:resize-none max-md:rounded-3xl max-md:py-[9px]"
          }
          placeholder={"Message " + room.name}
          aria-label="Your message"
          rows={2}
          maxLength={2400}
          disabled={!timeline || (busy && !target)}
          value={input}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !composing(e.nativeEvent)
            ) {
              e.preventDefault();
              void send();
            }
          }}
        />
        {target && input.trim() && (
          <button
            type="button"
            className={button + " max-md:order-first max-md:w-full"}
            onClick={() => void send(true)}
          >
            Stop and send instead
          </button>
        )}
        <button
          className={
            button +
            " max-md:bg-primary max-md:text-primary-foreground max-md:disabled:bg-muted max-md:disabled:text-muted-foreground"
          }
          disabled={
            !timeline ||
            (busy && !redirectPhrase(input) && !stopPhrase(input)) ||
            !input.trim()
          }
          aria-label="Send message"
        >
          {busy ? "Waiting…" : <ArrowUp className="max-md:size-5" />}
        </button>
      </form>
    </>
  );
}
function scopeLabel(b?: BotProfile) {
  return [
    b?.role,
    b?.gmail ? "synced Gmail priorities" : null,
    b?.reminders ? "morning reminders" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
