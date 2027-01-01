import { directFetch } from "@/server/scale/http";
import "server-only";

import { env } from "@/env";
import { logger } from "@/server/logger";

/**
 * Thin wrapper over the mem0 platform REST API (https://docs.mem0.ai).
 *
 * Used to give the assistant chat long-term, per-user memory: relevant facts
 * are recalled only with opt-in. Chat writes local explicit facts. Remote add is
 * a graceful no-op when `MEM0_API_KEY` is absent, so the chat keeps working
 * without memory configured.
 */

const MEM0_BASE = "https://api.mem0.ai/v1";

type Mem0Message = { role: "user" | "assistant"; content: string };

function authHeaders(key: string): Record<string, string> {
  return {
    Authorization: `Token ${key}`,
    "Content-Type": "application/json",
  };
}

/** Returns recalled memory snippets relevant to `query`, newest-first. */
export async function searchMemories(
  userId: string,
  query: string,
  limit = 5,
): Promise<string[]> {
  const key = env.MEM0_API_KEY;
  if (!key || !query.trim()) return [];

  try {
    const res = await directFetch(
      "mem0",
      "read",
      { kind: "user", userId },
      `https://api.mem0.ai/v3/memories/search/`,
      {
        method: "POST",
        signal: AbortSignal.timeout(1500),
        headers: authHeaders(key),
        body: JSON.stringify({
          query,
          filters: { user_id: userId },
          top_k: limit,
        }),
      },
    );
    if (!res.ok) {
      logger.warn("mem0.search failed", { status: res.status });
      return [];
    }
    const data = (await res.json()) as
      | { memory?: string }[]
      | { results?: { memory?: string }[] };
    const rows = Array.isArray(data) ? data : (data.results ?? []);
    return rows
      .map((r) => r.memory)
      .filter((m): m is string => typeof m === "string" && m.length > 0)
      .slice(0, limit);
  } catch {
    logger.warn("mem0.search error");
    return [];
  }
}

/** Persists a chat exchange so future turns can recall it. Fire-and-forget. */
export async function addMemories(
  userId: string,
  messages: Mem0Message[],
): Promise<void> {
  const key = env.MEM0_API_KEY;
  if (!key || messages.length === 0) return;

  try {
    const res = await directFetch(
      "mem0",
      "write",
      { kind: "user", userId },
      `${MEM0_BASE}/memories/`,
      {
        method: "POST",
        signal: AbortSignal.timeout(1500),
        headers: authHeaders(key),
        body: JSON.stringify({ messages, user_id: userId }),
      },
    );
    if (!res.ok) {
      logger.warn("mem0.add failed", { status: res.status });
    }
  } catch {
    logger.warn("mem0.add error");
  }
}

/** Whether long-term chat memory is configured. */
export function memoryEnabled(): boolean {
  return Boolean(env.MEM0_API_KEY);
}
