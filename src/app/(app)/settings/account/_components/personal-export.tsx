"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";

type Preview = {
  ticket: string;
  version: 2;
  scope: "personal-direct";
  counts: Record<
    "settings" | "messages" | "memory" | "preferences" | "tasks" | "runs",
    number
  >;
  redacted: number;
  expires: string;
  total: number;
  bytes: number;
};

function failure(status: number) {
  switch (status) {
    case 401:
      return "Sign in again to preview your data.";
    case 403:
      return "Open your personal account in Hedwigs to export.";
    case 409:
      return "This preview is no longer valid. Check your account and preview again.";
    case 413:
      return "This file exceeds 10,000 records or 8 MiB. Nothing was downloaded.";
    default:
      return "Couldn’t prepare the file. Check your connection and try again.";
  }
}

export function PersonalExport() {
  const [preview, setPreview] = React.useState<Preview>();
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState("");
  const request = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => request.current?.abort(), []);
  React.useEffect(() => {
    if (!preview || busy) return;
    const timer = window.setTimeout(
      () => {
        setPreview(undefined);
        setNotice("This preview expired. Preview your data again.");
      },
      Math.max(0, Date.parse(preview.expires) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [preview, busy]);

  async function run(approval?: Preview) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setNotice("");
    const timeout = window.setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch("/api/account/export", {
        method: "POST",
        cache: "no-store",
        mode: "same-origin",
        credentials: "same-origin",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          approval
            ? {
                version: 2,
                action: "download",
                ticket: approval.ticket,
                confirm: "EXPORT_PERSONAL_DATA",
              }
            : { version: 2, action: "preview" },
        ),
        signal: controller.signal,
      });
      if (!response.ok) {
        setPreview(undefined);
        setNotice(failure(response.status));
        return;
      }
      if (!approval) {
        const data = (await response.json()) as Preview;
        if (
          data.version !== 2 ||
          data.scope !== "personal-direct" ||
          !data.ticket ||
          !Number.isFinite(Date.parse(data.expires))
        )
          throw Error();
        setPreview(data);
        return;
      }
      const file = await response.blob();
      if (
        file.size !== approval.bytes ||
        file.type.split(";")[0] !== "application/json" ||
        controller.signal.aborted
      )
        throw Error();
      const url = URL.createObjectURL(file);
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = "hedwigs-personal-v2.json";
        link.click();
        setPreview(undefined);
        setNotice("Download requested. Keep the file private.");
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      setPreview(undefined);
      setNotice(failure(0));
    } finally {
      window.clearTimeout(timeout);
      request.current = null;
      setBusy(false);
    }
  }

  return (
    <section className="text-muted-foreground space-y-2 text-xs">
      <h2 className="text-foreground text-sm font-semibold">
        Your personal content
      </h2>
      <p>
        Download your own direct chat messages, preferences, personal memories
        and task outcomes as JSON. We can usually verify the author of a message
        for 30 days.
      </p>
      <p>
        Excludes workspaces, Bot rooms, linked channels, replies, attachments,
        provider records and raw task results. Sensitive or unverified text may
        be withheld. Review the file before sharing it.
      </p>
      <div role="status" className="space-y-1">
        {busy
          ? preview
            ? "Checking access and preparing your download…"
            : "Checking your personal records…"
          : notice}
        {preview && !busy && (
          <>
            <p className="text-foreground font-medium">
              Total records {preview.total} · Text fields withheld{" "}
              {preview.redacted}
            </p>
            <dl className="grid grid-cols-2 gap-x-5 gap-y-1 py-1 sm:grid-cols-3">
              {Object.entries({
                Messages: preview.counts.messages,
                Memories: preview.counts.memory,
                Preferences: preview.counts.preferences,
                Settings: preview.counts.settings,
                Tasks: preview.counts.tasks,
                Runs: preview.counts.runs,
              }).map(([name, count]) => (
                <div key={name} className="flex justify-between gap-1">
                  <dt>{name}</dt>
                  <dd className="text-foreground tabular-nums">{count}</dd>
                </div>
              ))}
            </dl>
            <p>
              One download until{" "}
              {new Date(preview.expires).toLocaleTimeString()}. This file
              contains private text.
            </p>
          </>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {preview ? (
          <>
            <Button size="sm" disabled={busy} onClick={() => void run(preview)}>
              Confirm and download JSON
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => setPreview(undefined)}
            >
              Dismiss
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void run()}
          >
            Preview personal data
          </Button>
        )}
      </div>
    </section>
  );
}
