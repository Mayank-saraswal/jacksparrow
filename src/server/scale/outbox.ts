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

// The SDK persists an entity in its own transaction. Record immutable
// references before acknowledging the webhook. Never queue provider bodies.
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
      await tx.$executeRaw`INSERT INTO assistant_sync_outbox(id,account_id,entity,revision,plugin) VALUES(${id},${row.accountId},${row.id},${revision},${plugin}) ON CONFLICT DO NOTHING`;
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
 WHERE id=${id} AND state='queued' AND due_at<=clock_timestamp() AND attempts<6 RETURNING *`;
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
  await db.$executeRaw`UPDATE assistant_sync_outbox SET state='dead' WHERE id IN (SELECT id FROM assistant_sync_outbox WHERE state='queued' AND attempts>=6 AND due_at<=now() LIMIT 100 FOR UPDATE SKIP LOCKED)`;
  await db.$executeRaw`DELETE FROM assistant_sync_outbox WHERE id IN (SELECT id FROM assistant_sync_outbox WHERE state IN ('delivered','stale') AND created_at<now()-interval '30 days' LIMIT 200)`;
  const rows = await db.$queryRaw<
    { id: string }[]
  >`SELECT id FROM assistant_sync_outbox WHERE state='queued' AND due_at<=now() ORDER BY row_number() over(partition by account_id order by due_at,id),due_at,id LIMIT 20`;
  for (let i = 0; i < rows.length; i += 4)
    await Promise.all(rows.slice(i, i + 4).map((r) => publishSync(r.id)));
  return rows.length;
}
