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
export function LinkedReviewHelp({
  item,
}: {
  item: RouterOutputs["pending"]["list"][number];
}) {
  return (
    <p className="text-sm">
      {item.channel === "telegram" && item.conversationId?.startsWith("tg-")
        ? "If the original Telegram chat is still linked, ask “review draft” there. Use Reply on the new preview."
        : "Discard this draft and request a new one in a private Hedwigs chat."}
    </p>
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
  const reject = api.pending.reject.useMutation({ onSettled: refresh });
  const error = reject.error;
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
              {item.conversationId && item.channel === "web" ? (
                <a
                  className="text-primary underline"
                  href={"/dashboard/c/" + item.conversationId}
                >
                  Ask “review draft” in chat
                </a>
              ) : (
                <LinkedReviewHelp item={item} />
              )}
              {item.channel === "web" && item.kind === "send_email" && (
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
                disabled={reject.isPending}
                onClick={() => reject.mutate({ id: item.id })}
              >
                Discard draft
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
    </>
  );
}
