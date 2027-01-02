import "server-only";
import { Prisma } from "../../../generated/prisma";
import { db } from "@/server/db";

export type Lane = "turn" | "deadline" | "receipt" | "background";
export type Wake = { id: string; userId: string; token: string; round: number };
export const pageSize = 100;
export const maxRounds = 4;

// One due predicate for the queue inspector and the dispatch clock. The real
// claim rechecks the current state, exact revision and authority separately.
function tasks(lane: Exclude<Lane, "turn"> | "all", at: Date) {
  const kind =
    lane === "deadline"
      ? Prisma.sql`kind='reminder'`
      : lane === "receipt"
        ? Prisma.sql`kind='approval'`
        : lane === "background"
          ? Prisma.sql`kind NOT IN ('reminder','approval')`
          : Prisma.sql`true`;
  return Prisma.sql`SELECT id,user_id AS actor, workspace,version,wake_version,wake_until,wake_count,
    (CASE WHEN state IN ('queued','waiting_for_event') THEN "wakeAt" ELSE "leaseUntil" END)
    - CASE WHEN kind='approval' THEN interval '90 seconds' WHEN kind='reminder' THEN interval '30 seconds' ELSE interval '0' END AS priority,
    "expiresAt" AS deadline FROM assistant_tasks WHERE ${kind} AND NOT paused AND "expiresAt">${at} AND (
    (state IN ('queued','waiting_for_event') AND "wakeAt"<=${at}) OR
    (state IN ('running','verifying') AND "leaseUntil"<=${at} AND
    (kind!='approval' OR (state='verifying' AND
    ((attempts=1 AND budget>=2) OR (attempts=2 AND budget>=3 AND scope#>'{receipt,requested}'='true'::jsonb)))))
    )`;
}

const turns = (at: Date) => Prisma.sql`
 SELECT id,owner_id AS actor,workspace,version,wake_version,wake_until,wake_count,
 CASE WHEN state='running' THEN lease_until ELSE available_at END AS priority,expires_at AS deadline
 FROM assistant_intents a WHERE a.channel='web' AND a.link_id IS NULL AND state IN ('queued','running') AND (state='queued' OR lease_until<=${at})
 AND conversation IS NOT NULL AND available_at<=${at} AND expires_at>${at} AND NOT EXISTS(
 SELECT 1 FROM assistant_intents b WHERE b.conversation=a.conversation AND b.seq<a.seq AND b.state IN ('queued','running'))`;

// A previously offered head moves behind older unserved work on the next
// rotation. Earliest expiry can advance a head by at most one clock interval.
// Two-minute age bands keep a stream of fresh peers from starving old work.
// The ordering includes the tenant type to avoid org/user key collisions.
function fair(source: Prisma.Sql, at: Date, inspect = false) {
  return Prisma.sql`WITH candidates AS (${source}), eligible AS (
 SELECT *,greatest(least(priority,deadline-interval '60 seconds'),
    CASE WHEN wake_version=version THEN wake_until END) AS ready
 FROM candidates WHERE ${inspect} OR wake_version IS DISTINCT FROM version OR (wake_until<=${at} AND wake_count<${maxRounds})),
 ranked AS (SELECT *, row_number() OVER(PARTITION BY workspace,actor ORDER BY ready,deadline,id) u FROM eligible),
 fair AS (SELECT *,row_number() OVER(PARTITION BY workspace,coalesce(workspace,actor) ORDER BY u,ready,deadline,id) t FROM ranked)`;
}

export async function inspectTasks(at: Date) {
  return db.$queryRaw<
    { id: string; userId: string }[]
  >`${fair(tasks("all", at), at, true)}
 SELECT id,actor AS "userId" FROM fair ORDER BY t,ready,deadline,id LIMIT 200`;
}

// The lease itself is the durable cursor. No OFFSET through a moving queue,
// no skip of an earlier active turn when its row is busy. Only outbox rows
// are locked. Recheck the version/lease under the lock after a competing page.
export function pageQuery(lane: Lane, at: Date) {
  const table =
    lane === "turn"
      ? Prisma.sql`assistant_intents`
      : Prisma.sql`assistant_tasks`;
  const source = lane === "turn" ? turns(at) : tasks(lane, at);
  return Prisma.sql`${fair(source, at)}, picked AS MATERIALIZED (
 SELECT q.id,f.actor,f.t,f.ready,f.deadline,
    CASE WHEN q.wake_version=q.version THEN q.wake_count+1 ELSE 1 END AS round
 FROM fair f JOIN ${table} q ON q.id=f.id AND q.version=f.version
 WHERE q.wake_version IS DISTINCT FROM q.version OR (q.wake_until<=${at} AND q.wake_count<${maxRounds})
 ORDER BY floor(extract(epoch FROM (f.ready-${at}::timestamptz))/120),
    f.t,f.ready,f.deadline,f.id LIMIT ${pageSize} FOR UPDATE OF q SKIP LOCKED
 ), reserved AS (
 UPDATE ${table} q SET wake_token=gen_random_uuid(),wake_version=q.version,wake_count=p.round,
    wake_until=${at}::timestamptz + interval '1 second'*(CASE p.round WHEN 1 THEN 45 WHEN 2 THEN 90 ELSE 180 END)
 FROM picked p WHERE q.id=p.id RETURNING q.id,p.actor AS "userId",q.wake_token::text AS token,p.round,p.t,p.ready,p.deadline)
 SELECT id,"userId",token,round FROM reserved ORDER BY t,ready,deadline,id`;
}
export function reservePage(lane: Lane, at = new Date()) {
  return db.$queryRaw<Wake[]>(pageQuery(lane, at));
}

// Exhausted dispatch is distinct from exhausted execution or an uncertain
// external effect. Keep potential writes and receipt evidence for review.
export async function expireWakes(at = new Date()) {
  const turns = await db.$executeRaw`WITH exhausted AS MATERIALIZED (
 SELECT id FROM assistant_intents WHERE state IN ('queued','running') AND wake_version=version
   AND wake_count>=${maxRounds} AND wake_until<=${at} AND (state='queued' OR lease_until<=${at})
   ORDER BY wake_until LIMIT 200 FOR UPDATE SKIP LOCKED)
 UPDATE assistant_intents a SET
 state=CASE WHEN phase IN ('accepted','generation') THEN 'failed' ELSE 'review' END,
 reason='dispatch_limit',input=NULL,version=version+1,ended_at=clock_timestamp()
 WHERE a.id IN (SELECT id FROM exhausted)`;
  // Routine publication is entirely transactional and in-app. A lost
  // dispatch has no unknown external effect. Close it without a nudge
  // instead of exposing a paused "running" lease that cannot be resumed.
  const tasks = await db.$executeRaw`WITH exhausted AS MATERIALIZED (
 SELECT id FROM assistant_tasks WHERE NOT paused AND wake_version=version
    AND wake_count>=${maxRounds} AND wake_until<=${at} AND
    (state IN ('queued','waiting_for_event') OR (state IN ('running','verifying') AND "leaseUntil"<=${at}))
    ORDER BY wake_until LIMIT 200 FOR UPDATE SKIP LOCKED), missed AS (
 UPDATE assistant_tasks SET paused=(kind<>'routine'),version=version+1,
 state=CASE WHEN kind='routine' THEN 'failed' ELSE state END,
 "leaseUntil"=CASE WHEN kind='routine' THEN NULL ELSE "leaseUntil" END,
 "wakeAt"=CASE WHEN kind='routine' THEN NULL ELSE "wakeAt" END,
 scope=CASE WHEN kind='routine' THEN jsonb_set(scope,'{status}','"Recovery limit reached. Test a new routine."') ELSE scope END,
 result=CASE WHEN kind='routine' THEN NULL ELSE 'Recovery paused. Check Activity and verify the outcome before retrying.' END
 WHERE id IN (SELECT id FROM exhausted)
 RETURNING id,kind,version,result,scope), closed AS (
 UPDATE assistant_runs a SET state='failed',"endedAt"=${at},session=jsonb_build_object(
   'reason','dispatch_limit','revision',m.scope#>'{test,revision}','scheduledMs',m.scope->'slot')
 FROM missed m WHERE m.kind='routine' AND a."taskId"=m.id AND a."endedAt" IS NULL)
 INSERT INTO assistant_events(id,"taskId",key,message)
 SELECT gen_random_uuid()::text,id,'recovery:'||version,result FROM missed WHERE kind<>'routine' ON CONFLICT DO NOTHING`;
  return { turns, tasks };
}

export async function lockWake(
  tx: Prisma.TransactionClient,
  id: string,
  user: string,
  token: string,
) {
  const [row] = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM assistant_tasks WHERE id=${id} AND user_id=${user}
  AND wake_token=${token}::uuid AND wake_version=version AND wake_until>clock_timestamp()
  AND NOT paused FOR UPDATE SKIP LOCKED`;
  return row !== undefined;
}
