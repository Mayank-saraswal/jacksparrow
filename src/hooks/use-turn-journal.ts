"use client";
import { useAuth } from "@clerk/nextjs";
import { useEffect, useState, useRef } from "react";
import {
  watchJournal,
  discovery,
  wakeTurns,
  stopPath,
  type Target,
  type Snapshot,
} from "@/lib/turn-recovery";

export async function stopRequest(room: string, t: Target) {
  const r = await fetch(stopPath(room, t), {
    method: "DELETE",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (r.headers.get("x-turn-state") !== "canceled")
    throw Error("Stop unconfirmed");
  wakeTurns();
}
export function useTurnJournal(room?: string, enabled = true) {
  const { userId, orgId, sessionId } = useAuth();
  const key = JSON.stringify([userId, orgId, sessionId, room]);
  const [record, save] = useState<{ key: string; page: Snapshot | null }>();
  const active = useRef<string>(key);
  active.current = key;
  useEffect(() => {
    if (!enabled || !userId) return;
    const off = watchJournal(
      async () => {
        const response = await fetch(discovery(room), {
          signal: AbortSignal.timeout(10000),
          cache: "no-store",
          redirect: "error",
        });
        if (!response.ok) throw Error("Chat unavailable");
        return (await response.json()) as Snapshot;
      },
      (page) => {
        if (active.current === key) save({ key, page });
      },
      () => document.hidden,
    );
    const sync = () => {
      if (!document.hidden) wakeTurns();
    };
    window.addEventListener("focus", sync);
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      off();
      window.removeEventListener("focus", sync);
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [userId, key, room, enabled]);
  return record?.key === key ? record.page : undefined;
}
