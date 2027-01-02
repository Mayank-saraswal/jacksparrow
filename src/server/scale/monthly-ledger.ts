import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db";
import type { Contract, Quote, receipt } from "./monthly-policy";

// No clock or tenant partition supplied by the caller. Never hold a DB lock
// while calling a provider. A commit with a lost response is a durable hold.
export async function admit(p: Contract, q: Quote, spend: number) {
  const reset = new Date(p.reset),
    until = new Date(p.validUntil),
    id = randomUUID();
  const month = new Date(
    Date.UTC(reset.getUTCFullYear(), reset.getUTCMonth() - 1, 1),
  );
  await db.$transaction(async (tx) => {
    // A new calendar bucket requires verified zero opening spend. An unknown
    // older attempt, restore, missing ledger or changed key cannot reset usage.
    if (spend === 0)
      await tx.$executeRaw`INSERT INTO gateway_month(period,contract,ceiling)
      VALUES ((${month}::timestamptz AT TIME ZONE 'UTC')::date,${p.id},${p.limitNano})
      ON CONFLICT DO NOTHING`;
    const count = await tx.$executeRaw`WITH funded AS (
      UPDATE gateway_month m SET held=held+${q.reserve}
      WHERE period=(${month}::timestamptz AT TIME ZONE 'UTC')::date
      AND clock_timestamp()>=${month}::timestamptz+interval '2 minutes'
      AND clock_timestamp()+interval '2 minutes'<least(${reset}::timestamptz,${until}::timestamptz)
      AND NOT stopped AND inflight IS NULL AND contract=${p.id} AND ceiling=${p.limitNano}
      AND NOT EXISTS(SELECT FROM gateway_month prior WHERE prior.period<>m.period AND
        (prior.held<>0 OR prior.stopped OR prior.period>m.period))
      AND ${spend}<=committed+held
      AND greatest(committed,${spend})+held+${q.reserve}<=ceiling
      RETURNING period
    ) INSERT INTO gateway_attempt(id,period,kind,reserved)
      SELECT ${id}::uuid,period,${q.kind},${q.reserve} FROM funded`;
    if (count !== 1) throw Error("Unfunded");
  });
  return id;
}

// The original row, never caller-supplied amounts, controls the release.
// Replays cannot credit the balance twice. Unknown attempts are never swept.
export async function settle(id: string, r: ReturnType<typeof receipt>) {
  await db.$transaction(async (tx) => {
    const count = await tx.$executeRaw`WITH closed AS (
       UPDATE gateway_attempt SET settled=clock_timestamp(),charged=${r.charged},
         input_tokens=${r.input},output_tokens=${r.output}
       WHERE id=${id}::uuid AND settled IS NULL AND dispatched IS NOT NULL AND reserved>=${r.charged}
       RETURNING period,reserved,charged
    ) UPDATE gateway_month m SET inflight=null,held=held-c.reserved,committed=committed+c.charged
      FROM closed c WHERE m.period=c.period AND inflight=${id}::uuid`;
    if (count !== 1) throw Error("Unsettled");
  });
}
export async function suspend(p: Contract) {
  await db.$executeRaw`UPDATE gateway_month SET stopped=true WHERE contract=${p.id}`;
}

// One unresolved provider dispatch at a time for the first restricted key.
// No lock spans network IO. A crash leaves the slot occupied, even if a later
// attempt to record a policy breach cannot reach the database.
export async function claim(id: string, p: Contract) {
  await db.$transaction(async (tx) => {
    const n = await tx.$executeRaw`WITH ready AS (
      UPDATE gateway_attempt SET dispatched=clock_timestamp()
      WHERE id=${id}::uuid AND dispatched IS NULL AND settled IS NULL
      AND opened>clock_timestamp()-interval '15 seconds'
      RETURNING period
    ) UPDATE gateway_month m SET inflight=${id}::uuid FROM ready
    WHERE m.period=ready.period AND m.contract=${p.id} AND NOT m.stopped AND inflight IS NULL
      AND clock_timestamp()+interval '2 minutes'<least(${new Date(p.reset)}::timestamptz,${new Date(p.validUntil)}::timestamptz)`;
    if (n !== 1) throw Error("Dispatch unavailable");
  });
}
export async function decline(id: string) {
  await db.$executeRaw`WITH refused AS (
    UPDATE gateway_attempt SET settled=clock_timestamp(),charged=0,input_tokens=0,output_tokens=0
    WHERE id=${id}::uuid AND dispatched IS NULL AND settled IS NULL
    RETURNING period,reserved
  ) UPDATE gateway_month m SET held=held-refused.reserved FROM refused WHERE m.period=refused.period`;
}
