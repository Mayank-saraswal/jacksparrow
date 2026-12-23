"use client";
import { useState } from "react";
import { api, type RouterOutputs } from "@/trpc/react";
import { Button } from "@/components/ui/button";
import { PendingTray } from "./pending-tray";

export function Preview({
  item,
}: {
  item: RouterOutputs["pending"]["list"][number];
}) {
  return (
    <div className="min-w-0 text-sm">
      <p className="text-muted-foreground mb-3 text-xs">
        {item.account} ·{" "}
        {item.expiresAt
          ? "Expires " + item.expiresAt.toLocaleString()
          : "New approval needed"}
      </p>
      <dl className="space-y-2">
        {Object.entries(item.draftPayload as Record<string, unknown>).map(
          ([key, value]) =>
            value !== "" &&
            value != null && (
              <div key={key}>
                <dt className="text-muted-foreground text-xs capitalize">
                  {key.replace(/([A-Z])/g, " $1")}
                </dt>
                <dd className="[overflow-wrap:anywhere] whitespace-pre-wrap">
                  {Array.isArray(value)
                    ? value.join(", ")
                    : typeof value === "string"
                      ? value
                      : JSON.stringify(value)}
                </dd>
              </div>
            ),
        )}
      </dl>
    </div>
  );
}
export function Reviews({ conversationId }: { conversationId?: string }) {
  const list = api.pending.list.useQuery();
  const [open, setOpen] = useState(false);
  const utils = api.useUtils();
  const refresh = async () => {
    await Promise.all([
      utils.pending.invalidate(),
      utils.assistant.list.invalidate(),
    ]);
  };
  const approve = api.pending.approve.useMutation({ onSettled: refresh });
  const reject = api.pending.reject.useMutation({ onSettled: refresh });
  const error = approve.error ?? reject.error;
  return (
    <>
      {list.data
        ?.filter(
          (item) => !conversationId || item.conversationId === conversationId,
        )
        .map((item) => (
          <article
            key={item.id}
            className="bg-card my-5 rounded-2xl border p-5 shadow-sm"
          >
            <h3 className="mb-2 text-sm font-semibold">
              Review · {item.kind.replaceAll("_", " ")}
            </h3>
            <Preview item={item} />
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={
                  approve.isPending ||
                  reject.isPending ||
                  !item.expiresAt ||
                  item.expiresAt <= new Date()
                }
                onClick={() => approve.mutate({ id: item.id })}
              >
                Approve
              </Button>
              {item.kind === "send_email" && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setOpen(true)}
                >
                  Edit
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                disabled={approve.isPending || reject.isPending}
                onClick={() => reject.mutate({ id: item.id })}
              >
                Reject
              </Button>
            </div>
          </article>
        ))}
      {open && <PendingTray open={open} onOpenChange={setOpen} />}
      {error && (
        <p role="alert" className="text-destructive">
          {error.message}
        </p>
      )}
      {approve.data && <p role="status">{approve.data.summary}</p>}
    </>
  );
}
