import { recordSweep } from "@/server/scale/sweeps";
import { z } from "zod";
import { inngest } from "../client";
import { runIntent } from "@/server/scale/worker";
import { draining } from "@/server/scale/intent";
import { reservePage, type Lane, type Wake } from "@/server/scale/recovery";
import { runDue } from "./assistant";

type Run = (key: string, fn: () => Promise<Wake[]>) => Promise<Wake[]>;
type Send = (
  events: { id: string; name: string; data: Wake }[],
) => Promise<unknown>;
const names = {
  turn: "assistant/turn",
  deadline: "assistant/deadline",
  receipt: "assistant/receipt-wake",
  background: "assistant/wake",
} as const;
export const inline = (lane: Lane, w: Wake) =>
  lane === "turn"
    ? runIntent(w.id, w.userId, w.token)
    : runDue(w.id, w.userId, w.token);

// The clock is independent of the event publishing endpoint. Even a successful
// publish may never be delivered. Recovered generations use the original
// consumer directly in durable steps. No payload or output enters step history.
export async function recover(
  lane: Lane,
  run: Run,
  send: Send = (events) => inngest.send(events),
  execute: (lane: Lane, w: Wake) => Promise<unknown> = inline,
  now: () => Date = () => new Date(),
) {
  let unavailable = false;
  const pages = lane === "turn" ? 30 : lane === "background" ? 6 : 10;
  let offered = 0,
    local = 0,
    failed = 0;
  for (let i = 0; i < pages; i++) {
    const key = lane + "-" + i;
    const page = await run(key + "-reserve", async () =>
      draining() ? [] : reservePage(lane, now()),
    );
    if (!page.length) break;
    offered += page.length;
    const fallback = await run(key + "-publish", async () => {
      if (draining()) return [];
      const fresh = page.filter((w) => w.round === 1);
      if (!fresh.length || unavailable) return page;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const accepted = await Promise.race([
          send(
            fresh.map((w) => ({
              name: names[lane],
              id: "wake-" + w.token,
              data: w,
            })),
          ).then(() => true),
          new Promise<false>((resolve) => {
            timer = setTimeout(() => resolve(false), 1500);
          }),
        ]);
        if (accepted) return page.filter((w) => w.round > 1);
      } catch {
        /* A lost response cannot be distinguished from a lost publish. */
      } finally {
        clearTimeout(timer);
      }
      return page;
    });
    // Derive this from durable output, including after an Inngest replay.
    if (fallback.some((w) => w.round === 1)) unavailable = true;
    local += fallback.length;
    // At most 30 * (2 + 25) durable steps per turn clock. Separate functions
    // reserve emergency capacity for reminders and receipt checks. A failed
    // pointer does not poison the rest of the batch or trigger a blind retry.
    let waves: Promise<Wake[]>[] = [];
    for (let j = 0; j < fallback.length; j += 4) {
      const group = fallback.slice(j, j + 4);
      waves.push(
        run(key + "-local-" + j, async () => {
          if (draining()) return [];
          // One owner at a time per group. A single-user tail must not consume
          // its retry allowance merely by colliding with its own concurrent work.
          const chains = new Map<string, Promise<void>>();
          const failures = new Set<string>();
          for (const w of group) {
            const previous = chains.get(w.userId) ?? Promise.resolve();
            chains.set(
              w.userId,
              previous.then(async () => {
                try {
                  await execute(lane, w);
                } catch {
                  failures.add(w.id);
                }
              }),
            );
          }
          await Promise.all(chains.values());
          return group.filter((w) => failures.has(w.id));
        }),
      );
      if (waves.length === 2) {
        for (const rejected of await Promise.all(waves))
          failed += rejected.length;
        waves = [];
      }
    }
    for (const rejected of await Promise.all(waves)) failed += rejected.length;
  }
  return { offered, local, failed };
}

function clock(id: string, lane: Lane) {
  return inngest.createFunction(
    {
      id,
      retries: 1,
      concurrency: { limit: 2 },
      triggers: { cron: "* * * * *" },
    },
    async ({ step, event }) => {
      const summary = await recover(lane, (key, fn) => step.run(key, fn));
      await step.run("observe-sweep", () =>
        recordSweep(lane, event?.ts, summary),
      );
      return summary;
    },
  );
}
export const assistantClock = clock("assistant-clock", "deadline");
export const turnClock = clock("assistant-turn-clock", "turn");
export const receiptClock = clock("assistant-receipt-clock", "receipt");
export const backgroundClock = clock(
  "assistant-background-clock",
  "background",
);

function consumer(lane: "deadline" | "receipt") {
  return inngest.createFunction(
    {
      id: "assistant-" + lane + "-worker",
      retries: 1,
      concurrency: [{ limit: 12 }, { limit: 2, key: "event.data.userId" }],
      triggers: { event: names[lane] },
    },
    async ({ step, event }) => {
      const w = z
        .object({
          id: z.string(),
          userId: z.string(),
          token: z.string().uuid(),
        })
        .parse(event.data);
      return step.run("claim-" + lane, () => runDue(w.id, w.userId, w.token));
    },
  );
}
export const wakeDeadline = consumer("deadline");
export const wakeReceipt = consumer("receipt");
