import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { POST } from "@/app/api/chat/route";
import { tomorrow } from "@/lib/goal";
import { db } from "@/server/db";
import { dueIntents } from "@/server/scale/intent";
import { runIntent } from "@/server/scale/worker";

import type { Counts } from "./reminder-sql";
type Mode = "replay" | "unique" | "unkeyed";

export async function profileReminders(
  userId: string,
  counts: Counts,
  calls: () => { dispatch: number; model: number; send: number },
) {
  const timeZone = "Asia/Kolkata";
  async function run(mode: Mode, round: number) {
    const keyed = mode !== "unkeyed";
    const unique = mode === "replay" ? 32 : 48;
    const ids = Array.from({ length: unique }, () => randomUUID());
    const tally = await db.assistantTask.count({ where: { userId } });
    const conversations = new Map<number, string>();
    const ack: number[] = [];
    const statuses: number[] = [];
    const before = calls();
    for (const key of Object.keys(counts)) delete counts[key];
    const cpu = process.cpuUsage();
    const expected = tomorrow(timeZone);
    const start = performance.now();
    for (let batch = 0; batch < 8; batch++) {
      await Promise.all(
        (mode === "replay" ? [0, 1, 2, 3, 0, 2] : [0, 1, 2, 3, 4, 5]).map(
          async (n) => {
            const index = (batch * unique) / 8 + n;
            const t = performance.now();
            const response = await POST(
              new Request("http://localhost/api/chat", {
                method: "POST",
                body: JSON.stringify({
                  requestId: keyed ? ids[index] : undefined,
                  timeZone,
                  messages: [
                    {
                      role: "user",
                      content:
                        "Remind me tomorrow morning to review item " + index,
                    },
                  ],
                }),
              }),
            );
            const body = await response.text();
            ack.push(performance.now() - t);
            statuses.push(response.status);
            const chat = response.headers.get("x-conversation-id");
            if (!keyed) {
              if (
                response.status !== 428 ||
                chat ||
                !body.includes("requestId")
              )
                throw Error("Legacy submission was not refused");
              return;
            }
            if (
              !chat ||
              (conversations.has(index) && conversations.get(index) !== chat) ||
              (response.status === 200
                ? !body.startsWith("Reminder set for ")
                : response.status !== 202)
            )
              throw Error("Unexpected reminder response " + response.status);
            conversations.set(index, chat);
          },
        ),
      );
    }
    const postMs = performance.now() - start;
    const pending = keyed ? await dueIntents() : [];
    for (const job of pending) await runIntent(job.id, job.userId);
    const drainedMs = performance.now() - start;
    const used = process.cpuUsage(cpu);
    const after = calls();
    const sql = structuredClone(counts);
    const chats = [...conversations.values()];
    if (!keyed) {
      expect(statuses).toHaveLength(48);
      expect(chats).toHaveLength(0);
      expect(await db.assistantTask.count({ where: { userId } })).toBe(tally);
      expect(after).toEqual(before);
      console.log("Unkeyed control refused", statuses.length);
      return;
    }
    expect(new Set(chats).size).toBe(unique);
    expect((await db.assistantTask.count({ where: { userId } })) - tally).toBe(
      unique,
    );
    const tasks = await db.assistantTask.findMany({
      where: { userId, conversationId: { in: chats } },
    });
    const answers = await db.chatMessage.findMany({
      where: { conversationId: { in: chats }, role: "assistant" },
    });
    expect(answers).toHaveLength(unique);
    for (const [index, chat] of conversations) {
      const task = tasks.find((row) => row.conversationId === chat);
      expect(task).toMatchObject({
        goal: "review item " + index,
        timeZone,
        wakeAt: expected,
        state: "waiting_for_event",
      });
      const answer = answers.find((row) => row.conversationId === chat);
      expect(answer?.content).toContain("9:00 AM (Asia/Kolkata)");
      expect(answer?.summaryAfterId).toContain(task!.id);
      if (keyed) expect(answer?.id).toBe("out-" + ids[index]!);
    }
    const rows = keyed
      ? await db.$queryRaw<{ queue: number; complete: number }[]>`
      SELECT (1000*extract(epoch FROM started_at-created_at))::float8 AS queue,
             (1000*extract(epoch FROM ended_at-created_at))::float8 AS complete
      FROM assistant_intents WHERE owner_id=${userId} AND conversation=ANY(${chats})
        AND state='completed' AND input IS NULL AND attempts=1 AND ended_at>=started_at AND started_at>=created_at`
      : [];
    if (keyed) expect(rows).toHaveLength(unique);
    expect(after.model - before.model + after.send - before.send).toBe(0);
    console.log(
      "REMINDER",
      JSON.stringify({
        mode,
        round,
        unique,
        completed: answers.length,
        ack,
        postMs,
        drainedMs,
        queue: rows.map((x) => x.queue),
        complete: rows.map((x) => x.complete),
        accepted: statuses.filter((s) => s === 202).length,
        drained: pending.length,
        cpuMs: (used.system + used.user) / 1000,
        rssMiB: Math.round(process.memoryUsage().rss / 1048576),
        dispatch: after.dispatch - before.dispatch,
        model: after.model - before.model,
        send: after.send - before.send,
        sql,
      }),
    );
  }
  await run("replay", 0);
  const order: Mode[] = ["unique", "unkeyed", "replay"];
  for (
    let round = 1;
    round <= (process.env.HEDWIGS_SQL_PROFILE === "1" ? 1 : 3);
    round++
  ) {
    for (const mode of order) await run(mode, round);
    order.push(order.shift()!);
  }
}
