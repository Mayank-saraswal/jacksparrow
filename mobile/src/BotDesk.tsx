import {
  onTurn,
  delayFor,
  redirectPhrase,
  stopPhrase,
  wakeTurns,
} from "../../src/lib/turn-recovery.ts";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, ScrollView, Text, Switch } from "react-native";
import { randomUUID } from "expo-crypto";
import { Action, Label, Card, Field, s, usePalette } from "./theme";
import { TurnUnavailable } from "./client";
import type { Service, BotService } from "./client";
import type {
  Roster,
  Room,
  BotChange,
  BotRole,
  Timeline,
} from "../../src/lib/bot-contract";

export function BotDesk({
  api,
  chat,
  initial,
  close,
}: {
  api: BotService;
  chat: Service["chat"];
  initial: string;
  close: () => void;
}) {
  const [path, select] = useState(initial),
    [data, show] = useState<Roster>(),
    [search, filter] = useState(""),
    [error, fail] = useState("");
  const [editor, edit] = useState<"bot" | "group" | Room>();
  const load = useCallback(async () => {
    try {
      show(await api.list());
      fail("");
    } catch {
      show(undefined);
      fail("Can’t load your Bots. Check access and reconnect.");
    }
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);
  const [key, result] = path.split("/");
  const room = data?.rooms.find((r) => r.id === key);
  function back() {
    select("roster");
    edit(undefined);
    void load();
  }
  return (
    <View
      style={{
        flex: 1,
        padding: 14,
        gap: 12,
        alignSelf: "center",
        width: "100%",
        maxWidth: 750,
      }}
    >
      <View style={s.row}>
        <Action
          name={key === "roster" && !editor ? "Hedwigs" : "Bots"}
          onPress={key === "roster" && !editor ? close : back}
        />
        <Label style={{ ...s.heading, flex: 1 }}>
          {room?.name ?? "My Bots"}
        </Label>
      </View>
      {error ? (
        <>
          <Label>{error}</Label>
          <Action name="Retry" onPress={() => void load()} />
        </>
      ) : !data ? (
        <Label>Loading chats…</Label>
      ) : key !== "roster" ? (
        room?.open ? (
          result ? (
            <Result
              key={path}
              id={result}
              room={room}
              api={api}
              open={() => select(room.id)}
            />
          ) : (
            <Thread key={key} room={room} roster={data} api={api} chat={chat} />
          )
        ) : (
          <Label>Chat unavailable. Check the roster.</Label>
        )
      ) : (
        <ScrollView
          contentContainerStyle={s.stack}
          keyboardShouldPersistTaps="handled"
        >
          {editor ? (
            <Editor data={data} choice={editor} done={back} api={api} />
          ) : (
            <>
              <Action name="Hedwigs · Primary chat" primary onPress={close} />
              <Field
                placeholder="Search Bots and groups"
                value={search}
                onChangeText={filter}
              />
              <View style={s.wrap}>
                <Action name="New Bot" onPress={() => edit("bot")} />
                <Action
                  name="New group"
                  disabled={
                    !data.bots.some((b) => b.enabled && b.role !== "primary")
                  }
                  onPress={() => edit("group")}
                />
              </View>
              {!data.rooms.length && (
                <Label muted>
                  Create a specialist for writing, planning or analysis.
                </Label>
              )}
              {data.rooms
                .filter((r) =>
                  r.name.toLowerCase().includes(search.trim().toLowerCase()),
                )
                .map((r) => {
                  const b = data.bots.find((p) => p.id === r.lead);
                  return (
                    <Card key={r.id}>
                      <View style={s.wrap}>
                        <Action
                          name={r.name}
                          disabled={!r.open}
                          onPress={() => select(r.id)}
                        />
                        <Action
                          name={"Manage " + r.name}
                          onPress={() => edit(r)}
                        />
                      </View>
                      <Label muted>
                        {r.kind === "group"
                          ? r.members.length + " Bots · shared text"
                          : b?.role +
                            (b?.gmail ? " · Gmail" : "") +
                            (b?.reminders ? " · reminders" : "")}
                        {!r.open
                          ? " · unavailable"
                          : r.busy
                            ? " · working"
                            : r.unread
                              ? " · unread"
                              : ""}
                      </Label>
                    </Card>
                  );
                })}
            </>
          )}
        </ScrollView>
      )}
    </View>
  );
}
function Option({
  label,
  value,
  change,
  disabled,
}: {
  label: string;
  value: boolean;
  change: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View style={s.row}>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={change}
        disabled={disabled}
      />
      <Label style={s.fill}>{label}</Label>
    </View>
  );
}
function Editor({
  data,
  choice,
  api,
  done,
}: {
  data: Roster;
  choice: "bot" | "group" | Room;
  api: BotService;
  done: () => void;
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
  async function save() {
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
      await api.change(command);
      done();
    } catch {
      fail(
        "Check the name and access. If Gmail changed, turn access off and save before connecting again.",
      );
      lock(false);
    }
  }
  return (
    <Card>
      <Label style={s.heading}>
        {room ? "Manage " : "New "}
        {group ? "group" : "Bot"}
      </Label>
      {(!room || !group) && (
        <Field
          placeholder="Name"
          maxLength={group ? 48 : 24}
          value={name}
          onChangeText={set}
        />
      )}
      {group ? (
        <>
          <Label>
            Hedwigs coordinates this group. Choose up to five specialists. Only
            text shared here is available.
          </Label>
          {data.bots
            .filter((b) => b.role !== "primary")
            .map((b) => (
              <Option
                key={b.id}
                label={b.name + (b.enabled ? "" : " · disabled")}
                value={members.includes(b.id)}
                disabled={
                  !members.includes(b.id) && (!b.enabled || members.length >= 5)
                }
                change={(on) =>
                  select(
                    on
                      ? [...members, b.id]
                      : members.filter((id) => id !== b.id),
                  )
                }
              />
            ))}
        </>
      ) : (
        <>
          <Label muted>
            Start with a letter. Use letters, numbers, _ or -.
          </Label>
          <View style={s.wrap}>
            {(["analyst", "planner", "writer"] as const).map((r) => (
              <Action
                key={r}
                name={r}
                primary={r === role}
                onPress={() => pick(r)}
              />
            ))}
          </View>
          <Label muted>
            Private chat only. No approval or sending permissions.
          </Label>
          {!data.workspace && (
            <>
              <Option
                label="Read synced priorities from my connected Gmail"
                value={gmail}
                change={mail}
              />
              <Option
                label="Set morning reminders in this chat"
                value={reminders}
                change={remind}
              />
            </>
          )}
          {bot && <Option label="Enabled" value={enabled} change={enable} />}
        </>
      )}
      {room && (
        <Label muted>
          Changes stop pending work and start a fresh group history. Existing
          reminders stay in Automations.
        </Label>
      )}
      {!!error && <Label>{error}</Label>}
      <Action
        name={busy ? "Saving…" : "Save"}
        disabled={busy || !name.trim() || (group && !members.length)}
        onPress={() => void save()}
        primary
      />
    </Card>
  );
}
function Result({
  room,
  id,
  api,
  open,
}: {
  room: Room;
  id: string;
  api: BotService;
  open: () => void;
}) {
  const [page, set] = useState<Timeline | null>();
  useEffect(() => {
    let revision = 0;
    const refresh = () => {
      const here = ++revision;
      void api.history(room.id, undefined, id).then(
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

    return () => {
      revision++;
      off();
      clearInterval(timer);
    };
  }, [room, api, id]);
  const turn = page?.turns[0];
  return (
    <ScrollView contentContainerStyle={s.stack}>
      <Action name="Open full chat" onPress={open} />
      {page === undefined ? (
        <Label>Loading reply…</Label>
      ) : turn?.id === id && turn.result ? (
        <>
          <Label style={s.heading}>{turn.actor}</Label>
          <Label>{turn.result}</Label>
        </>
      ) : (
        <Label>This reply is unavailable.</Label>
      )}
    </ScrollView>
  );
}

function Thread({
  room,
  api,
  chat,
  roster,
}: {
  room: Room;
  api: BotService;
  chat: Service["chat"];
  roster: Roster;
}) {
  const [data, set] = useState<Timeline>(),
    [error, fail] = useState(""),
    [busy, lock] = useState(false),
    [text, write] = useState("");
  const [older, prepend] = useState<Timeline["turns"]>([]),
    [more, hasMore] = useState(true);
  const pending = useRef<{
    id: string;
    text: string;
    accepted: boolean;
    key?: string;
  } | null>(null);
  const request = useRef<AbortController | null>(null),
    version = useRef(0),
    scroll = useRef<React.ElementRef<typeof ScrollView>>(null);
  const p = usePalette();
  const refresh = useCallback(async () => {
    const n = ++version.current;
    try {
      const page = await api.history(room.id);
      if (n !== version.current) return;
      if (page.room.revision !== room.revision) throw Error("Changed");
      set(page);
      const last = [...page.turns]
        .reverse()
        .find((t) => t.state === "completed");
      if (last && page.room.unread)
        void api
          .change({
            action: "seen",
            id: room.id,
            revision: room.revision,
            seq: last.seq,
          })
          .catch(() => undefined);
    } catch {
      if (n === version.current) {
        set(undefined);
        prepend([]);
        fail("Chat access changed or you’re offline. Return to Bots.");
      }
    }
  }, [room, api]);
  useEffect(() => {
    void refresh();
    let timer: ReturnType<typeof setTimeout>;
    const off = onTurn(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 170);
    });
    return () => {
      off();
      clearTimeout(timer);
      version.current++;
      request.current?.abort();
      request.current = null;
    };
  }, [refresh]);
  const waits = useRef(0);
  useEffect(() => {
    if (!busy) {
      if (!data?.room.busy) waits.current = 0;
      const timer = setTimeout(
        () => void refresh(),
        data?.room.busy ? delayFor(waits.current++) : 45000,
      );
      return () => clearTimeout(timer);
    }
  }, [data, busy, refresh]);
  const active = data?.turns.filter((t) =>
    ["running", "queued"].includes(t.state),
  );
  const target =
    active?.length === 1 && active[0]?.version
      ? { id: active[0].id, version: active[0].version }
      : undefined;
  async function send(instead = false) {
    const message = text.trim();
    if (!message || !data) return;
    const steer = instead || redirectPhrase(message);
    if ((steer || stopPhrase(message)) && !target) {
      fail("Choose one active request first.");
      return;
    }
    if (!steer && stopPhrase(message) && target) {
      write("");
      return stop(target.id, target.version);
    }
    if (busy && !steer) return;
    if (steer && request.current) request.current.abort();
    const key = JSON.stringify([message, steer ? target : null]);
    const attempt =
      pending.current?.key === key
        ? pending.current
        : { id: randomUUID(), key, text: message, accepted: false };
    pending.current = attempt;
    const controller = new AbortController();
    request.current = controller;
    lock(true);
    fail("");
    write("");
    try {
      await chat(
        {
          requestId: attempt.id,
          conversationId: room.id,
          audience: room.revision,
          redirect: steer ? target : undefined,
          text: message,
          signal: controller.signal,
          reconnect: attempt.accepted,
          onAccepted: () => {
            if (request.current !== controller) return;
            attempt.accepted = true;
            void refresh();
          },
        },
        () => undefined,
      );
      if (request.current === controller) pending.current = null;
    } catch (error) {
      if (!controller.signal.aborted) {
        if (!attempt.accepted) write(message);
        fail(
          error instanceof TurnUnavailable
            ? error.message
            : "Couldn’t verify the reply. Check this chat before retrying.",
        );
      }
    } finally {
      if (request.current === controller) {
        lock(false);
        if (!controller.signal.aborted) void refresh();
        request.current = null;
      }
    }
  }
  async function stop(id: string, v?: number | null) {
    try {
      if (!v) throw Error("Refresh");
      await api.stop(id, room.id, v);
      if (pending.current?.id === id) {
        request.current?.abort();
        pending.current = null;
      }
      await refresh();
    } catch {
      fail("Refresh to verify whether work stopped.");
      wakeTurns();
    }
  }
  async function earlier() {
    const ticket = version.current;
    const first = older[0] ?? data?.turns[0];
    if (!first) return;
    try {
      const page = await api.history(room.id, first.seq);
      if (page.room.revision !== room.revision) throw Error("Changed");
      if (ticket !== version.current) return;
      prepend((rows) => [
        ...page.turns.filter((t) => !rows.some((old) => old.id === t.id)),
        ...rows,
      ]);
      hasMore(page.turns.length === 40);
    } catch {
      fail("Couldn’t load earlier messages.");
    }
  }
  return (
    <>
      <ScrollView
        ref={scroll}
        contentContainerStyle={s.stack}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => {
          if (!older.length) scroll.current?.scrollToEnd({ animated: false });
        }}
      >
        {room.kind === "group" ? (
          <>
            <Label muted>Shared text only. Start with one or two @names.</Label>
            <View style={s.wrap}>
              {roster.bots
                .filter((b) => room.members.includes(b.id))
                .map((b) => (
                  <Action
                    key={b.id}
                    name={"@" + b.name}
                    onPress={() => write("@" + b.name + " " + text)}
                  />
                ))}
            </View>
          </>
        ) : (
          <Label muted>Private chat · Manage access in Bots</Label>
        )}
        {!data && !error && <Label>Loading conversation…</Label>}
        {data?.turns.length === 40 && more && (
          <Action name="Earlier messages" onPress={() => void earlier()} />
        )}
        {data &&
          [...older, ...data.turns].map((t) => (
            <View key={t.id} style={s.stack}>
              <View
                style={{
                  padding: 12,
                  borderRadius: 16,
                  alignSelf: "flex-end",
                  backgroundColor: p.soft,
                }}
              >
                <Label>{t.text}</Label>
              </View>
              <Label style={s.heading}>{t.actor}</Label>
              {t.result ? (
                <Label>{t.result}</Label>
              ) : ["queued", "running"].includes(t.state) ? (
                <View style={s.row}>
                  <Text
                    accessibilityLiveRegion="polite"
                    style={{ color: p.sub }}
                  >
                    {t.state === "queued" ? "Waiting to start…" : "Working…"}
                  </Text>
                  <Action
                    name="Stop"
                    onPress={() => void stop(t.id, t.version)}
                  />
                </View>
              ) : (
                <Label>
                  {t.state === "limit"
                    ? "Monthly AI allowance reached. Check your plan before retrying."
                    : t.state === "canceled"
                      ? "Stopped."
                      : "No verified result. Check access and retry."}
                </Label>
              )}
            </View>
          ))}
      </ScrollView>
      {!!error && (
        <>
          <Label>{error}</Label>
          <Action
            name="Refresh"
            onPress={() => {
              fail("");
              void refresh();
            }}
          />
        </>
      )}
      {target && !!text.trim() && (
        <Action name="Stop and send instead" onPress={() => void send(true)} />
      )}
      <View style={s.row}>
        <Field
          style={s.fill}
          placeholder={"Message " + room.name}
          editable={(!busy || !!target) && !!data}
          multiline
          maxLength={2400}
          value={text}
          onChangeText={write}
        />
        <Action
          name={
            busy && !redirectPhrase(text) && !stopPhrase(text)
              ? "Waiting…"
              : "Send"
          }
          disabled={
            !data ||
            (busy && !redirectPhrase(text) && !stopPhrase(text)) ||
            !text.trim()
          }
          primary
          onPress={() => void send()}
        />
      </View>
    </>
  );
}
