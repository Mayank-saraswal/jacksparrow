"use client";

import * as React from "react";
import { api } from "@/trpc/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/app/_components/toast";
import { PersonalExport } from "./personal-export";

export function AccountData() {
  const { toast } = useToast(),
    utils = api.useUtils();
  const status = api.account.deletionStatus.useQuery();
  const archive = api.account.exportStatus.useQuery(undefined, {
    refetchInterval: (q) =>
      ["queued", "building"].includes(q.state.data?.state ?? "") ? 4000 : false,
  });
  const [confirmEmail, setEmail] = React.useState("");
  const refresh = () => {
    setEmail("");
    void utils.account.invalidate();
  };
  const request = api.account.exportData.useMutation({
    onSuccess: refresh,
    onError: () =>
      toast({
        title: "Export unavailable",
        description: "Check your account status and try again later.",
      }),
  });
  const remove = api.account.requestDeletion.useMutation({
    onSuccess: refresh,
    onError: () =>
      toast({
        title: "Couldn't schedule deletion",
        description: "Check your verified primary email and account status.",
      }),
  });
  const cancel = api.account.cancelDeletion.useMutation({
    onSuccess: refresh,
    onError: () => {
      refresh();
      toast({ title: "Couldn't cancel deletion" });
    },
  });
  const data = status.data,
    file = archive.data;
  if (status.isPending) return <p role="status">Checking account status…</p>;
  if (status.isError)
    return (
      <Button onClick={() => void status.refetch()}>
        Retry account status
      </Button>
    );
  if (data?.deletionScheduledAt)
    return (
      <section className="space-y-2 text-sm" aria-live="polite">
        <h2 className="font-semibold">Account deletion</h2>
        {data.cancelable && data.ticket ? (
          <>
            <p>
              Scheduled for{" "}
              {new Date(data.deletionScheduledAt).toLocaleString()}. Work is
              paused.
            </p>
            <Button
              disabled={cancel.isPending}
              onClick={() => cancel.mutate({ ticket: data.ticket! })}
            >
              Cancel deletion
            </Button>
            <p>
              Review paused work and canceled mail separately after
              cancellation.
            </p>
          </>
        ) : (
          <p>
            {data.stage === "done"
              ? "Account deletion verified."
              : data.reason
                ? "Deletion is incomplete. A hold or verification failure needs review."
                : "Deletion is in progress. You can no longer cancel it."}
          </p>
        )}
      </section>
    );
  return (
    <div className="space-y-8">
      <PersonalExport />
      <section className="text-muted-foreground space-y-2 text-xs">
        <h2 className="text-foreground text-sm font-semibold">
          Account inventory
        </h2>
        <p>
          Download a personal JSON inventory of preferences, chat and Bot
          activity, tasks, memory records, summary dates and audit history. It
          excludes shared workspaces, message bodies, drafts, credentials and
          provider data.
        </p>
        <div role="status">
          {archive.isError ? (
            <Button onClick={() => void archive.refetch()}>
              Retry export status
            </Button>
          ) : file?.state === "ready" ? (
            <>
              <a
                className="underline"
                href={"/api/account/export?ticket=" + file.id}
              >
                Download personal JSON
              </a>{" "}
              · Available until {new Date(file.expires).toLocaleString()}
            </>
          ) : file?.state === "failed" ? (
            "Export failed. Check private storage or size limits before retrying."
          ) : file?.state === "expired" ? (
            "This export expired. Cleanup is pending."
          ) : file ? (
            "Preparing your export…"
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={archive.isPending || request.isPending}
              onClick={() => request.mutate()}
            >
              Request export
            </Button>
          )}
        </div>
      </section>
      <section className="space-y-2">
        <h2 className="text-destructive text-sm font-semibold">
          Delete your account
        </h2>
        <p id="deletion-policy" className="text-muted-foreground text-xs">
          Type your verified primary email to schedule permanent deletion of
          your Hedwigs data and sign-in after seven days. Work pauses
          immediately. Scheduled emails are canceled. Canceling deletion won’t
          restart them. Shared workspace records, required audit and billing
          history may remain. This does not delete originals at connected
          providers or remote memory services.
        </p>
        <div className="flex flex-wrap gap-2">
          <Input
            type="email"
            aria-label="Confirm primary email"
            aria-describedby="deletion-policy"
            value={confirmEmail}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="h-8 max-w-xs text-xs"
          />
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive hover:text-destructive"
            disabled={!confirmEmail || !data?.version || remove.isPending}
            onClick={() =>
              data?.version &&
              remove.mutate({ confirmEmail, version: data.version })
            }
          >
            Schedule deletion
          </Button>
        </div>
      </section>
    </div>
  );
}
