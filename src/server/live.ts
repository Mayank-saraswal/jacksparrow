import "server-only";
import { Client } from "pg";
import { z } from "zod";
import { env } from "@/env";

const hint = z.object({
  owner: z.string(),
  type: z.enum(["assistant", "email", "event", "slack", "turn"]),
});
type Subscriber = (owner: string | null, topic: string) => void;
const subscribers = new Set<Subscriber>();
let client: Client | undefined;
let retry: ReturnType<typeof setTimeout> | undefined;

async function connect() {
  if (client || retry || !subscribers.size) return;
  const current = new Client({
    connectionString: env.DIRECT_URL,
    connectionTimeoutMillis: 6000,
    keepAlive: true,
  });
  client = current;
  function lost() {
    if (client !== current) return;
    client = undefined;
    void current.end().catch(() => undefined);
    retry = setTimeout(() => {
      retry = undefined;
      void connect();
    }, 4000);
  }
  current.on("error", lost).on("end", lost);
  current.on("notification", ({ payload }) => {
    if (current !== client || !payload) return;
    try {
      const { owner, type } = hint.parse(JSON.parse(payload));
      for (const send of subscribers) send(owner, type);
    } catch {
      /* Ignore malformed notifications. */
    }
  });
  try {
    await current.connect();
    await current.query("LISTEN hedwigs_changes");
    if (client === current)
      for (const send of subscribers) send(null, "refresh");
  } catch {
    lost();
  }
}

export function subscribe(send: Subscriber) {
  subscribers.add(send);
  if (client) send(null, "refresh");
  void connect();
  return () => {
    subscribers.delete(send);
    if (!subscribers.size && retry) {
      clearTimeout(retry);
      retry = undefined;
    }
    if (!subscribers.size && client) {
      const old = client;
      client = undefined;
      void old.end().catch(() => undefined);
    }
  };
}
