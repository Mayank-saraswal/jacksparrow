"use client";
import Link from "next/link";
import { X, ArrowUpRight } from "@phosphor-icons/react";
import { api } from "@/trpc/react";
import type { InboxInsight } from "@/inngest/jobs/insight";

export function InsightCard({
  insight,
  inline = false,
}: {
  insight: InboxInsight;
  inline?: boolean;
}) {
  const utils = api.useUtils();
  const dismiss = api.feed.dismissInsight.useMutation({
    onSettled: () => utils.feed.invalidate(),
  });
  return (
    <article className="bg-card border-border relative rounded-2xl border p-4 pr-10 text-sm [overflow-wrap:anywhere]">
      <p className="text-muted-foreground flex items-center gap-2 text-xs">
        <span className="text-primary font-medium capitalize">
          {insight.label}
        </span>
        {insight.sender} ·{" "}
        {insight.timestamp.toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
        })}
      </p>
      {!inline && (
        <Link
          href={"/inbox?thread=" + encodeURIComponent(insight.threadId)}
          className="mt-2 block font-medium hover:underline"
        >
          {insight.title || "Open message"} <ArrowUpRight className="inline" />
        </Link>
      )}
      {insight.reason && (
        <p className="text-muted-foreground mt-1">{insight.reason}</p>
      )}
      <button
        type="button"
        aria-label={"Dismiss suggestion for " + insight.title}
        className="hover:bg-muted absolute top-1 right-1 rounded-full p-2.5"
        disabled={dismiss.isPending}
        onClick={() => dismiss.mutate({ id: insight.id })}
      >
        <X size={16} />
      </button>
      {dismiss.error && (
        <p role="alert">Couldn’t dismiss this suggestion. Please retry.</p>
      )}
    </article>
  );
}
