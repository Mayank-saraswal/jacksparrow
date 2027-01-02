"use client";
import { useState } from "react";
import { Plus, X } from "@phosphor-icons/react";
import Link from "next/link";
import { api } from "@/trpc/react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { parseJobLink, publicRepoFromUrl, type Goal } from "@/lib/goal";

type Kind = Exclude<Goal["kind"], "subscription">;
const options = {
  reminder: "Reminder",
  reply: "Email reply",
  opening: "Job opening",
  document: "Google Doc",
  release: "GitHub release",
  briefing: "Morning brief",
} as const;
export function NewWatch() {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("reminder");
  const [error, setError] = useState("");
  const utils = api.useUtils();
  const add = api.assistant.add.useMutation({
    onSuccess: async () => {
      setOpen(false);
      await utils.assistant.list.invalidate();
    },
    onError: () =>
      setError("Couldn’t save. Check the dates and your connected account."),
  });
  return (
    <section className="mb-6 text-sm">
      <div className="flex flex-wrap items-center gap-4">
        <Button
          variant="outline"
          size="sm"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            setError("");
          }}
        >
          {open ? <X /> : <Plus />}
          {open ? "Close" : "New automation"}
        </Button>
        <Link
          href="/subscriptions"
          className="text-muted-foreground hover:underline"
        >
          Subscription calendar →
        </Link>
      </div>
      {open && (
        <form
          className="bg-card mt-4 space-y-4 rounded-2xl border p-5 shadow-sm"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            const data = new FormData(e.currentTarget);
            const field = (name: string) => {
              const value = data.get(name);
              return typeof value === "string" ? value.trim() : "";
            };
            const spec: Goal = { kind, goal: field("goal") };
            if (field("end")) spec.until = new Date(field("end")).toISOString();
            if (kind === "reminder") {
              spec.at = new Date(field("at")).toISOString();
              if (field("hours")) spec.everyHours = Number(field("hours"));
            } else if (kind === "reply") {
              const id =
                /^https:\/\/mail\.google\.com\/mail\/(?:u\/\d+\/)?#[^?]*\/([\w-]+)$/.exec(
                  field("url"),
                )?.[1];
              if (!id)
                return setError(
                  "Open the thread in Gmail and paste its full link.",
                );
              spec.threadId = id;
              spec.sender = field("sender") || undefined;
            } else if (kind === "release") {
              const repository = publicRepoFromUrl(field("url"));
              if (!repository)
                return setError(
                  "Paste a public https://github.com/owner/repository link.",
                );
              spec.repository = repository;
            } else if (kind === "document") {
              const match =
                /^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{8,180})(?:[/?#]|$)/.exec(
                  field("url"),
                );
              if (!match)
                return setError("Paste a link from docs.google.com/document.");
              spec.documentId = match[1];
              spec.phrase = field("phrase") || undefined;
            } else if (kind === "opening") {
              const job = parseJobLink(field("url"));
              if (!job)
                return setError(
                  "Paste the full Greenhouse, Lever, Ashby or SmartRecruiters job link.",
                );
              Object.assign(spec, job);
            }
            add.mutate({
              spec,
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            });
          }}
        >
          <div
            className="flex flex-wrap gap-1"
            role="group"
            aria-label="Choose a trigger"
          >
            {(Object.keys(options) as Kind[]).map((k) => (
              <Button
                key={k}
                type="button"
                size="sm"
                variant={kind === k ? "secondary" : "ghost"}
                aria-pressed={kind === k}
                onClick={() => {
                  setKind(k);
                  setError("");
                }}
              >
                {options[k]}
              </Button>
            ))}
          </div>
          <label className="block space-y-1">
            What should I track?
            <Input
              key={kind}
              defaultValue={kind === "briefing" ? "Morning brief" : ""}
              name="goal"
              required
              maxLength={300}
              placeholder={
                kind === "reminder"
                  ? "Review the proposal"
                  : kind === "release"
                    ? "Track new versions"
                    : kind === "document"
                      ? "Check the launch plan"
                      : "Design role at Acme"
              }
            />
          </label>
          {kind === "briefing" ? (
            <p className="text-muted-foreground text-xs">
              At 9 am local time, I’ll check open reviews and the next day’s
              reminders and renewal alerts. I’ll skip empty or unchanged lists.
            </p>
          ) : kind === "reminder" ? (
            <div className="flex flex-wrap gap-4">
              <label className="min-w-0 flex-1 space-y-1 max-sm:basis-full">
                When (local time)
                <Input name="at" type="datetime-local" required />
              </label>
              <label className="space-y-1">
                Repeat
                <select
                  name="hours"
                  className="bg-card block h-9 rounded-lg border px-3"
                >
                  <option value="">Once</option>
                  <option value="24">Every 24 hours</option>
                  <option value="168">Every 7 days</option>
                </select>
              </label>
            </div>
          ) : (
            <div className="space-y-1">
              <label htmlFor="automation-source" className="block">
                {kind === "release"
                  ? "Public GitHub repository link"
                  : kind === "document"
                    ? "Google Doc link"
                    : kind === "reply"
                      ? "Gmail thread link"
                      : "Public job link"}
              </label>
              <Input
                id="automation-source"
                key={kind}
                name="url"
                type="url"
                required
                placeholder="https://…"
                aria-describedby={
                  kind === "opening" ? "job-link-help" : undefined
                }
              />
              {kind === "opening" && (
                <span
                  id="job-link-help"
                  className="text-muted-foreground block text-xs"
                >
                  Greenhouse, Lever, Ashby or SmartRecruiters
                </span>
              )}
            </div>
          )}
          {kind === "document" && (
            <label className="block space-y-1">
              Stop when this phrase appears (optional)
              <Input
                name="phrase"
                maxLength={120}
                placeholder="Ready for review"
              />
              <span className="text-muted-foreground text-xs">
                I’ll read this document now and every 24 hours. With a phrase,
                I’ll tell you once when it’s present. Leave it blank for alerts
                about text changes.
              </span>
            </label>
          )}
          {kind === "reply" && (
            <label className="block space-y-1">
              Only from (optional)
              <Input
                name="sender"
                type="email"
                placeholder="someone@example.com"
              />
            </label>
          )}
          <label className="block space-y-1">
            Stop checking (optional)
            <Input type="datetime-local" name="end" />
          </label>
          <p className="text-muted-foreground text-xs">
            {kind === "release"
              ? "I’ll check this public repository daily and notify you when a new stable release appears. "
              : kind === "opening"
                ? "I’ll check daily until the listing closes. For Ashby, I read the company’s public board and track only your job. "
                : kind === "reply"
                  ? "I’ll stop after the first matching incoming Gmail reply. "
                  : ""}
            Checks stop after one year at the latest.
          </p>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <Button disabled={add.isPending} size="sm">
            {add.isPending ? "Saving…" : "Save automation"}
          </Button>
        </form>
      )}
    </section>
  );
}
