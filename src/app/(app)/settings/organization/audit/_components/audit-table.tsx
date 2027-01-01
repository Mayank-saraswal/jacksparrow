"use client";

import * as React from "react";

import { api } from "@/trpc/react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/app/_components/toast";
import { AUDIT_ACTIONS } from "@/server/audit/actions";

export function AuditTable() {
  const { toast } = useToast();
  const [action, setAction] = React.useState("");
  const [actorUserId, setActorUserId] = React.useState("");
  const opener = React.useRef<HTMLButtonElement>(null);
  const [detail, setDetail] = React.useState<Record<string, unknown> | null>(
    null,
  );

  const filters = {
    ...(action ? { action: action as (typeof AUDIT_ACTIONS)[number] } : {}),
    ...(actorUserId ? { actorUserId } : {}),
  };

  const list = api.auditLog.list.useInfiniteQuery(
    { limit: 50, ...filters },
    {
      getNextPageParam: (p) => p.nextCursor,
      retry: false,
    },
  );
  const exportCsv = api.auditLog.requestExport.useMutation({
    onSuccess: () =>
      toast({
        title: "Export started",
        description: "You'll get a download link when it's ready.",
      }),
  });

  if (list.isError) {
    return (
      <div className="rounded-md border border-border bg-card p-6 text-center">
        <p className="text-sm text-muted-foreground">
          Audit logs are an Enterprise feature.
        </p>
        <Button asChild size="sm" className="mt-3">
          <a href="/settings/billing">Upgrade</a>
        </Button>
      </div>
    );
  }

  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Filter by action"
          value={action}
          onChange={(e) => setAction(e.target.value)}
          className="h-8 rounded border border-border bg-background px-2 text-xs"
        >
          <option value="">All actions</option>
          {AUDIT_ACTIONS.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <Input
          aria-label="Actor user id"
          value={actorUserId}
          onChange={(e) => setActorUserId(e.target.value)}
          placeholder="Actor user id"
          className="h-8 w-48 text-xs"
        />
        <div className="flex-1" />
        <Button
          size="xs"
          variant="outline"
          disabled={exportCsv.isPending}
          onClick={() => exportCsv.mutate(filters)}
        >
          Export CSV
        </Button>
      </div>

      <div className="rounded-md border border-border">
        <table className="w-full text-left text-xs [overflow-wrap:anywhere] max-lg:block">
          <thead className="bg-muted/50 text-muted-foreground max-lg:sr-only">
            <tr>
              <th className="px-3 py-2 font-medium">Time</th>
              <th className="px-3 py-2 font-medium">Actor</th>
              <th className="px-3 py-2 font-medium">Action</th>
              <th className="px-3 py-2 font-medium">Target</th>
              <th className="px-3 py-2"><span className="sr-only">Details</span></th>
            </tr>
          </thead>
          <tbody className="max-lg:block">
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-border max-lg:grid max-lg:grid-cols-[minmax(0,1fr)_auto] max-lg:gap-x-2 max-lg:gap-y-1 max-lg:p-3 max-lg:first:border-t-0 max-lg:[&>td]:p-0">
                <td className="px-3 py-1.5 tabular-nums text-muted-foreground max-lg:col-span-2">
                  {new Date(r.createdAt).toLocaleString()}
                </td>
                <td className="px-3 py-1.5">
                  <span className="text-muted-foreground lg:hidden">Actor · </span>
                  {r.actorType === "user"
                    ? (r.actorUserId?.replace(/^user_/, "").slice(0, 8) ?? "—")
                    : r.actorType}
                </td>
                <td className="px-3 py-1.5 font-mono">{r.action}</td>
                <td className="px-3 py-1.5 text-muted-foreground">
                  <span className="lg:hidden">Target · </span>
                  {r.targetType}
                  {r.targetId ? `:${r.targetId.slice(0, 8)}` : ""}
                </td>
                <td className="px-3 py-1.5 text-right max-lg:col-start-2 max-lg:row-span-3 max-lg:row-start-2 max-lg:self-center">
                  <button
                    onClick={(event) => {
                      opener.current = event.currentTarget;
                      setDetail(r.meta as Record<string, unknown>);
                    }}
                    className="text-primary hover:underline max-lg:min-h-11 max-lg:px-1"
                  >
                    Details
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && !list.isLoading && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                  No audit events.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {list.hasNextPage && (
        <Button
          size="sm"
          variant="outline"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          Load more
        </Button>
      )}

      <Dialog open={!!detail} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent
          aria-describedby={undefined}
          className="max-h-[70dvh] w-[calc(100%-2rem)]"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            opener.current?.focus();
          }}
        >
          <DialogTitle>Event meta</DialogTitle>
          <pre className="overflow-auto rounded bg-muted p-2 text-[11px] whitespace-pre-wrap [overflow-wrap:anywhere]">
            {JSON.stringify(detail, null, 2)}
          </pre>
        </DialogContent>
      </Dialog>
    </div>
  );
}
