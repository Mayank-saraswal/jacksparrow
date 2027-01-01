import React, { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { ReportSpec, RoutineAction } from "../../src/lib/report-routine";
import type { Task } from "./client";
import { Action, Card, Field, Label, s, usePalette } from "./theme";

type Controls = {
  tasks: Task[];
  disabled: boolean;
  submit: (input: RoutineAction, after?: () => void) => void;
};

function Choice({
  name,
  selected,
  disabled,
  choose,
}: {
  name: string;
  selected: boolean;
  disabled: boolean;
  choose: () => void;
}) {
  const p = usePalette();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={choose}
      style={{
        maxWidth: "100%",
        minHeight: 44,
        justifyContent: "center",
        backgroundColor: selected ? p.ink : p.soft,
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 18,
      }}
    >
      <Text style={{ color: selected ? p.paper : p.ink, fontWeight: "600" }}>
        {name}
      </Text>
    </Pressable>
  );
}

export function ReportEditor({
  tasks,
  disabled,
  submit,
  task,
  close,
}: Controls & {
  task?: Task;
  close: () => void;
}) {
  const [spec, set] = useState<ReportSpec>(
    () =>
      task?.routine?.spec ?? {
        skill: "upcoming",
        trigger: "daily",
        time: "09:00",
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        destination: "activity",
      },
  );
  const reply = spec.skill === "reply";
  const daily = spec.trigger === "daily";
  const watches = tasks.filter(
    (t) =>
      t.kind === "reply" &&
      !t.paused &&
      t.state === "waiting_for_event" &&
      +t.expiresAt > Date.now(),
  );
  const watch = watches.find((t) => t.id === spec.watchId);
  const [selecting, select] = useState(false);
  const validTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(spec.time);
  const choice = (
    name: string,
    selected: boolean,
    change: Partial<ReportSpec>,
  ) => (
    <Choice
      name={name}
      selected={selected}
      disabled={disabled}
      choose={() => set({ ...spec, ...change })}
    />
  );
  return (
    <Card>
      <Label style={s.heading}>{task ? "Edit report" : "New report"}</Label>
      <Label muted style={s.small}>
        Test with sample data first. Enable a private report for up to 30 days.
        No external messages.
      </Label>
      <View style={s.wrap}>
        {choice("Reminders", !reply, {
          skill: "upcoming",
          trigger: "daily",
          watchId: undefined,
        })}
        {choice("Unread reply", reply, {
          skill: "reply",
          trigger: reply ? spec.trigger : "after_reply",
        })}
      </View>
      {reply ? (
        <>
          <Label muted style={s.small}>
            Follow up only if the new reply notice in Activity is still unread
            after 30 minutes.
          </Label>
          {!watches.length ? (
            <Label>Start a reply watch in chat first.</Label>
          ) : selecting || !watch ? (
            <>
              <Label>Choose a reply watch</Label>
              {watches.map((t) => (
                <Choice
                  key={t.id}
                  disabled={disabled}
                  selected={t.id === spec.watchId}
                  name={[t.goal, t.scope.threadId].filter(Boolean).join(" · ")}
                  choose={() => {
                    set({ ...spec, watchId: t.id });
                    select(false);
                  }}
                />
              ))}
            </>
          ) : (
            <>
              <Label>{watch.goal}</Label>
              <Action
                name="Change watch"
                disabled={disabled}
                onPress={() => select(true)}
              />
            </>
          )}
          <View style={s.wrap}>
            {choice("After a reply", !daily, { trigger: "after_reply" })}
            {choice("Daily", daily, { trigger: "daily" })}
          </View>
        </>
      ) : (
        <Label muted style={s.small}>
          Count reminders due in the next 24 hours.
        </Label>
      )}
      {daily && (
        <>
          <Label>Daily at · {spec.zone}</Label>
          <Field
            placeholder="HH:MM (24-hour)"
            editable={!disabled}
            maxLength={5}
            value={spec.time}
            onChangeText={(time) => set({ ...spec, time })}
          />
          {!validTime && (
            <Label muted style={s.small}>
              Use a time like 08:30 or 17:45.
            </Label>
          )}
        </>
      )}
      <Label>Deliver to</Label>
      <View style={s.wrap}>
        {choice("Activity", spec.destination === "activity", {
          destination: "activity",
        })}
        {choice("Private chat", spec.destination === "chat", {
          destination: "chat",
        })}
      </View>
      {spec.destination === "chat" && (
        <Label muted style={s.small}>
          Reports appear in a new private chat and Activity.
        </Label>
      )}
      <View style={s.wrap}>
        <Action
          name="Test and preview"
          primary
          disabled={
            disabled ||
            (daily && !validTime) ||
            (reply && (!watch || selecting))
          }
          onPress={() =>
            submit(
              {
                action: "preview",
                spec: { ...spec, time: daily ? spec.time : "09:00" },
                ...(task && { target: { id: task.id, version: task.version } }),
              },
              close,
            )
          }
        />
        <Action name="Close" disabled={disabled} onPress={close} />
      </View>
    </Card>
  );
}

export function ReportCard({
  task,
  confirm,
  openChat,
  children,
  ...controls
}: Controls & {
  task: Task;
  children?: React.ReactNode;
  confirm: (question: string, action: () => void) => void;
  openChat: (id: string) => void;
}) {
  const [editing, edit] = useState(false);
  const [history, expand] = useState(false);
  const { id, version, routine, state, paused } = task;
  const { disabled, submit } = controls;
  const draft = state === "waiting_for_approval";
  const running = state === "running";
  const scheduled = state === "waiting_for_event";
  const preview = draft ? routine?.preview : undefined;
  const until = Date.parse(preview?.until ?? "");
  const [expired, expire] = useState(false);
  useEffect(() => {
    if (!(until > Date.now())) return;
    const timer = setTimeout(() => expire(true), until - Date.now() + 1);
    return () => clearTimeout(timer);
  }, [until]);
  if (!routine)
    return (
      <Card>
        <Label>{task.goal}</Label>
        <Label muted>Refresh to check this report.</Label>
      </Card>
    );
  if (editing && (draft || (scheduled && paused)))
    return <ReportEditor {...controls} task={task} close={() => edit(false)} />;
  const change = (action: "pause" | "resume" | "stop_run" | "cancel") =>
    submit({ action, id, version });
  const { spec } = routine;
  const fresh = !expired && until > Date.now();
  return (
    <Card>
      <Label muted style={s.small}>
        Report · {routine.status}
      </Label>
      <Label style={s.heading}>{task.goal}</Label>
      {!draft && (
        <Label muted style={s.small}>
          {spec.trigger === "daily"
            ? "Daily at " + spec.time + " · " + spec.zone
            : "30 minutes after a reply"}
          {" · "}
          {spec.destination === "chat"
            ? "Private chat and Activity"
            : "Activity"}
          {(running || scheduled) &&
            " · Until " +
              task.expiresAt.toLocaleDateString(undefined, {
                timeZone: spec.zone,
              })}
        </Label>
      )}
      {children}
      {preview && <Label>{preview.text}</Label>}
      {draft && !fresh && (
        <Label muted>Test again to get a fresh preview.</Label>
      )}
      {scheduled && !paused && (
        <Label muted style={s.small}>
          Pause to edit this routine.
        </Label>
      )}
      {running && (
        <Label muted style={s.small}>
          Stopping this run skips the current report. Any remaining daily
          checks stay scheduled.
        </Label>
      )}
      <View style={s.wrap}>
        {preview && fresh && (
          <Action
            primary
            name="Enable routine"
            disabled={disabled || !preview.proof}
            onPress={() => {
              if (until > Date.now())
                submit({ action: "enable", id, version, proof: preview.proof });
              else expire(true);
            }}
          />
        )}
        {(draft || (scheduled && paused)) && (
          <Action
            name="Edit and test"
            disabled={disabled}
            onPress={() => edit(true)}
          />
        )}
        {(scheduled || running) && (
          <Action
            name={paused ? "Resume" : "Pause"}
            disabled={disabled}
            onPress={() => change(paused ? "resume" : "pause")}
          />
        )}
        {running && (
          <Action
            name="Stop this run"
            disabled={disabled}
            onPress={() => change("stop_run")}
          />
        )}
        {(draft || scheduled || running) && (
          <Action
            name={draft ? "Decline" : "Cancel routine"}
            disabled={disabled}
            onPress={() =>
              confirm(
                draft
                  ? "Discard this draft?"
                  : "Cancel this routine and stop future runs?",
                () => change("cancel"),
              )
            }
          />
        )}
        {task.conversationId && routine.spec.destination === "chat" && (
          <Action
            name="Open report chat"
            disabled={disabled}
            onPress={() => openChat(task.conversationId!)}
          />
        )}
        {!!routine.history.length && (
          <Action
            name={history ? "Hide history" : "Run history"}
            onPress={() => expand(!history)}
          />
        )}
      </View>
      {history &&
        routine.history.map((entry, i) => (
          <Label muted style={s.small} key={i}>
            {entry}
          </Label>
        ))}
    </Card>
  );
}
