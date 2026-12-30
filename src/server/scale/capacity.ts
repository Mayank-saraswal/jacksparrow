import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db";
import {
  retryAfterFromError,
  TemporaryReadFailure,
  isRateLimitError,
} from "@/server/rate-limit";
import { type Owner, draining } from "./intent";

type Provider = "gmail" | "github" | "model" | "jobs";
function category(error: unknown) {
  if (!error) return "ok";
  if (isRateLimitError(error)) return "quota";
  // Adapter-local backoffs have their own persisted deadline. Do not
  // turn an operation-specific throttle into a tenant-wide outage.
  if (error instanceof TemporaryReadFailure) return "temporary";
  if (
    error instanceof Error &&
    ["TimeoutError", "AbortError"].includes(error.name)
  )
    return "timeout";
  const status = Number((error as { status?: number }).status);
  if (status === 401 || status === 403) return "access";
  return status >= 500 && status < 600 ? "server" : "error";
}
function wait(error: unknown) {
  const requested =
    error instanceof TemporaryReadFailure
      ? error.retryAfterMs
      : (retryAfterFromError(error) ?? 0);
  return Math.min(
    86400000,
    Math.max(1000, requested) + Math.floor(Math.random() * 500),
  );
}
// No network call inside the lock. Limits are enforced across replicas.
export async function reserve(
  { userId, workspace }: Owner,
  provider: Provider,
  trace: string,
) {
  if (draining()) throw new TemporaryReadFailure(60000);
  const tenant = workspace ? "org:" + workspace : "user:" + userId;
  const id = randomUUID();
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${provider},515))`;
    if (workspace)
      await tx.membership.findFirstOrThrow({
        where: { orgId: workspace, userId },
      });
    const [limits] = await tx.$queryRaw<
      { total: number; shared: number; mine: number }[]
    >`
 SELECT count(*)::int total,count(*) filter(where tenant=${tenant})::int shared,count(*) filter(where owner_id=${userId})::int mine
 FROM assistant_slots WHERE provider=${provider} AND ended_at IS NULL AND deadline>now()`;
    if (limits!.total >= 12 || limits!.shared >= 4 || limits!.mine >= 2)
      throw new TemporaryReadFailure(2500);
    const [breaker] = await tx.$queryRaw<{ delay: number | null }[]>`
 INSERT INTO assistant_capacity(provider,tenant) VALUES(${provider},${tenant})
 ON CONFLICT(provider,tenant) DO UPDATE SET updated_at=clock_timestamp()
 RETURNING ceil(extract(epoch FROM ready_at-clock_timestamp())*1000)::int AS delay`;
    if (breaker!.delay && breaker!.delay > 0)
      throw new TemporaryReadFailure(breaker!.delay);
    if (breaker!.delay !== null) {
      // Only one half-open probe, including after a previous probe crashed.
      await tx.$executeRaw`UPDATE assistant_capacity SET ready_at=clock_timestamp()+interval '90 seconds' WHERE provider=${provider} AND tenant=${tenant}`;
    }
    await tx.$executeRaw`INSERT INTO assistant_slots(id,provider,tenant,owner_id,trace,deadline)
 VALUES(${id},${provider},${tenant},${userId},${trace},clock_timestamp()+interval '90 seconds')`;
  });
  return async (error?: unknown) => {
    const outcome = category(error),
      transient = ["quota", "server", "timeout"].includes(outcome);
    const delay = wait(error);
    // A slow pre-breaker success must never close another worker's circuit.
    await db.$executeRaw`WITH finished AS (
 UPDATE assistant_slots SET outcome=${outcome},ended_at=clock_timestamp()
 WHERE id=${id} AND ended_at IS NULL AND deadline>clock_timestamp() RETURNING started_at)
 UPDATE assistant_capacity SET failures=CASE WHEN ${transient} THEN failures+1 ELSE 0 END,
 ready_at=CASE WHEN ${outcome}='quota' OR (${transient} AND failures>=2)
 THEN clock_timestamp()+make_interval(secs=>greatest(${delay}::int,30000)/1000.0)
 ELSE NULL END, updated_at=clock_timestamp() FROM finished
 WHERE provider=${provider} AND tenant=${tenant} AND (updated_at<=finished.started_at OR ready_at IS NULL)`;
  };
}
export async function boundedRead<T>(
  owner: Owner,
  provider: Provider,
  trace: string,
  read: () => Promise<T>,
) {
  const finish = await reserve(owner, provider, trace);
  let error: unknown;
  try {
    return await read();
  } catch (e) {
    error = e;
    if (["quota", "server", "timeout"].includes(category(e)))
      throw new TemporaryReadFailure(wait(e));
    throw e;
  } finally {
    await finish(error);
  }
}
export async function trimSlots() {
  await db.$executeRaw`DELETE FROM assistant_slots WHERE id IN (SELECT id FROM assistant_slots WHERE deadline<now()-interval '7 days' LIMIT 500)`;
  await db.$executeRaw`DELETE FROM assistant_capacity WHERE (provider,tenant) IN (SELECT provider,tenant FROM assistant_capacity WHERE updated_at<now()-interval '7 days' LIMIT 200) AND updated_at<now()-interval '7 days'`;
}
