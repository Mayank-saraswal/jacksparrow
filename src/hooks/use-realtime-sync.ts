"use client";
import { wakeTurns } from "@/lib/turn-recovery";
import { useRef, useEffect } from "react";
import { useAuth } from "@clerk/nextjs";
type Topic = "assistant" | "email" | "event" | "slack";
const listeners = new Set<(type: Topic) => void>();
let source: EventSource | undefined;

export function useRealtimeSync(
  userId: string | null | undefined,
  onChange: (row: { type: Topic }) => void,
) {
  const latest = useRef(onChange);
  latest.current = onChange;
  const { orgId, sessionId } = useAuth();
  useEffect(() => {
    if (!userId) return;
    const pending = new Set<Topic>();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const receive = (type: Topic) => {
      pending.add(type);
      timeout ??= setTimeout(() => {
        timeout = undefined;
        for (const topic of pending) latest.current({ type: topic });
        pending.clear();
      }, 150);
    };
    listeners.add(receive);
    if (!source) {
      source = new EventSource("/api/live");
      source.onopen = wakeTurns;
      source.onmessage = (event: MessageEvent<string>) => {
        if (["turn", "refresh", "assistant"].includes(event.data)) wakeTurns();
        if (event.data === "turn") return;
        for (const notify of listeners) {
          if (event.data === "refresh")
            (["email", "event", "assistant"] as const).forEach(notify);
          else notify(event.data as Topic);
        }
      };
    }
    return () => {
      clearTimeout(timeout);
      listeners.delete(receive);
      if (!listeners.size) {
        source?.close();
        source = undefined;
      }
    };
  }, [userId, orgId, sessionId]);
}
