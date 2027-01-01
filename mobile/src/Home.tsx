import {
  currentTarget,
  label,
  position,
  working,
  watchJournal,
  wakeTurns,
  redirectPhrase,
  stopPhrase,
  type Snapshot,
  type TurnRow,
  type Target,
} from "../../src/lib/turn-recovery.ts";
import { randomUUID } from "expo-crypto";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  type TextInput,
  View,
} from "react-native";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import MailClock from "lucide-react-native/icons/mail-clock";
import ArrowUp from "lucide-react-native/icons/arrow-up";
import Bell from "lucide-react-native/icons/bell";
import CalendarDays from "lucide-react-native/icons/calendar-days";
import CircleUserRound from "lucide-react-native/icons/circle-user-round";
import History from "lucide-react-native/icons/history";
import MessagesSquare from "lucide-react-native/icons/messages-square";
import Paperclip from "lucide-react-native/icons/paperclip";
import Plus from "lucide-react-native/icons/plus";
import Radio from "lucide-react-native/icons/radio";
import { MemoryPane } from "./MemoryPane";
import { getDocumentAsync } from "expo-document-picker";
import { File } from "expo-file-system";
import { TurnUnavailable } from "./client";
import type { Service, Account, Data, Message } from "./client";
import { Label, Card, s, Field, Action, usePalette } from "./theme";
import { BotDesk } from "./BotDesk";
import { ChatWelcome } from "./ChatWelcome";
import { Calendar } from "./Calendar";
import { MailReview } from "./MailReview";
import { ReportCard, ReportEditor } from "./ReportRoutines";
import type { RoutineAction } from "../../src/lib/report-routine";

const tabs = [
  ["Chat", MessagesSquare],
  ["Activity", Radio],
  ["Watches", Bell],
  ["Renewals", CalendarDays],
  ["Profile", CircleUserRound],
] as const;
type Tab = (typeof tabs)[number][0];
const states: Record<string, string> = {
  waiting_for_approval: "Review needed",
  waiting_for_event: "Watching",
  running: "In progress",
  failed: "Blocked",
  verifying: "Verifying",
  completed: "Done",
  canceled: "Stopped",
  queued: "Queued",
};
const empty: Data = {
  drafts: [],
  history: [],
  feed: { tasks: [], events: [], prefs: null },
};
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
function confirm(title: string, action: () => void) {
  if (Platform.OS === "web") {
    if (window.confirm(title)) action();
    return;
  }
  Alert.alert(title, undefined, [
    { text: "Go back", style: "cancel" },
    { text: "Confirm", onPress: action },
  ]);
}
function Content({ text }: { text: string }) {
  const p = usePalette();
  return (
    <Text selectable style={{ fontSize: 16, color: p.ink, lineHeight: 24 }}>
      {text.split(/(https?:\/\/[^\s)\]]+)/g).map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <Text
            key={i}
            accessibilityRole="link"
            style={{ color: p.accent, textDecorationLine: "underline" }}
            onPress={() =>
              confirm("Open " + part + "?", () => {
                void Linking.openURL(part).catch(() =>
                  Alert.alert("Could not open link"),
                );
              })
            }
          >
            {part}
          </Text>
        ) : (
          part
        ),
      )}
    </Text>
  );
}
export function Home({
  api,
  name,
  workspace = false,
  url,
  logout,
}: {
  api: Service;
  name: string;
  workspace?: boolean;
  url: string;
  logout?: () => Promise<unknown>;
}) {
  const p = usePalette(),
    preview = !url;
  const [tab, setTab] = useState<Tab>("Chat"),
    [showHistory, toggleHistory] = useState(false);
  const [data, setData] = useState(empty),
    [settings, setSettings] = useState<Account>();
  const [error, issue] = useState(""),
    [ready, setReady] = useState(false),
    [pending, lock] = useState(false),
    [active, focus] = useState(true);
  const [thread, setThread] = useState<string>(),
    [messages, update] = useState<Message[]>([]),
    [text, write] = useState("");
  const [file, attach] = useState<{ name: string; text: string }>();
  const [form, setForm] = useState<
      "subscription" | "reminder" | "report" | null
    >(null),
    [goal, setGoal] = useState(""),
    [value, setValue] = useState(""),
    [when, setWhen] = useState("");
  const [review, setReview] = useState(false);
  const [botRoom, setBotRoom] = useState<string>();
  useEffect(() => {
    if (!api.bots || preview) return;
    let valid = true;
    const open = (url: string | null | undefined) => {
      const id =
        url &&
        /^hedwigs:\/\/bots\/(bot-[a-f0-9-]{36}(?:\/[a-f0-9-]{36})?)$/.exec(
          url,
        )?.[1];
      if (valid && id) setBotRoom(id);
    };
    void Linking.getInitialURL()
      .then(open)
      .catch(() => undefined);
    const listener = Linking.addEventListener("url", (event) =>
      open(event.url),
    );
    return () => {
      valid = false;
      listener.remove();
    };
  }, [api, preview]);
  const closeReview = useCallback(() => setReview(false), []);
  const composer = useRef<React.ComponentRef<typeof TextInput>>(null);
  const scroll = useRef<React.ElementRef<typeof ScrollView>>(null),
    version = useRef(0),
    busy = useRef(false);
  const refresh = useCallback(async () => {
    if (busy.current || !active) return;
    const n = ++version.current;
    try {
      const [snapshot, history] = await Promise.all([
        api.load(),
        thread && (!preview || thread !== "preview")
          ? api.history(thread)
          : undefined,
      ]);
      if (n !== version.current) return;
      setData(snapshot);
      setReady(true);
      if (history) update(history);
      if (tab === "Profile") {
        const a = await api.settings();
        if (n === version.current) setSettings(a);
      }
    } catch {
      if (n === version.current)
        issue("Can’t sync right now. Reconnect and pull down to refresh.");
    }
  }, [api, active, tab, thread, preview]);
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    const sub = AppState.addEventListener("change", (v) => {
      focus(v === "active");
      if (v !== "active") setReview(false);
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    void refresh();
    return () => {
      version.current++;
    };
  }, [refresh]);
  useEffect(() => {
    if (!active || preview) return;
    const ctrl = new AbortController();
    let retry: ReturnType<typeof setTimeout>,
      batch: ReturnType<typeof setTimeout>;
    const sync = () => {
      clearTimeout(batch);
      batch = setTimeout(() => void latest.current(), 250);
    };
    const connect = async () => {
      try {
        await api.live(ctrl.signal, sync);
      } catch {
        /* REST refresh stays available */
      }
      if (!ctrl.signal.aborted) retry = setTimeout(() => void connect(), 5000);
    };
    void connect();
    const fallback = setInterval(() => void latest.current(), 60000);
    return () => {
      ctrl.abort();
      clearInterval(fallback);
      clearTimeout(retry);
      clearTimeout(batch);
    };
  }, [api, active, preview]);
  function begin() {
    if (busy.current) return false;
    busy.current = true;
    version.current++;
    lock(true);
    issue("");
    return true;
  }
  function end() {
    busy.current = false;
    lock(false);
  }
  function go(t: Tab) {
    if (busy.current) return;
    issue("");
    setTab(t);
    toggleHistory(false);
    setForm(null);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }
  function openConversation(id: string) {
    if (busy.current) return;
    if (thread !== id) {
      if (text.trim() || file) {
        issue(
          "You have a draft in Chat. Finish or clear it before opening another chat.",
        );
        return;
      }
      version.current++;
      setThread(id);
      update([]);
    }
    go("Chat");
  }
  async function mutate(path: string, input: unknown, after?: () => void) {
    if (preview)
      return issue("Preview only. Connect your account to save changes.");
    if (!begin()) return;
    try {
      const result = await api.mutate(path, input);
      if (path === "assistant.forget" && !(result as { count?: number })?.count)
        return issue("That memory changed. Check the latest version.");
      after?.();
    } catch {
      issue("Couldn’t confirm the change. Check Activity before trying again.");
    } finally {
      end();
      void latest.current();
    }
  }
  const request = useRef<AbortController | null>(null);
  const attempt = useRef<{ key: string; id: string; accepted?: string } | null>(
    null,
  );
  const [observed, record] = useState<{
    room?: string;
    page: Snapshot | null;
  }>();
  const [local, track] = useState<TurnRow>();
  const [stopping, wait] = useState(false);
  const journal = observed?.room === thread ? observed?.page : undefined;
  const row = journal?.items.find(working);
  const current =
    local && (!row || (row.id === local.id && row.version < local.version))
      ? local
      : row;
  const control =
    thread &&
    journal !== null &&
    !journal?.ambiguous &&
    !(journal?.task && (row || local)) &&
    (!local || !row || local.id === row.id) &&
    (journal?.items.filter(working).length ?? 0) < 2
      ? current
        ? current.canStop
          ? position(current)
          : undefined
        : currentTarget(journal ?? undefined, thread)
      : undefined;
  useEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [],
  );
  useEffect(() => {
    const load = api.discover;
    if (!active || !load || preview || botRoom || tab !== "Chat") return;
    wakeTurns();
    return watchJournal(
      () => load(thread),
      (page) => {
        record({ room: thread, page });
        if (thread && page && !busy.current) void latest.current();
      },
    );
  }, [active, api, preview, thread, tab, botRoom]);
  async function stop(t: Target) {
    if (!thread || stopping || !api.interrupt) return;
    wait(true);
    try {
      await api.interrupt(thread, t);
      if (attempt.current?.id === t.id) {
        request.current?.abort();
        request.current = null;
        attempt.current = null;
        track(undefined);
        end();
      }
      issue("Stopped.");
    } catch {
      issue("Couldn’t confirm a stop. Check the latest reply and Activity.");
    } finally {
      wait(false);
      wakeTurns();
      void latest.current();
    }
  }
  async function send(replace = false) {
    const content = text.trim();
    if (!content || stopping) return;
    const steer = replace || redirectPhrase(content);
    if (steer || stopPhrase(content)) {
      if (!control || !thread || file) {
        issue("Choose one current request or open Activity.");
        return;
      }
      if (!steer) {
        write("");
        return stop(control);
      }
    }
    if (steer && request.current) {
      request.current.abort();
      attempt.current = null;
      track(undefined);
      end();
    }
    if (!begin()) return;
    const controller = new AbortController();
    request.current = controller;
    const items = [...messages, { role: "user", content }];
    update(items);
    write("");
    try {
      const turn = {
        conversationId: thread,
        text: content,
        redirect: steer ? control : undefined,
        draftRef:
          !steer && messages.at(-1)?.role === "assistant"
            ? messages.at(-1)?.content.match(/Draft ref ([a-f0-9-]{36})$/)?.[1]
            : undefined,
        attachment: file?.text,
      };
      const key = JSON.stringify(turn);
      const same =
        thread &&
        attempt.current?.accepted === thread &&
        JSON.stringify({ ...turn, conversationId: undefined }) ===
          attempt.current.key;
      if (!same && attempt.current?.key !== key)
        attempt.current = { key, id: randomUUID() };
      const activeAttempt = attempt.current!;
      const id = await api.chat(
        {
          ...turn,
          signal: request.current.signal,
          requestId: activeAttempt.id,
          reconnect: Boolean(activeAttempt.accepted),
          observe(turn) {
            if (request.current === controller) track(turn);
          },
          onAccepted(id) {
            if (request.current !== controller) return;
            activeAttempt.accepted = id;
            setThread(id);
          },
        },
        (answer) => {
          if (request.current === controller)
            update([...items, { role: "assistant", content: answer }]);
        },
      );
      if (request.current !== controller) return;
      attempt.current = null;
      attach(undefined);
      setThread(id);
    } catch (error) {
      if (request.current !== controller) return;
      issue(
        error instanceof TurnUnavailable
          ? error.message
          : "I couldn’t confirm this request. Check Activity and recent chats before resending.",
      );
      if (!attempt.current?.accepted) {
        update(messages);
        write(content);
      }
      if (error instanceof TurnUnavailable) attempt.current = null;
    } finally {
      if (request.current === controller) {
        wakeTurns();
        track(undefined);
        request.current = null;
        end();
        const n = version.current;
        void api
          .load()
          .then((snapshot) => {
            if (n === version.current) setData(snapshot);
          })
          .catch(() => {});
      }
    }
  }
  async function pick() {
    try {
      const res = await getDocumentAsync({
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled) return;
      const a = res.assets[0];
      if (
        !a ||
        !/\.(txt|md|csv)$/i.test(a.name) ||
        (a.size ?? Infinity) > 24000
      )
        throw Error();
      const text = await (a.file ?? new File(a.uri)).text();
      if (!text.trim() || text.length > 24000) throw Error();
      attach({ name: a.name, text });
      issue("");
    } catch {
      issue("Choose a nonempty TXT, CSV or Markdown file up to 24 KB.");
    }
  }
  function add() {
    if (!goal.trim()) return issue("Give this a name.");
    const sub = form === "subscription";
    const date = new Date(when.trim() + (sub ? "T09:00" : ":00"));
    if (
      !/^\d{4}-\d\d-\d\d$/.test(when.slice(0, 10)) ||
      (!sub && !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(when)) ||
      !Number.isFinite(+date) ||
      date.getDate() !== Number(when.slice(8, 10)) ||
      +date <= Date.now() ||
      +date > Date.now() + 365 * 86400000
    )
      return issue("Choose a valid future date in the next year.");
    if (sub && (!/^\d{1,7}(\.\d{1,2})?$/.test(value) || +value <= 0))
      return issue("Enter a monthly amount in USD.");
    void mutate(
      "assistant.add",
      {
        timeZone: timeZone(),
        spec: {
          goal: goal.trim(),
          kind: form,
          at: date.toISOString(),
          ...(sub && { cents: Math.round(+value * 100) }),
        },
      },
      () => {
        setForm(null);
        setGoal("");
        setValue("");
        setWhen("");
      },
    );
  }
  const { feed, drafts } = data;
  const reports = {
    tasks: feed.tasks,
    disabled: pending || preview || !active,
    submit: (input: RoutineAction, after?: () => void) =>
      void mutate("assistant.routine", input, after),
  };
  const activeCount = feed.tasks.filter((t) =>
    ["queued", "verifying", "running"].includes(t.state),
  ).length;
  const report = feed.events[0];
  const chat = tab === "Chat" && !showHistory;
  const opened = () => {
    if (url)
      void Linking.openURL(url + "/integrations").catch(() =>
        issue("Open Connectors on the web."),
      );
  };
  if (botRoom && api.bots && active && !preview)
    return (
      <BotDesk
        key={botRoom}
        api={api.bots}
        chat={api.chat}
        initial={botRoom}
        close={() => setBotRoom(undefined)}
      />
    );
  if (review && active)
    return <MailReview api={api} close={closeReview} offline={preview} />;
  return (
    <View
      style={{ flex: 1, alignSelf: "center", width: "100%", maxWidth: 750 }}
    >
      <View style={[s.row, { paddingHorizontal: 15, paddingVertical: 7 }]}>
        {tab === "Chat" && (
          <Action
            name="Recent chats"
            disabled={pending}
            onPress={() => toggleHistory(!showHistory)}
          >
            <History size={21} color={p.ink} />
          </Action>
        )}
        <Text
          style={{
            color: p.ink,
            fontWeight: "600",
            fontSize: 18,
            textAlign: "center",
            flex: 1,
          }}
        >
          {tab === "Chat"
            ? showHistory
              ? "Recent chats"
              : "Hedwigs"
            : tab === "Renewals"
              ? "Subscriptions"
              : tab === "Watches"
                ? "Automations"
                : tab}
        </Text>
        {tab === "Chat" && api.bots && !preview && (
          <Action
            name="Bots"
            disabled={pending}
            onPress={() => setBotRoom("roster")}
          />
        )}
        {tab === "Chat" && (
          <Action
            name="New chat"
            disabled={pending}
            onPress={() => {
              setThread(undefined);
              update([]);
              write("");
              attach(undefined);
              issue("");
              toggleHistory(false);
            }}
          >
            <Plus color={p.ink} size={22} />
          </Action>
        )}
      </View>
      {preview && (
        <Text style={{ color: p.accent, textAlign: "center", fontSize: 12 }}>
          Offline preview · sample data
        </Text>
      )}
      {!!error && (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            issue("");
            void refresh();
          }}
        >
          <Text accessibilityRole="alert" style={{ color: p.err, padding: 12 }}>
            {error} Tap to refresh.
          </Text>
        </Pressable>
      )}
      <ScrollView
        ref={scroll}
        contentContainerStyle={{ padding: 18, gap: 15, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={false}
            onRefresh={() => {
              issue("");
              void refresh();
            }}
          />
        }
        onContentSizeChange={() => {
          if (chat && messages.length)
            scroll.current?.scrollToEnd({ animated: false });
        }}
      >
        {!ready && !error && <ActivityIndicator />}
        {showHistory &&
          (!data.history.length ? (
            <Label muted>Your saved chats will appear here.</Label>
          ) : (
            data.history.map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                onPress={() => openConversation(item.id)}
              >
                <Card>
                  <Label>{item.title}</Label>
                </Card>
              </Pressable>
            ))
          ))}
        {chat && (
          <>
            {!messages.length && !thread && (
              <ChatWelcome
                name={name}
                workspace={workspace}
                active={active}
                reviewCount={drafts.length}
                update={
                  feed.prefs?.notify === false ? undefined : report?.message
                }
                onActivity={() => go("Activity")}
                text={text}
                hasFile={!!file}
                onPick={(prompt) => {
                  write(prompt);
                  composer.current?.focus();
                }}
              />
            )}
            {messages.map((m, i) => (
              <View
                key={i}
                style={
                  m.role === "user"
                    ? {
                        backgroundColor: p.soft,
                        borderRadius: 19,
                        padding: 13,
                        maxWidth: "89%",
                        alignSelf: "flex-end",
                      }
                    : { paddingVertical: 6 }
                }
              >
                {m.content.includes("Draft for review ·") ? (
                  <Text selectable style={{ color: p.ink }}>
                    {m.content.replace(/\n\nDraft ref [a-f0-9-]{36}$/, "")}
                  </Text>
                ) : (
                  <Content text={m.content} />
                )}
              </View>
            ))}
            {!thread && !pending && journal?.items[0] && (
              <Action
                name={row ? "Open ongoing chat" : "Open recent chat"}
                onPress={() =>
                  openConversation((row ?? journal.items[0]!).conversation)
                }
              />
            )}
            {thread && journal === null && (
              <Action name="Reconnect to chat" onPress={wakeTurns} />
            )}
            {thread &&
              !pending &&
              journal?.items[0] &&
              !row &&
              ["failed", "expired", "review", "canceled"].includes(
                journal.items[0].state,
              ) &&
              !error && (
                <Label muted>
                  {journal.items[0].state === "canceled"
                    ? "Stopped."
                    : "Check Activity before retrying."}
                </Label>
              )}
            {thread && (row || control) && (
              <View style={s.wrap}>
                {row && !pending && (
                  <Text
                    style={{ color: p.sub }}
                    accessibilityLiveRegion="polite"
                  >
                    Working…
                  </Text>
                )}
                {control ? (
                  <>
                    <Action
                      name={label(control)}
                      disabled={stopping}
                      onPress={() => void stop(control)}
                    />
                    {!!text.trim() && !file && (
                      <Action
                        name="Stop and send instead"
                        disabled={stopping}
                        onPress={() => void send(true)}
                      />
                    )}
                  </>
                ) : (
                  <Label muted>Check Activity before retrying.</Label>
                )}
              </View>
            )}
            {pending && (
              <View style={s.wrap}>
                <Text style={{ color: p.sub }} accessibilityLiveRegion="polite">
                  Working…
                </Text>
                {request.current && !control && (
                  <Action
                    name="Stop waiting"
                    onPress={() => request.current?.abort()}
                  />
                )}
              </View>
            )}
            {!!messages.length &&
              !!drafts.length &&
              !messages.at(-1)?.content.includes("Draft for review ·") && (
                <Action
                  name="Review pending actions"
                  onPress={() => go("Activity")}
                />
              )}
            {!!activeCount && (
              <Action
                name={"Working · " + activeCount}
                onPress={() => go("Activity")}
              />
            )}
          </>
        )}
        {tab === "Activity" && (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Review scheduled mail"
              disabled={pending}
              onPress={() => setReview(true)}
              style={({ pressed }) => [
                s.row,
                { minHeight: 48, opacity: pressed || pending ? 0.55 : 1 },
              ]}
            >
              <MailClock color={p.accent} size={21} />
              <Text
                style={{
                  flex: 1,
                  fontSize: 16,
                  color: p.ink,
                  fontWeight: "600",
                }}
              >
                Review scheduled mail
              </Text>
              <ChevronRight color={p.sub} size={19} />
            </Pressable>
            {drafts.map((d) => (
              <Card key={d.id}>
                <Label style={s.heading}>Review · {d.summary}</Label>
                <Label muted style={s.small}>
                  {d.account} ·{" "}
                  {d.expiresAt
                    ? "Expires " + d.expiresAt.toLocaleString()
                    : "Needs new approval"}
                </Label>
                {Object.entries(d.draftPayload)
                  .filter(([, v]) => v != null && v !== "")
                  .map(([k, v]) => (
                    <Label key={k}>
                      {k} ·{" "}
                      {typeof v === "string"
                        ? v
                        : Array.isArray(v) &&
                            v.every((item) => typeof item === "string")
                          ? v.join(", ")
                          : JSON.stringify(v)}
                    </Label>
                  ))}
                <View style={s.wrap}>
                  {d.conversationId && d.channel === "web" ? (
                    <Action
                      name="Open chat and ask “review draft”"
                      onPress={() => openConversation(d.conversationId!)}
                    />
                  ) : (
                    <Label>
                      {d.channel === "telegram" &&
                      d.conversationId?.startsWith("tg-")
                        ? "If the original Telegram chat is still linked, ask “review draft” there. Use Reply on the new preview."
                        : "Discard this draft and request a new one in a private Hedwigs chat."}
                    </Label>
                  )}
                  <Action
                    name="Discard draft"
                    disabled={pending}
                    onPress={() => void mutate("pending.reject", { id: d.id })}
                  />
                </View>
              </Card>
            ))}
            {feed.events.map((e) => (
              <Card key={e.id}>
                <Content text={e.message} />
                {e.delivery === "uncertain" && (
                  <Label>Couldn’t verify linked chat delivery.</Label>
                )}
                <Action
                  name="Mark read"
                  onPress={() => void mutate("assistant.seen", [e.id])}
                />
              </Card>
            ))}
          </>
        )}
        {tab === "Watches" &&
          !form &&
          !feed.tasks.some(
            (t) => t.kind === "briefing" && t.state === "waiting_for_event",
          ) && (
            <Action
              name="Morning brief"
              onPress={() =>
                confirm(
                  "Check open reviews, reminders and renewal alerts at 9 am daily for up to a year? Empty and unchanged lists stay quiet.",
                  () =>
                    void mutate("assistant.add", {
                      timeZone: timeZone(),
                      spec: { kind: "briefing", goal: "Morning brief" },
                    }),
                )
              }
            />
          )}
        {tab === "Watches" && !form && (
          <Action
            name="New reminder"
            onPress={() => {
              setWhen("");
              setForm("reminder");
            }}
          />
        )}
        {tab === "Watches" && !form && ready && !preview && (
          <Action
            name="New report routine"
            disabled={reports.disabled}
            onPress={() => setForm("report")}
          />
        )}
        {tab === "Renewals" && !form && ready && (
          <Calendar
            tasks={feed.tasks}
            add={() => {
              setWhen("");
              setForm("subscription");
            }}
          />
        )}
        {form === "report" && (
          <ReportEditor {...reports} close={() => setForm(null)} />
        )}
        {(form === "subscription" || form === "reminder") && (
          <Card>
            <Label style={s.heading}>
              {form === "subscription"
                ? "Track monthly renewals"
                : "New reminder"}
            </Label>
            <Field
              placeholder={
                form === "subscription" ? "Service" : "Remind me to…"
              }
              maxLength={300}
              value={goal}
              onChangeText={setGoal}
            />
            {form === "subscription" && (
              <Field
                placeholder="Monthly USD"
                keyboardType="decimal-pad"
                value={value}
                onChangeText={setValue}
              />
            )}
            <Label muted style={s.small}>
              {form === "subscription"
                ? "Next renewal at 9 am. Alert one day before."
                : "Local time"}{" "}
              · {timeZone()}
            </Label>
            <Field
              placeholder={
                form === "subscription" ? "YYYY-MM-DD" : "YYYY-MM-DDTHH:MM"
              }
              autoCapitalize="none"
              onChangeText={setWhen}
              value={when}
            />
            <View style={s.wrap}>
              <Action primary name="Save" disabled={pending} onPress={add} />
              <Action name="Close" onPress={() => setForm(null)} />
            </View>
          </Card>
        )}
        {(tab === "Watches" || tab === "Activity") && (
          <>
            {ready && !feed.tasks.length && !drafts.length && (
              <Label muted>
                Start in chat with a reminder or a research request.
              </Label>
            )}
            {feed.tasks
              .filter(
                (t) =>
                  t.kind !== "mail_review" &&
                  (tab === "Activity" ||
                    !["work", "approval"].includes(t.kind)),
              )
              .map((t) => {
                if (t.kind === "routine")
                  return (
                    <ReportCard
                      key={t.id + "/" + t.version}
                      {...reports}
                      task={t}
                      confirm={confirm}
                      openChat={openConversation}
                    >
                      {t.result && <Content text={t.result} />}
                    </ReportCard>
                  );
                const change = (action: string) =>
                  void mutate("assistant.change", {
                    action,
                    id: t.id,
                    version: t.version,
                  });
                const watch = !["work", "approval"].includes(t.kind);
                const question =
                  t.state === "waiting_for_event" &&
                  !t.wakeAt &&
                  (t.kind === "reminder" ||
                    (t.kind === "work" && !!t.scope.choice));
                const conversation = t.conversationId;
                return (
                  <Card key={t.id}>
                    <Label muted style={s.small}>
                      {question
                        ? "Waiting for your reply"
                        : t.paused
                          ? "Paused"
                          : (states[t.state] ?? t.state)}{" "}
                      · {t.scope.source ?? t.kind}
                    </Label>
                    <Label style={s.heading}>{t.goal}</Label>
                    {watch && (
                      <Label muted style={s.small}>
                        {[
                          t.scope.sender,
                          t.scope.threadId,
                          t.scope.repository &&
                            "https://github.com/" +
                              t.scope.repository +
                              "/releases",
                          t.scope.documentId &&
                            "https://docs.google.com/document/d/" +
                              t.scope.documentId,
                          t.scope.phrase && "Stop on “" + t.scope.phrase + "”",
                          t.scope.source === "ashby" &&
                            "Reads the public board daily and tracks only this job",
                          t.scope.company,
                          t.scope.jobId,
                          t.scope.cents
                            ? "$" +
                              (t.scope.cents / 100).toFixed(2) +
                              " monthly"
                            : null,
                          t.scope.cadence &&
                            (["daily", "weekdays"].includes(t.scope.cadence)
                              ? t.scope.cadence
                              : "Every " + t.scope.cadence),
                          t.scope.everyHours
                            ? "Every " + t.scope.everyHours + " hours"
                            : null,
                          t.wakeAt?.toLocaleString(),
                          t.scope.stop,
                          "Expires " + t.expiresAt.toLocaleDateString(),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </Label>
                    )}
                    {t.watchStatus && (
                      <Label muted style={s.small}>
                        {t.watchStatus}
                      </Label>
                    )}
                    {t.result && <Content text={t.result} />}
                    {(t.canCheckBooking || t.canCheckSent) && (
                      <Label muted style={s.small}>
                        {t.canCheckSent
                          ? "One check only. No resend."
                          : "One check only. No new invite."}
                      </Label>
                    )}
                    <View style={s.wrap}>
                      {t.canRetryWatch && (
                        <Action
                          name="Retry reply check"
                          disabled={pending}
                          onPress={() => change("recheck")}
                        />
                      )}
                      {(t.canCheckBooking || t.canCheckSent) && (
                        <Action
                          name={
                            t.canCheckSent
                              ? "Check Gmail Sent"
                              : "Check Calendar again"
                          }
                          disabled={pending}
                          onPress={() => change("recheck")}
                        />
                      )}
                      {watch && t.state === "waiting_for_approval" && (
                        <Action
                          name="Activate"
                          onPress={() => change("activate")}
                        />
                      )}
                      {question && conversation && (
                        <Action
                          name="Answer in chat"
                          onPress={() => openConversation(conversation)}
                        />
                      )}
                      {t.kind === "work" &&
                        t.wakeAt &&
                        ["queued", "running", "waiting_for_event"].includes(
                          t.state,
                        ) && (
                          <Action
                            name={t.paused ? "Resume" : "Pause"}
                            onPress={() =>
                              change(t.paused ? "resume" : "pause")
                            }
                          />
                        )}
                      {watch &&
                        !question &&
                        t.state === "waiting_for_event" && (
                          <Action
                            name={t.paused ? "Resume" : "Pause"}
                            onPress={() =>
                              change(t.paused ? "resume" : "pause")
                            }
                          />
                        )}
                      {(["queued", "running", "waiting_for_event"].includes(
                        t.state,
                      ) ||
                        (watch && t.state === "waiting_for_approval")) && (
                        <Action
                          name="Cancel"
                          onPress={() =>
                            confirm("Stop this task?", () => change("cancel"))
                          }
                        />
                      )}
                    </View>
                  </Card>
                );
              })}
          </>
        )}
        {tab === "Profile" && (
          <>
            <Label style={s.heading}>Personalization</Label>
            <Card>
              <Action
                name={
                  feed.prefs?.notify === false
                    ? "Show updates in chat"
                    : "Hide updates in chat"
                }
                onPress={() =>
                  void mutate("assistant.preferences", {
                    notify: feed.prefs?.notify === false,
                  })
                }
              />
              <Label muted>
                Get one Activity notice if Gmail can’t confirm a scheduled send.
                No email details or linked chat alerts.
              </Label>
              <Action
                disabled={pending}
                name={
                  feed.prefs?.scheduledMailAlerts
                    ? "Disable scheduled email alerts"
                    : "Enable scheduled email alerts"
                }
                onPress={() =>
                  void mutate("assistant.preferences", {
                    scheduledMailAlerts: !feed.prefs?.scheduledMailAlerts,
                  })
                }
              />
              <Label muted>
                Remote recall sends queries to Mem0 if configured.
              </Label>
              <Action
                name={
                  feed.prefs?.recall
                    ? "Disable remote recall"
                    : "Enable remote recall"
                }
                onPress={() =>
                  void mutate("assistant.preferences", {
                    recall: !feed.prefs?.recall,
                  })
                }
              />
              {settings ? (
                <MemoryPane
                  key={String(settings.workspace)}
                  rows={settings.memories}
                  pending={pending}
                  workspace={Boolean(settings.workspace)}
                  confirm={confirm}
                  mutate={mutate}
                />
              ) : (
                <Label muted>Loading your memories…</Label>
              )}
            </Card>
            <Label style={s.heading}>Offline notifications</Label>
            <Card>
              <Action
                name="Activity only"
                primary={!feed.prefs?.deliveryLinkId}
                onPress={() =>
                  void mutate("assistant.preferences", { deliveryLinkId: null })
                }
              />
              {settings?.links.map((l) => (
                <Action
                  name={l.channel + " · " + l.externalChatId.slice(-4)}
                  primary={l.id === feed.prefs?.deliveryLinkId}
                  key={l.id}
                  onPress={() =>
                    confirm(
                      "Send reminders to this chat?",
                      () =>
                        void mutate("assistant.preferences", {
                          deliveryLinkId: l.id,
                        }),
                    )
                  }
                />
              ))}
              <Label muted style={s.small}>
                Link Telegram or WhatsApp in web settings. Only reminders
                include the text. Other notices point to Activity.
              </Label>
            </Card>
            <Label style={s.heading}>Connectors</Label>
            {settings?.apps.map((a) => (
              <Label key={a.plugin}>
                {a.plugin} · {a.state.replaceAll("_", " ")}
              </Label>
            ))}
            <Action
              name="Manage connectors on the web"
              disabled={!url}
              onPress={opened}
            />
            {logout && (
              <Action
                name="Sign out"
                onPress={() =>
                  void logout().catch(() => issue("Could not sign out."))
                }
              />
            )}
          </>
        )}
      </ScrollView>
      {chat && (
        <View style={{ padding: 10, gap: 6 }}>
          {file && (
            <Action
              name={"Remove " + file.name}
              onPress={() => attach(undefined)}
            />
          )}
          <View
            style={[
              s.row,
              {
                borderWidth: 1,
                borderColor: p.line,
                backgroundColor: p.card,
                padding: 5,
                borderRadius: 23,
                gap: 2,
              },
            ]}
          >
            <Action
              name="Attach text"
              onPress={() => void pick()}
              disabled={pending || preview}
            >
              <Paperclip size={19} color={p.ink} />
            </Action>
            <Field
              ref={composer}
              style={{
                flex: 1,
                minHeight: 44,
                paddingHorizontal: 8,
                backgroundColor: "transparent",
              }}
              placeholder="Message Hedwigs"
              multiline
              value={text}
              onChangeText={write}
              maxLength={16000}
              editable={!pending || !!control}
            />
            <Action
              name="Send"
              primary
              disabled={
                stopping ||
                (pending && !redirectPhrase(text) && !stopPhrase(text)) ||
                !text.trim()
              }
              onPress={() => void send()}
            >
              <ArrowUp size={22} color={p.paper} />
            </Action>
          </View>
        </View>
      )}
      <View
        style={[
          s.row,
          {
            borderTopWidth: 1,
            borderColor: p.line,
            paddingHorizontal: 4,
            paddingVertical: 8,
          },
        ]}
      >
        {tabs.map(([label, Icon]) => (
          <Pressable
            key={label}
            disabled={pending}
            accessibilityRole="tab"
            accessibilityState={{ selected: label === tab }}
            onPress={() => go(label)}
            style={{
              flex: 1,
              minHeight: 46,
              justifyContent: "center",
              alignItems: "center",
              gap: 5,
            }}
          >
            <Icon color={tab === label ? p.accent : p.sub} size={21} />
            <Text
              style={{
                fontSize: 11,
                fontWeight: "500",
                color: tab === label ? p.accent : p.sub,
              }}
            >
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
