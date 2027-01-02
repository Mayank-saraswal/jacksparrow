"use client";

import { usePathname } from "next/navigation";
import * as React from "react";
import { Sparkle, Tray } from "@phosphor-icons/react";

import { api } from "@/trpc/react";
import { Button } from "@/components/ui/button";
import { ChatPanel } from "./chat-panel";
import { PendingTray } from "./pending-tray";

export function AgentDock() {
  const pathname = usePathname() ?? "/";
  const utils = api.useUtils();
  const [chatOpen, setChatOpen] = React.useState(false);
  const [trayOpen, setTrayOpen] = React.useState(false);
  const [prompt, setPrompt] = React.useState("");
  const count = api.pending.count.useQuery(undefined, {
    refetchInterval: 60000,
  });
  const n = count.data ?? 0;

  // Opened from the command palette's "Ask AI" entry.
  React.useEffect(() => {
    const onAsk = (e: Event) => {
      const detail = (e as CustomEvent<{ prompt?: string }>).detail;
      setPrompt(detail?.prompt ?? "");
      setChatOpen(true);
    };
    window.addEventListener("hedwigs:ask-ai", onAsk);
    return () => window.removeEventListener("hedwigs:ask-ai", onAsk);
  }, []);

  return (
    <>
      {pathname !== "/" &&
        !/^\/(dashboard|activity|automations|subscriptions)/.test(pathname) && (
          <div
            id="tour-dock"
            className="fixed right-4 bottom-4 z-40 flex items-center gap-2"
          >
            <Button
              variant="outline"
              size="sm"
              className="relative rounded-full"
              aria-label={n > 0 ? `Pending (${n})` : "Pending"}
              onClick={() => setTrayOpen(true)}
            >
              <Tray /> <span className="dock-label">Pending</span>
              {n > 0 && (
                <span className="dock-count bg-primary text-primary-foreground absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full text-[10px] font-semibold">
                  {n > 99 ? "99+" : n}
                </span>
              )}
            </Button>
            <Button
              size="sm"
              aria-label="Ask AI"
              className="rounded-full"
              onClick={() => setChatOpen(true)}
            >
              <Sparkle weight="fill" /> <span className="dock-label">Ask AI</span>
            </Button>
          </div>
        )}

      <ChatPanel
        open={chatOpen}
        onOpenChange={setChatOpen}
        initialPrompt={prompt}
        onActivity={() => void utils.pending.count.invalidate()}
      />
      <PendingTray open={trayOpen} onOpenChange={setTrayOpen} />
    </>
  );
}
