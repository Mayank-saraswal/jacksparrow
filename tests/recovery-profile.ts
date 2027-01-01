import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { db } from "@/server/db";
import { Prisma } from "../generated/prisma";
import { pageQuery, type Wake } from "@/server/scale/recovery";
import { recover } from "@/inngest/jobs/recovery";

export const stats = (input: number[]) => {
  const sorted = [...input].sort((x, y) => x - y);
  const at = (p: number) =>
    Number(sorted[Math.ceil((sorted.length * p) / 100) - 1]!.toFixed(2));
  return { n: sorted.length, p50: at(50), p95: at(95), p99: at(99) };
};

// The previous audit fixture has eight owners in an 80-turn workspace
// followed by independent personal owners. Here every queue row is real.
// Only completion beyond the dispatch boundary is a synthetic batch CAS.
export async function profileRecovery(post: (id: string) => Promise<Response>) {
  if (
    !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w+$/.test(
      process.env.TEST_DATABASE_URL ?? "",
    )
  )
    throw Error("Loopback only");
  const firstId = randomUUID();
  expect((await post(firstId)).status).toBe(200);
  for (const n of [100, 1000, 10000]) {
    const p = randomUUID() + "-";
    const tenant = p + "scope";
    const members = Array.from({ length: 8 }, (_, i) => ({ userId: p + i }));
    await db.$executeRaw`INSERT INTO users(id,updated_at) SELECT ${p}||i,now() FROM generate_series(0,${n}::int) i`;
    await db.organization.create({
      data: { id: tenant, name: "Fiction", memberships: { create: members } },
    });
    const start = new Date(Date.now() + 5000);
    const seed = async (from: number, to: number, at: Date) => {
      await db.$executeRaw`WITH rooms AS (
     INSERT INTO chat_conversations(id,user_id,workspace,updated_at)
     SELECT ${p}||'c'||i,${p}||(CASE WHEN i<=80 THEN i%8 ELSE i END),CASE WHEN i<=80 THEN ${tenant}::text END,now()
     FROM generate_series(${from}::int,${to}::int)i RETURNING id,user_id,workspace)
     INSERT INTO assistant_intents(id,owner_id,workspace,conversation,channel,digest,grants,created_at,available_at,expires_at)
     SELECT id,user_id,workspace,id,'web','synthetic','',${at},${at},${at}::timestamptz+interval '15 minutes' FROM rooms`;
    };
    await seed(1, n, start);
    if (n === 10000) {
      await db.$executeRaw`UPDATE assistant_intents SET available_at=now()-interval '5 minutes' WHERE id LIKE ${p + "c%"}`;
      const denied = await post(randomUUID());
      expect(denied.status).toBe(429);
      expect(denied.headers.get("retry-after")).toBe("10");
      expect((await post(firstId)).status).toBe(200);
      await db.$executeRaw`UPDATE assistant_intents SET available_at=${start} WHERE id LIKE ${p + "c%"}`;
    }
    await db.$executeRaw`ANALYZE assistant_intents`;
    const sqlMs: number[] = [];
    let buffers = 0,
      writes = 0,
      spill = 0;
    await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SAVEPOINT analysis`;
        for (let i = 0; i < 20; i++) {
          const [explain] = await tx.$queryRaw<
            {
              "QUERY PLAN": [
                { "Execution Time": number; Plan: Record<string, number> },
              ];
            }[]
          >`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ${pageQuery("turn", start)}`;
          const q = explain!["QUERY PLAN"][0];
          sqlMs.push(q["Execution Time"]);
          buffers = q.Plan["Shared Hit Blocks"]!;
          writes = q.Plan["Shared Dirtied Blocks"]!;
          spill = q.Plan["Temp Written Blocks"]!;
          await tx.$executeRaw`ROLLBACK TO SAVEPOINT analysis`;
        }
      },
      { timeout: 60000 },
    );
    const done = new Set<string>(),
      owners = new Set<string>(),
      wait: number[] = [],
      elapsed: number[] = [],
      ticks: number[] = [];
    let cpuMs = 0,
      attempts = 0,
      offers = 0,
      tenantFirst = Infinity,
      sqlCalls = 0,
      delivered = 0;
    let pending: Wake[] = [];
    const complete = async () => {
      if (!pending.length) return;
      sqlCalls++;
      const changed =
        await db.$executeRaw`UPDATE assistant_intents a SET state='completed',version=version+1,ended_at=clock_timestamp()
      FROM jsonb_to_recordset(${JSON.stringify(pending)}::jsonb) AS p(id text,"userId" text,token uuid)
      WHERE a.id=p.id AND a.owner_id=p."userId" AND a.wake_token=p.token AND a.wake_version=a.version AND a.state='queued'`;
      expect(changed).toBe(pending.length);
      delivered += changed;
      pending = [];
    };
    for (let tick = 0; tick < 5 && done.size < n; tick++) {
      const at = new Date(+start + tick * 60000);
      const cpu = process.cpuUsage(),
        t = performance.now();
      const result = await recover(
        "turn",
        async (key, run) => {
          if (key.endsWith("reserve")) {
            await complete();
            sqlCalls++;
          }
          return run();
        },
        async () => {
          attempts++;
          throw Error("All event dispatch unavailable");
        },
        async (_, w) => {
          const i = Number(w.id.slice(p.length + 1));
          if (
            !w.id.startsWith(p + "c") ||
            w.userId !== p + (i <= 80 ? i % 8 : i) ||
            done.has(w.id)
          )
            throw Error("Duplicate or foreign");
          if (i <= 80) tenantFirst = Math.min(tenantFirst, done.size);
          owners.add(w.userId);
          done.add(w.id);
          pending.push(w);
          wait.push(tick * 60000 + performance.now() - t);
        },
        () => at,
      );
      await complete();
      const cost = process.cpuUsage(cpu);
      cpuMs += (cost.user + cost.system) / 1000;
      elapsed.push(performance.now() - t);
      expect(result.failed).toBe(0);
      ticks.push(result.offered);
      offers += result.offered;
    }
    expect(done.size).toBe(n);
    expect(delivered).toBe(n);
    expect(offers).toBe(n);
    expect(owners.size).toBe(n - 80 + 8);
    expect(tenantFirst).toBeLessThan(100);
    expect(Math.max(...wait)).toBeLessThan(300000);
    console.log(
      "RECOVERY_LOAD",
      JSON.stringify({
        n,
        owners: owners.size,
        tenants: n - 79,
        offers,
        delivered,
        attempts,
        ticks,
        firstWakeMs: stats(wait),
        sqlMs: stats(sqlMs),
        buffers,
        writes,
        spill,
        sqlCalls,
        cpuMs,
        tickWallMs: elapsed,
        execution: "immediate synthetic batch CAS",
        duplicate: 0,
        foreign: 0,
      }),
    );
  }
}
