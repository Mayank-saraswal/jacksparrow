"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type RouterOutputs } from "@/trpc/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  ReportSpec,
  RoutineAction,
  RoutineView,
} from "@/lib/report-routine";

type Task = RouterOutputs["assistant"]["list"]["tasks"][number];
const select = "bg-card block h-9 w-full min-w-0 rounded-lg border px-2";

function Editor({
  initial,
  watches,
  busy,
  test,
}: {
  initial?: ReportSpec;
  watches: Task[];
  busy: boolean;
  test: (spec: ReportSpec) => void;
}) {
  const [reply, setReply] = useState(initial?.skill === "reply");
  const [daily, setDaily] = useState(initial?.trigger === "daily");
  const [watch, setWatch] = useState(initial?.watchId ?? "");
  const zone =
    initial?.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const selected = watches.find((item) => item.id === watch);
  const timed = !reply || daily;
  return (
    <form
      className="bg-card mt-3 space-y-3 rounded-2xl border p-4 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || (reply && !selected)) return;
        const data = new FormData(event.currentTarget);
        const time = timed ? data.get("time") : "09:00";
        if (typeof time !== "string") return;
        test({
          skill: reply ? "reply" : "upcoming",
          trigger: timed ? "daily" : "after_reply",
          time,
          zone,
          destination: data.get("destination") === "chat" ? "chat" : "activity",
          ...(reply && selected && { watchId: selected.id }),
        });
      }}
    >
      <label className="block space-y-1">
        Report
        <select
          className={select}
          value={reply ? "reply" : "upcoming"}
          disabled={busy}
          onChange={(e) => setReply(e.target.value === "reply")}
        >
          <option value="upcoming">Reminders in the next 24 hours</option>
          <option value="reply">Unread reply on one watch</option>
        </select>
      </label>
      {reply && (
        <>
          <label className="block space-y-1">
            Reply watch
            <select
              className={select}
              value={selected?.id ?? ""}
              required
              disabled={busy}
              onChange={(e) => setWatch(e.target.value)}
            >
              <option value="">Choose an active watch</option>
              {watches.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.goal}
                </option>
              ))}
            </select>
          </label>
          {!watches.length && (
            <p role="status">
              Set up an email reply watch in Automations first.
            </p>
          )}
          <label className="block space-y-1">
            Check for a report
            <select
              className={select}
              value={daily ? "daily" : "after_reply"}
              disabled={busy}
              onChange={(e) => setDaily(e.target.value === "daily")}
            >
              <option value="after_reply">30 minutes after a reply</option>
              <option value="daily">Daily</option>
            </select>
          </label>
        </>
      )}
      <div className="flex flex-wrap gap-3">
        {timed && (
          <label className="min-w-0 space-y-1">
            Daily at ({zone})
            <Input
              name="time"
              type="time"
              required
              defaultValue={initial?.time ?? "09:00"}
              disabled={busy}
            />
          </label>
        )}
        <label className="min-w-0 flex-auto space-y-1">
          Show reports in
          <select
            name="destination"
            className={select}
            defaultValue={initial?.destination ?? "activity"}
            disabled={busy}
          >
            <option value="activity">Activity</option>
            <option value="chat">A new private chat</option>
          </select>
        </label>
      </div>
      <p className="text-muted-foreground text-xs">
        {reply
          ? "Only if the new reply alert is still unread after 30 minutes."
          : "Reports the reminder count."}{" "}
        Test with sample data first. Nothing runs until you enable it for up to
        30 days. No external messages.
      </p>
      <Button disabled={busy || (reply && !selected)}>
        {busy ? "Testing…" : "Preview routine"}
      </Button>
    </form>
  );
}

// Keep the server's preview verbatim. Only the exact draft returned by that
// test can be enabled. Expiry and access are checked again on the server.
function Preview({
  preview,
  busy,
  enable,
}: {
  preview: NonNullable<RoutineView["preview"]>;
  busy: boolean;
  enable: () => void;
}) {
  const until = Date.parse(preview.until);
  const [expired, setExpired] = useState(() => !(until > Date.now()));
  useEffect(() => {
    const timer = setTimeout(
      () => setExpired(true),
      Math.max(0, until - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [until]);
  return (
    <>
      <div className="bg-muted rounded-xl p-3" role="status">
        <ReportText text={preview.text} verbatim />
      </div>
      {expired ? (
        <p role="status">Preview expired. Edit and test again.</p>
      ) : (
        <Button
          disabled={busy}
          onClick={() => {
            if (until > Date.now()) enable();
            else setExpired(true);
          }}
        >
          Enable routine
        </Button>
      )}
    </>
  );
}

function ReportText({
  text,
  verbatim = false,
}: {
  text: string;
  verbatim?: boolean;
}) {
  return (
    <p className="whitespace-pre-wrap">
      {text.split(/(\s+)/).map((part, i) => {
        if (!verbatim && (part === "/automations" || part === "Automations."))
          return (
            <Link key={i} className="underline" href="/automations">
              {part === "/automations" ? "Open Automations" : part}
            </Link>
          );
        const source =
          /^(https:\/\/mail\.google\.com\/mail\/u\/0\/#inbox\/[\w-]{1,160})(\.?)$/.exec(
            part,
          );
        if (source)
          return (
            <span key={i}>
              <a
                href={source[1]}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                {verbatim ? source[1] : "Open Gmail thread"}
              </a>
              {source[2]}
            </span>
          );
        return part;
      })}
    </p>
  );
}

export function ReportRoutine({
  task,
  unread,
  watches,
  refresh,
}: {
  task?: Task;
  unread?: boolean;
  watches: Task[];
  refresh: () => Promise<unknown>;
}) {
  const [editing, setEditing] = useState(false);
  const mutation = api.assistant.routine.useMutation({
    onSuccess: async () => {
      setEditing(false);
      await refresh();
    },
    onError: () => void refresh(),
  });
  const busy = mutation.isPending;
  const view = task?.routine;
  const target = task && { id: task.id, version: task.version };
  const test = (spec: ReportSpec) =>
    mutation.mutate({ action: "preview", spec, ...(target && { target }) });
  const toggle = (
    <Button
      disabled={busy}
      aria-expanded={editing}
      variant={task ? "outline" : "default"}
      onClick={() => setEditing(!editing)}
    >
      {editing ? "Close editor" : task ? "Edit routine" : "Test routine"}
    </Button>
  );
  const editor = editing && (
    <Editor initial={view?.spec} watches={watches} busy={busy} test={test} />
  );
  const error = mutation.error && (
    <p role="alert" className="text-destructive mt-2 text-sm">
      {[
        "This routine or its source changed. Refresh and test again.",
        "This report already exists. Open it in Automations.",
        "The source will expire before this check.",
        "Close an existing routine first.",
        "Revision limit reached. Start a new routine.",
      ].includes(mutation.error.message)
        ? mutation.error.message
        : "Couldn’t confirm the change. Refresh and check the current routine before trying again."}
    </p>
  );
  if (!task || !target)
    return (
      <section className="mb-4">
        {toggle}
        {editor}
        {error}
      </section>
    );
  if (!view)
    return (
      <p role="status" className="border-t py-5 text-sm">
        Routine details unavailable.
      </p>
    );

  const act = (
    action: Exclude<RoutineAction["action"], "preview" | "enable">,
  ) => mutation.mutate({ ...target, action });
  const draft = task.state === "waiting_for_approval";
  const waiting = task.state === "waiting_for_event";
  const running = task.state === "running";
  const { spec, preview, history } = view;
  const source = watches.find((watch) => watch.id === spec.watchId);
  return (
    <article
      className="space-y-2 border-t py-5 text-sm [overflow-wrap:anywhere]"
      aria-busy={busy}
    >
      <p className="text-muted-foreground text-xs" role="status">
        {unread && "Unread · "}
        {view.status} · Version {view.revision}
      </p>
      <h2 className="font-medium">{task.goal}</h2>
      {source && <p>{source.goal}</p>}
      <p className="text-muted-foreground text-xs">
        {spec.trigger === "daily"
          ? "Daily at " + spec.time + " " + spec.zone
          : "30 minutes after a reply"}
        {" · "}
        {spec.destination === "chat" ? "Private chat" : "Activity"}
        {!draft &&
          (waiting || running) &&
          " · Until " +
            task.expiresAt.toLocaleDateString(undefined, {
              timeZone: spec.zone,
            })}
      </p>
      {task.result && <ReportText text={task.result} />}
      {task.conversationId && spec.destination === "chat" && (
        <Link
          className="inline-block underline"
          href={"/dashboard/c/" + encodeURIComponent(task.conversationId)}
        >
          Open private chat
        </Link>
      )}
      {draft && !editing && spec.skill === "reply" && !source ? (
        <p role="status">
          This watch is no longer available. Edit and choose an active watch.
        </p>
      ) : (
        draft &&
        !editing &&
        preview && (
          <Preview
            preview={preview}
            busy={busy}
            enable={() =>
              mutation.mutate({
                ...target,
                action: "enable",
                proof: preview.proof,
              })
            }
          />
        )
      )}
      <div className="flex flex-wrap gap-2">
        {(draft || (waiting && task.paused)) && toggle}
        {(waiting || running) && !editing && (
          <Button
            disabled={busy}
            variant="outline"
            onClick={() => act(task.paused ? "resume" : "pause")}
          >
            {task.paused ? "Resume" : "Pause"}
          </Button>
        )}
        {running && (
          <Button
            disabled={busy}
            variant="outline"
            onClick={() => act("stop_run")}
          >
            Stop run
          </Button>
        )}
        {(draft || waiting || running) && (
          <Button variant="ghost" disabled={busy} onClick={() => act("cancel")}>
            {draft ? "Decline" : "Cancel routine"}
          </Button>
        )}
      </div>
      {editor}
      {error}
      {!!history.length && (
        <details className="text-muted-foreground text-xs">
          <summary className="cursor-pointer py-1">Recent history</summary>
          <ul className="space-y-1">
            {history.map((entry, i) => (
              <li key={i}>{entry}</li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}
