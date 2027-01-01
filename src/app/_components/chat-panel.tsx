"use client";
import { composing } from "@/lib/ime";
import { useAuth } from "@clerk/nextjs";
import Link from "next/link";
import { useTurnJournal, stopRequest } from "@/hooks/use-turn-journal";
import { label, working, currentTarget, wakeTurns } from "@/lib/turn-recovery";
import { TurnUnavailable, sendTurn, type Attempt } from "@/lib/turn-client";

import * as React from "react";
import { PaperPlaneTilt } from "@phosphor-icons/react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { useChatScroll } from "./use-chat-scroll";

interface Msg {
  role: "user" | "assistant";
  content: string;
}

export function ChatPanel(props: React.ComponentProps<typeof Panel>) {
  const { userId, orgId, sessionId } = useAuth();
  return <Panel key={JSON.stringify([userId, orgId, sessionId])} {...props} />;
}
function Panel({
  open,
  onOpenChange,
  initialPrompt,
  onActivity,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPrompt?: string;
  onActivity?: () => void;
}) {
  const [thread, setThread] = React.useState<string>();
  const [notice, report] = React.useState("");
  const [stopping, wait] = React.useState(false);
  const journal = useTurnJournal(thread, open);
  const target = currentTarget(journal ?? undefined, thread);
  const ongoing = journal?.items.find(working);
  const room =
    thread ?? ongoing?.conversation ?? journal?.items[0]?.conversation;
  const active = React.useRef<AbortController | null>(null);
  React.useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );
  const [messages, setMessages] = React.useState<Msg[]>([]);
  const scroll = useChatScroll(messages);
  const [input, setInput] = React.useState("");
  const attempt = React.useRef<Attempt | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (open && initialPrompt) setInput(initialPrompt);
  }, [open, initialPrompt]);

  const send = async () => {
    const text = input.trim();
    if (!text || busy || stopping) return;
    report("");
    setInput("");
    scroll.follow();
    const next: Msg[] = [...messages, { role: "user", content: text }];
    setMessages([...next, { role: "assistant", content: "" }]);
    setBusy(true);
    const controller = new AbortController();
    active.current = controller;
    const deadline = setTimeout(() => controller.abort(), 42000);

    try {
      const res = await sendTurn(attempt, {
        signal: controller.signal,
        onAccepted: setThread,
        body: JSON.stringify({
          messages: next.slice(-1),
          draftRef:
            messages.at(-1)?.role === "assistant"
              ? messages
                  .at(-1)
                  ?.content.match(/Draft ref ([a-f0-9-]{36})$/)?.[1]
              : undefined,
          conversationId: thread,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      if (!res.ok) throw Error("No result");
      const content = await res.text();
      if (controller.signal.aborted || active.current !== controller) return;
      setThread(res.headers.get("x-conversation-id") ?? undefined);
      setMessages([...next, { role: "assistant", content }]);
      onActivity?.();
      attempt.current = null;
    } catch (err) {
      if (active.current !== controller) return;
      setMessages(attempt.current?.accepted ? next : messages);
      report(
        err instanceof TurnUnavailable
          ? err.message
          : "Can’t confirm the result. Reopen the chat or check Activity.",
      );
      if (err instanceof TurnUnavailable) attempt.current = null;
    } finally {
      clearTimeout(deadline);
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
        wakeTurns();
      }
    }
  };
  const stop = async () => {
    if (!thread || !target || stopping) return;
    wait(true);
    try {
      await stopRequest(thread, target);
      if (active.current && attempt.current?.id === target.id) {
        active.current.abort();
        active.current = null;
        attempt.current = null;
        setBusy(false);
        setMessages((rows) => rows.filter((m) => m.content));
      }
      report("Stopped.");
    } catch {
      report("Couldn’t confirm the stop. Check Activity.");
      wakeTurns();
    } finally {
      wait(false);
    }
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="gap-0">
        <SheetHeader>
          <SheetTitle>Ask AI</SheetTitle>
          <SheetDescription className="sr-only">
            Send a message to Hedwigs and review any proposed changes here.
          </SheetDescription>
        </SheetHeader>

        <div
          role="log"
          aria-label="Conversation"
          ref={scroll.attach}
          tabIndex={0}
          className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4"
        >
          {messages.length === 0 && (
            <p className="text-muted-foreground text-sm md:text-xs">
              Try: &ldquo;reply to the last email from Sarah saying I&apos;m
              in&rdquo; or &ldquo;schedule a call with bob@x.com Thursday
              9am&rdquo;. I&apos;ll draft it for your approval.
            </p>
          )}
          {messages.map((m, i) => (
            <div
              key={i}
              className={cn(
                "max-w-[85%] rounded-lg px-3 py-2 [overflow-wrap:anywhere] whitespace-pre-wrap md:text-xs",
                m.role === "user"
                  ? "bg-primary text-primary-foreground ml-auto"
                  : "bg-muted text-foreground max-md:max-w-full",
              )}
            >
              {m.content.replace(/\n\nDraft ref [a-f0-9-]{36}$/, "") ||
                (busy ? "…" : "")}
            </div>
          ))}
        </div>

        <div
          className="flex flex-wrap items-center gap-3 px-4 text-sm max-md:max-h-24 max-md:gap-y-0 max-md:overflow-y-auto max-md:[&>a]:inline-flex max-md:[&>a]:min-h-11 max-md:[&>a]:items-center max-md:[&>button]:min-h-11"
          role="status"
        >
          {notice || (busy || ongoing ? "Working…" : "")}
          {journal === null && <button onClick={wakeTurns}>Reconnect</button>}
          {target && (
            <button onClick={() => void stop()} disabled={stopping}>
              {label(target)}
            </button>
          )}
          {room && (
            <Link
              className="underline"
              onClick={() => onOpenChange(false)}
              href={"/dashboard/c/" + encodeURIComponent(room)}
            >
              Open full chat
            </Link>
          )}
        </div>
        <div className="border-border flex items-center gap-2 border-t p-3">
          <Input
            className="max-md:h-11 max-md:rounded-full max-md:px-4 max-md:text-base"
            aria-label="Message Hedwigs"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !composing(e.nativeEvent)) void send();
            }}
            placeholder="Ask me to draft an email or event…"
            disabled={busy}
          />
          <Button
            aria-label="Send message"
            className="max-md:size-11 max-md:rounded-full"
            size="icon-sm"
            onClick={() => void send()}
            disabled={busy}
          >
            <PaperPlaneTilt weight="fill" />
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
