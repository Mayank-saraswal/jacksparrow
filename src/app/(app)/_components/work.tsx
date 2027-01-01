"use client";
import { useState } from "react";
import { jobLink } from "@/lib/goal";
import Link from "next/link";
import Markdown from "react-markdown";
import {
  CheckCircle,
  Clock,
  WarningCircle,
  XCircle,
  ArrowsClockwise,
} from "@phosphor-icons/react";
import { api } from "@/trpc/react";
import { AiFeed } from "../dashboard/_components/ai-feed";
import { NewWatch } from "./new-watch";
import { ReportRoutine } from "./report-routines";
import { Reviews } from "@/app/_components/review";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const labels = {
  queued: "Queued",
  running: "Working",
  waiting_for_event: "Watching",
  waiting_for_approval: "Needs review",
  verifying: "Verifying",
  completed: "Completed",
  failed: "Blocked",
  canceled: "Stopped",
};
export function Work({ automations = false }: { automations?: boolean }) {
  const query = api.assistant.list.useQuery();
  const [edit, setEdit] = useState("");
  const change = api.assistant.change.useMutation({
    onSuccess: async () => {
      setEdit("");
      await query.refetch();
    },
  });
  const seen = api.assistant.seen.useMutation({
    onSuccess: () => void query.refetch(),
  });
  const tasks =
    query.data?.tasks.filter(
      (t) =>
        !automations || !["approval", "work", "mail_review"].includes(t.kind),
    ) ?? [];
  const events = query.data?.events ?? [];
  const watches = tasks.filter(
    (t) => t.kind === "reply" && t.state === "waiting_for_event" && !t.paused,
  );
  return (
    <main className="mx-auto w-full max-w-2xl px-5 py-10">
      <h1 className="font-serif text-4xl tracking-tight">
        {automations ? "Automations" : "Activity"}
      </h1>
      <p className="text-muted-foreground mt-2 mb-7 text-sm">
        {automations
          ? "Manage reminders, renewals and the places I check for updates."
          : "Review drafts and see what happened while you were away."}
      </p>
      {automations ? (
        <>
          <ReportRoutine watches={watches} refresh={query.refetch} />
          <NewWatch />
        </>
      ) : (
        <>
          <Reviews />
          <AiFeed />
        </>
      )}
      {!automations && !!events.length && (
        <button
          className="text-primary mb-4 text-sm"
          disabled={seen.isPending}
          onClick={() => seen.mutate(events.map((e) => e.id))}
        >
          Mark {events.length} {events.length === 1 ? "update" : "updates"} read
        </button>
      )}
      {query.isLoading && <p role="status">Loading…</p>}
      {query.error && (
        <button onClick={() => void query.refetch()}>
          Couldn’t load activity. Retry
        </button>
      )}
      {seen.error && (
        <p role="alert" className="text-destructive">
          Couldn’t mark updates read. Try again.
        </p>
      )}
      {change.error && (
        <p role="alert" className="text-destructive">
          {change.variables?.action === "recheck"
            ? "Couldn’t confirm this check. Refresh Activity to see the latest status."
            : change.error.message}
        </p>
      )}
      {!tasks.length && query.data && (
        <Link href="/dashboard" className="block rounded-xl border p-5">
          Start in chat with “Remind me tomorrow morning to review my plans.” →
        </Link>
      )}
      {tasks.map((t) => {
        const { id, version } = t;
        if (t.kind === "routine")
          return (
            <ReportRoutine
              key={id + ":" + version}
              task={t}
              unread={events.some((e) => e.taskId === id)}
              watches={watches}
              refresh={query.refetch}
            />
          );
        if (t.kind === "mail_review") {
          const notice = events.find((event) => event.taskId === id);
          return (
            <article key={id} className="flex gap-4 border-t py-5 text-sm">
              <WarningCircle
                size={21}
                aria-hidden
                className="text-primary shrink-0"
              />
              <div className="min-w-0 space-y-1">
                <h2 className="font-medium">{t.goal}</h2>
                <p className="text-muted-foreground">{t.result}</p>
                <div className="flex flex-wrap items-center gap-x-4">
                  <Link
                    href="/scheduled?review=1"
                    className="text-primary py-2 underline underline-offset-4"
                  >
                    Review in Scheduled
                  </Link>
                  {notice && (
                    <button
                      type="button"
                      className="text-muted-foreground py-2 hover:underline"
                      disabled={seen.isPending}
                      onClick={() => seen.mutate([notice.id])}
                    >
                      Mark read
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        }
        const active = !["completed", "failed", "canceled"].includes(t.state);
        const Icon =
          t.state === "completed"
            ? CheckCircle
            : t.state === "failed"
              ? WarningCircle
              : t.state === "canceled"
                ? XCircle
                : t.state === "running"
                  ? ArrowsClockwise
                  : Clock;
        const needsTime =
          t.kind === "reminder" && t.state === "waiting_for_event" && !t.wakeAt;
        const watch = !["approval", "work"].includes(t.kind);
        const checking =
          change.isPending &&
          change.variables?.id === id &&
          change.variables.action === "recheck";
        function act(
          action: "pause" | "resume" | "activate" | "cancel" | "recheck",
        ) {
          change.mutate({ id, version, action });
        }
        return (
          <article key={id} className="flex gap-4 border-t py-5 text-sm">
            <Icon
              className={
                t.state === "completed"
                  ? "text-emerald-600"
                  : "text-muted-foreground"
              }
              size={21}
            />
            <div className="min-w-0 flex-1 space-y-2 [overflow-wrap:anywhere]">
              <div className="text-muted-foreground flex items-center gap-2 text-xs">
                {events.some((e) => e.taskId === id) && (
                  <span
                    aria-label="Unread"
                    className="bg-primary size-2 rounded-full"
                  />
                )}
                {needsTime
                  ? "Waiting for AM or PM"
                  : t.paused
                    ? "Paused"
                    : t.result === "Expired"
                      ? "Expired"
                      : t.kind === "work" && t.state === "waiting_for_event"
                        ? t.scope.choice
                          ? "Waiting for your reply"
                          : "Continuing research"
                        : labels[t.state]}{" "}
                · {t.updatedAt.toLocaleDateString()}
              </div>
              <h2 className="line-clamp-3 font-medium">{t.goal}</h2>
              {t.kind === "work" && (
                <p className="text-muted-foreground text-xs">
                  {t.scope.choice ? "No apps accessed" : "Read access"} ·{" "}
                  {t.scope.source}{" "}
                  {t.scope.selected && " · " + t.scope.selected}
                  {active && Number(t.scope.steps) > 1 && (
                    <>
                      <span className="ml-2">
                        {Number(t.scope.progress)} of {Number(t.scope.steps)}{" "}
                        steps done
                      </span>
                      <progress
                        className="mt-2 block h-1 w-full max-w-xs"
                        aria-label="Research progress"
                        value={Number(t.scope.progress)}
                        max={Number(t.scope.steps)}
                      />
                    </>
                  )}
                </p>
              )}
              {events.some(
                (e) => e.taskId === id && e.delivery === "uncertain",
              ) && (
                <p role="alert">
                  Couldn’t confirm delivery to your linked chat.
                </p>
              )}
              {watch && (
                <p className="text-muted-foreground text-xs leading-5">
                  {t.kind} · {t.scope.source} {t.scope.sender}{" "}
                  {t.kind === "document" && t.scope.documentId && (
                    <>
                      <a
                        className="underline"
                        target="_blank"
                        rel="noreferrer"
                        href={
                          "https://docs.google.com/document/d/" +
                          t.scope.documentId
                        }
                      >
                        Open Google Doc
                      </a>
                      {t.scope.phrase
                        ? " · Stop when it contains “" + t.scope.phrase + "”"
                        : " · Alert on text changes"}
                    </>
                  )}
                  {t.scope.threadId && (
                    <a
                      href={
                        "https://mail.google.com/mail/u/0/#inbox/" +
                        encodeURIComponent(t.scope.threadId)
                      }
                      className="underline"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open thread
                    </a>
                  )}{" "}
                  {t.kind === "release" && t.scope.repository && (
                    <a
                      target="_blank"
                      rel="noreferrer"
                      className="underline"
                      href={
                        "https://github.com/" + t.scope.repository + "/releases"
                      }
                    >
                      {t.scope.repository}
                    </a>
                  )}
                  {t.kind === "opening" &&
                    t.scope.board === "ashby" &&
                    " · Reads the public board daily and tracks only this job. "}
                  {t.scope.company && (
                    <a
                      className="underline"
                      target="_blank"
                      rel="noreferrer"
                      href={jobLink(
                        t.scope.board,
                        t.scope.company,
                        t.scope.jobId,
                      )}
                    >
                      View opening
                    </a>
                  )}
                  {typeof t.scope.cents === "number" &&
                    " · $" + (t.scope.cents / 100).toFixed(2) + " monthly"}
                  {t.scope.cadence &&
                    " · " +
                      (t.scope.cadence === "daily" ||
                      t.scope.cadence === "weekdays"
                        ? t.scope.cadence
                        : "every " + t.scope.cadence)}
                  {t.scope.everyHours &&
                    " · every " + t.scope.everyHours + " hours"}
                  {t.wakeAt &&
                    " · " +
                      t.wakeAt.toLocaleString("en", { timeZone: t.timeZone }) +
                      " " +
                      t.timeZone}
                  <br />
                  Stops on {t.scope.stop} · Expires{" "}
                  {t.expiresAt.toLocaleDateString()}
                </p>
              )}
              {t.result && (
                <div className="prose-answer">
                  <Markdown
                    skipHtml
                    components={{
                      img: () => null,
                      a: ({ href, children }) => (
                        <a href={href} target="_blank" rel="noreferrer">
                          {children}
                        </a>
                      ),
                    }}
                  >
                    {t.result}
                  </Markdown>
                </div>
              )}
              {t.watchStatus && <p role="status" className="text-muted-foreground text-sm">{t.watchStatus}</p>}
              {t.canRetryWatch && <Button type="button" variant="outline" size="sm" disabled={change.isPending} onClick={()=>act("recheck")}>
                {checking ? "Requesting check…" : "Retry reply check"}
              </Button>}
              {(t.canCheckBooking || t.canCheckSent) && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={change.isPending}
                    onClick={() => act("recheck")}
                  >
                    <ArrowsClockwise
                      aria-hidden
                      className={
                        checking ? "motion-safe:animate-spin" : undefined
                      }
                    />
                    {t.canCheckSent
                      ? "Check Gmail Sent"
                      : "Check Calendar again"}
                  </Button>
                  <span role="status" className="text-muted-foreground text-xs">
                    {checking
                      ? "Requesting check…"
                      : t.canCheckSent
                        ? "One check only. No resend."
                        : "One check only. No new invite."}
                  </span>
                </div>
              )}
              {active && (t.kind !== "approval" || t.state === "queued") && (
                <div className="flex flex-wrap gap-2">
                  {watch && t.state === "waiting_for_approval" && (
                    <Button size="sm" onClick={() => act("activate")}>
                      Activate
                    </Button>
                  )}
                  {(needsTime ||
                    (t.kind === "work" &&
                      !!t.scope.choice &&
                      t.state === "waiting_for_event")) &&
                    t.conversationId && (
                      <Link
                        className="my-auto mr-2 underline"
                        href={
                          "/dashboard/c/" + encodeURIComponent(t.conversationId)
                        }
                      >
                        Answer in chat
                      </Link>
                    )}
                  {t.kind === "work" &&
                    t.wakeAt &&
                    ["queued", "running", "waiting_for_event"].includes(
                      t.state,
                    ) && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => act(t.paused ? "resume" : "pause")}
                      >
                        {t.paused ? "Resume" : "Pause"}
                      </Button>
                    )}
                  {watch && !needsTime && t.state === "waiting_for_event" && (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => act(t.paused ? "resume" : "pause")}
                      >
                        {t.paused ? "Resume" : "Pause"}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setEdit(edit === id ? "" : id)}
                      >
                        Edit
                      </Button>
                    </>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => act("cancel")}
                  >
                    Cancel
                  </Button>
                </div>
              )}
              {edit === id && (
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const data = new FormData(e.currentTarget);
                    const date = data.get("at");
                    change.mutate({
                      id,
                      version,
                      action: "edit",
                      goal: data.get("goal") as string,
                      at: date
                        ? new Date(date as string).toISOString()
                        : undefined,
                    });
                  }}
                >
                  <Input
                    required
                    aria-label="Name"
                    name="goal"
                    defaultValue={t.goal}
                  />
                  {["subscription", "reminder"].includes(t.kind) && (
                    <label>
                      New time (local)
                      <Input type="datetime-local" name="at" />
                    </label>
                  )}
                  <Button size="sm" disabled={change.isPending}>
                    Save
                  </Button>
                </form>
              )}
            </div>
          </article>
        );
      })}
    </main>
  );
}
