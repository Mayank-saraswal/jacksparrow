"use client";

import * as React from "react";

import { api } from "@/trpc/react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/app/_components/toast";

const STATUS_STYLES: Record<string, string> = {
  scheduled: "text-primary",
  sent: "text-muted-foreground",
  failed: "text-destructive",
  uncertain: "text-amber-900 dark:text-amber-200",
  canceled: "text-muted-foreground line-through",
};

export function ScheduledList({
  reviewOnly = false,
}: {
  reviewOnly?: boolean;
}) {
  const { toast } = useToast();
  const utils = api.useUtils();
  const [filter, setFilter] = React.useState<"all" | "needsReview">("all");
  const [trail, setTrail] = React.useState<string[]>([]);
  const filters = React.useRef<HTMLDivElement>(null);
  const before = trail.at(-1);
  const outbox = api.scheduling.list.useQuery(undefined, {
    enabled: !reviewOnly,
  });
  const reviews = api.scheduling.webReviewPage.useQuery(
    { before, filter },
    { enabled: reviewOnly },
  );
  const list = reviewOnly ? reviews : outbox;
  const rows = list.isError
    ? []
    : ((reviewOnly ? reviews.data?.items : outbox.data) ?? []);
  const older = reviews.data?.nextCursor;
  function move(next: string[]) {
    setTrail(next);
    filters.current?.scrollIntoView({ block: "nearest" });
  }

  const review = api.scheduling.setReviewed.useMutation({
    // A response can be lost after committing. Read back the current marker
    // before offering another change, including when the version was stale.
    onSettled: () =>
      Promise.all([
        utils.scheduling.list.invalidate(),
        utils.scheduling.webReviewPage.invalidate(),
      ]),
  });
  const cancel = api.scheduling.cancel.useMutation({
    onSuccess: () => {
      void utils.scheduling.list.invalidate();
      void utils.scheduling.pendingCount.invalidate();
      toast({ title: "Canceled", duration: 3000 });
    },
    onError: (e) => toast({ title: "Couldn't cancel", description: e.message }),
  });
  const retry = api.scheduling.retry.useMutation({
    onSuccess: () => {
      void utils.scheduling.list.invalidate();
      toast({ title: "Retrying…", duration: 3000 });
    },
    onError: (e) => toast({ title: "Couldn't retry", description: e.message }),
  });

  return (
    <div className="space-y-2">
      {reviewOnly && (
        <div
          ref={filters}
          role="group"
          aria-label="Review status"
          className="bg-muted mb-4 inline-grid grid-cols-2 gap-1 rounded-full p-1"
        >
          {(["all", "needsReview"] as const).map((key) => (
            <button
              type="button"
              key={key}
              aria-pressed={filter === key}
              disabled={review.isPending}
              className={cn(
                "focus-visible:ring-ring min-h-11 rounded-full px-4 text-sm focus-visible:ring-2 sm:min-h-9",
                filter === key
                  ? "bg-background text-foreground font-medium shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
              onClick={() => {
                if (filter === key) return;
                setFilter(key);
                setTrail([]);
              }}
            >
              {key === "all" ? "All" : "Needs review"}
            </button>
          ))}
        </div>
      )}
      {list.isLoading ? (
        <div
          role="status"
          aria-label="Loading scheduled mail"
          className="space-y-2"
        >
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : list.isError ? (
        <button type="button" onClick={() => void list.refetch()}>
          Couldn’t load scheduled mail. Retry
        </button>
      ) : (
        !rows.length && (
          <p
            role="status"
            className="border-border text-muted-foreground rounded-md border border-dashed p-8 text-center text-sm"
          >
            {!reviewOnly
              ? "Nothing scheduled. Use “Send later” from the composer."
              : before
                ? "No older emails here. Go back to newer messages."
                : filter === "needsReview"
                  ? "Nothing needs review. Choose All to see reviewed emails."
                  : "No unconfirmed scheduled emails."}
          </p>
        )
      )}
      {rows.map((r) => (
        <div
          key={r.id}
          className="border-border bg-card flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
        >
          <div
            className={cn(
              "min-w-0 flex-1",
              r.status === "uncertain" && "basis-full space-y-1 sm:basis-0",
            )}
          >
            <p
              id={`scheduled-subject-${r.id}`}
              className={cn(
                "text-sm font-medium",
                r.status === "uncertain" ? "wrap-anywhere" : "truncate",
              )}
            >
              {r.subject || "(no subject)"}
            </p>
            <p
              id={`scheduled-to-${r.id}`}
              className={cn(
                "text-muted-foreground text-xs",
                r.status === "uncertain" ? "wrap-anywhere" : "truncate",
              )}
            >
              To {r.to.join(", ") || "—"}
            </p>
            {r.error && r.status !== "uncertain" && (
              <p className="text-destructive text-xs">{r.error}</p>
            )}
          </div>
          <div
            className={cn(
              "flex shrink-0 items-center gap-3",
              r.status === "uncertain" && "max-sm:w-full",
            )}
          >
            <div
              className={cn(
                "text-right",
                r.status === "uncertain" &&
                  "max-sm:flex max-sm:flex-1 max-sm:flex-wrap max-sm:items-center max-sm:justify-between max-sm:gap-1",
              )}
            >
              <p
                className={cn(
                  "text-xs font-medium capitalize",
                  STATUS_STYLES[r.status] ?? "",
                )}
              >
                {r.status === "uncertain" ? "Unconfirmed" : r.status}
              </p>
              <p className="text-muted-foreground text-[11px]">
                {new Date(r.sentAt ?? r.sendAt).toLocaleString()}
              </p>
            </div>
            {r.status === "scheduled" && (
              <Button
                size="xs"
                variant="outline"
                onClick={() => cancel.mutate({ id: r.id })}
              >
                Cancel
              </Button>
            )}
            {r.status === "failed" && (
              <Button
                size="xs"
                variant="outline"
                onClick={() => retry.mutate({ id: r.id })}
              >
                Retry
              </Button>
            )}
          </div>
          {r.status === "uncertain" && r.error && (
            <p className="text-muted-foreground basis-full text-xs">
              {r.error}
            </p>
          )}
          {r.status === "uncertain" && (
            <div className="flex basis-full flex-wrap items-center justify-between gap-2 border-t pt-2">
              <p role="status" className="text-muted-foreground text-xs">
                {r.reviewedAt
                  ? "Reviewed " +
                    r.reviewedAt.toLocaleDateString(undefined, {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })
                  : "Needs review"}
              </p>
              <Button
                variant="outline"
                className="min-h-11 rounded-full px-4 sm:min-h-9"
                aria-describedby={`scheduled-subject-${r.id} scheduled-to-${r.id}`}
                disabled={review.isPending}
                onClick={() =>
                  review.mutate({
                    id: r.id,
                    version: r.reviewVersion,
                    reviewed: !r.reviewedAt,
                  })
                }
              >
                {review.isPending && review.variables?.id === r.id
                  ? "Saving…"
                  : r.reviewedAt
                    ? "Undo review"
                    : "Mark reviewed"}
              </Button>
              {review.error && review.variables?.id === r.id && (
                <p role="alert" className="text-destructive basis-full text-xs">
                  Couldn’t confirm that change. Check the latest review above.
                </p>
              )}
            </div>
          )}
        </div>
      ))}
      {reviewOnly && (before ?? older) && (
        <nav
          aria-label="Email pages"
          className="flex justify-between gap-2 pt-3"
        >
          {before && (
            <Button
              variant="outline"
              className="min-h-11 rounded-full px-4"
              disabled={review.isPending}
              onClick={() => move(trail.slice(0, -1))}
            >
              Newer
            </Button>
          )}
          {older && !list.isError && (
            <Button
              variant="outline"
              className="ml-auto min-h-11 rounded-full px-4"
              disabled={review.isPending}
              onClick={() => move([...trail, older])}
            >
              Older
            </Button>
          )}
        </nav>
      )}
    </div>
  );
}
