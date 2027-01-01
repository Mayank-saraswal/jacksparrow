import "server-only";
import { db } from "@/server/db";
import { inngest } from "@/inngest/client";
import { draining, hash } from "./intent";
import { retryAfterFromError } from "@/server/rate-limit";
type Revision = {
  id: string;
  accountId: string;
  version: string;
  updatedAt: Date;
  account: { tenantId: string | null; updatedAt: Date };
};
export const syncRevision = (row: Revision) =>
  hash(
    row.account.tenantId,
    row.accountId,
    row.account.updatedAt,
    row.id,
    row.version,
    row.updatedAt,
  );
const fields = {
  id: true,
  accountId: true,
  version: true,
  updatedAt: true,
  account: { select: { tenantId: true, updatedAt: true } },
} as const;

// Internal dispatch only. No public caller. Do not promote a legacy queue
// row or extend its deadline on retry. Never queue provider bodies.
export async function enqueueSync(
  tenant: string,
  plugin: string,
  ids: string[],
) {
  if (ids.length > 20 || !tenant || !plugin)
    throw Error("Invalid webhook batch");
  return db.$transaction(async (tx) => {
    const entities = await tx.corsairEntity.findMany({
      where: {
        id: { in: ids },
        account: { tenantId: tenant, integration: { name: plugin } },
      },
      select: fields,
    });
    const keys: string[] = [];
    for (const row of entities) {
      const revision = syncRevision(row),
        id = hash("sync", revision, plugin);
      await tx.$executeRaw`INSERT INTO assistant_sync_outbox(id,account_id,entity,revision,plugin,dispatch_until) VALUES(${id},${row.accountId},${row.id},${revision},${plugin},now()+interval '24 hours') ON CONFLICT (id) DO UPDATE SET state='queued',due_at=now(),dispatch_until=excluded.dispatch_until
       WHERE assistant_sync_outbox.state='cached'`;
      keys.push(id);
    }
    return keys;
  });
}

type Event = {
  name: "corsair/webhook.received";
  id: string;
  data: {
    tenantId: string;
    plugin: string;
    corsairEntityId: string;
    revision: string;
    action: null;
  };
};
type Row = {
  id: string;
  account_id: string;
  entity: string;
  revision: string;
  plugin: string;
  attempts: number;
};
export async function publishSync(
  id: string,
  send: (event: Event) => Promise<unknown> = (event) => inngest.send(event),
) {
  if (draining()) return "skipped";
  const [row] = await db.$queryRaw<
    Row[]
  >`UPDATE assistant_sync_outbox SET due_at=clock_timestamp()+interval '90 seconds',attempts=attempts+1
 WHERE id=${id} AND state='queued' AND dispatch_until>clock_timestamp() AND due_at<=clock_timestamp() AND attempts<6 RETURNING *`;
  if (!row) return "skipped";
  let state = "stale",
    delay = 0;
  const entity = await db.corsairEntity.findFirst({
    where: {
      id: row.entity,
      accountId: row.account_id,
      account: { integration: { name: row.plugin } },
    },
    select: fields,
  });
  if (entity?.account.tenantId && syncRevision(entity) === row.revision) {
    try {
      // A timed-out dispatch may have reached Inngest. Reuse the event ID.
      await Promise.race([
        send({
          id,
          name: "corsair/webhook.received",
          data: {
            tenantId: entity.account.tenantId,
            plugin: row.plugin,
            corsairEntityId: entity.id,
            revision: row.revision,
            action: null,
          },
        }),
        new Promise<never>((_, reject) => {
          setTimeout(() => reject(Error("Dispatch unconfirmed")), 3000).unref();
        }),
      ]);
      state = "delivered";
    } catch (e) {
      state = row.attempts >= 6 ? "dead" : "queued";
      delay = Math.min(
        86400000,
        Math.max(2 ** row.attempts * 1000, retryAfterFromError(e) ?? 0) +
          Math.floor(Math.random() * 1000),
      );
    }
  }
  const saved =
    await db.$executeRaw`UPDATE assistant_sync_outbox SET state=${state},due_at=clock_timestamp()+make_interval(secs=>${delay}::int/1000.0)
 WHERE id=${id} AND attempts=${row.attempts} AND state='queued' AND due_at>clock_timestamp()`;
  return saved ? state : "superseded";
}
export async function flushSync() {
  if (draining()) return 0;
  await repairProjections();
  await db.$executeRaw`UPDATE assistant_sync_outbox SET state='dead' WHERE id IN (SELECT id FROM assistant_sync_outbox WHERE state='queued' AND (attempts>=6 OR dispatch_until IS NULL OR dispatch_until<=now()) AND due_at<=now() LIMIT 100 FOR UPDATE SKIP LOCKED)`;
  await db.$executeRaw`DELETE FROM assistant_sync_outbox WHERE id IN (SELECT id FROM assistant_sync_outbox WHERE state IN ('delivered','stale','cached') AND (repair_at IS NULL OR applied_at IS NOT NULL) AND (calendar_until IS NULL OR calendar_until<now()) AND created_at<now()-interval '30 days' LIMIT 200)`;
  const rows = await db.$queryRaw<
    { id: string }[]
  >`SELECT id FROM assistant_sync_outbox WHERE state='queued' AND dispatch_until>now() AND due_at<=now() ORDER BY row_number() over(partition by account_id order by due_at,id),due_at,id LIMIT 20`;
  for (let i = 0; i < rows.length; i += 4)
    await Promise.all(rows.slice(i, i + 4).map((r) => publishSync(r.id)));
  return rows.length;
}

type Repair = Pick<
  Row,
  "id" | "entity" | "revision" | "account_id" | "plugin"
> & { repairs: number };
export async function repairProjections() {
  if (draining()) return 0;
  // If the sixth worker died, distinguish a lost lease from a successful ack.
  await db.$executeRaw`UPDATE assistant_sync_outbox SET repair_reason='review'
 WHERE id IN (SELECT id FROM assistant_sync_outbox WHERE applied_at IS NULL
 AND repairs>=6 AND repair_at<=now() AND repair_reason='checking' LIMIT 100 FOR UPDATE SKIP LOCKED)`;
  const rows = await db.$queryRaw<Repair[]>`WITH candidates AS (
 SELECT id,repair_at,row_number() OVER(PARTITION BY account_id ORDER BY repair_at,id) rank
 FROM assistant_sync_outbox WHERE applied_at IS NULL AND repairs<6 AND repair_at<=now()
 ), picked AS (
 SELECT o.id FROM assistant_sync_outbox o JOIN candidates c ON c.id=o.id
 WHERE o.applied_at IS NULL AND o.repairs<6 AND o.repair_at<=now()
 ORDER BY c.rank,c.repair_at,o.id LIMIT 24 FOR UPDATE OF o SKIP LOCKED)
 UPDATE assistant_sync_outbox o SET repairs=repairs+1,repair_at=clock_timestamp()+interval '90 seconds',repair_reason='checking'
 FROM picked WHERE o.id=picked.id RETURNING o.id,entity,revision,account_id,plugin,repairs`;
  if (!rows.length) return 0;
  const { repairFeed } = await import("@/inngest/jobs/sync");
  const apply = async (row: Repair) => {
    try {
      if (await repairFeed(row)) return;
      await db.$executeRaw`UPDATE assistant_sync_outbox SET repair_reason='stale',repair_at=NULL
 WHERE id=${row.id} AND repairs=${row.repairs} AND applied_at IS NULL AND repair_at>clock_timestamp()`;
    } catch {
      await db.$executeRaw`UPDATE assistant_sync_outbox SET repair_reason=CASE WHEN repairs>=6 THEN 'review' ELSE 'retry' END,
 repair_at=clock_timestamp()+make_interval(secs=>30*power(2,repairs)+random()*10)
 WHERE id=${row.id} AND repairs=${row.repairs} AND applied_at IS NULL AND repair_at>clock_timestamp()`;
    }
  };
  for (let i = 0; i < rows.length && !draining(); i += 4)
    await Promise.all(rows.slice(i, i + 4).map(apply));
  return rows.length;
}

// Operator-only recovery of an exhausted *projection*. Never reset transport,
// rebind the owner, follow a newer revision or replay provider operations.
export async function redriveProjection(
  owner: string,
  id: string,
  revision: string,
) {
  return (
    (await db.$executeRaw`UPDATE assistant_sync_outbox o SET repairs=0,repair_reason='retry',repair_at=now()
 FROM corsair_entities e JOIN corsair_accounts a ON e.account_id=a.id
 JOIN corsair_integrations i ON i.id=a.integration_id
 WHERE o.id=${id} AND o.revision=${revision} AND o.entity=e.id AND o.account_id=a.id AND o.plugin=i.name
 AND o.plugin IN ('gmail','googlecalendar') AND a.tenant_id=${owner} AND a.tenant_id NOT LIKE 'org:%'
 AND o.revision=feed_revision(e,a) AND privacy_open(a.tenant_id)
 AND o.applied_at IS NULL AND o.repairs>=6 AND o.repair_reason='review'`) === 1
  );
}
