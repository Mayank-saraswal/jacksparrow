import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/server/db";

// A hint can advance a private activity watermark only. No provider data,
// tool instruction, credential or participant supplied by the sender is
// projected. The subscription is provisioned out of band, never by a hint.
export const signalsEnabled = () =>
  process.env.HEDWIGS_SIGNED_EVENTS === "1" &&
  process.env.NODE_ENV === "test" &&
  !process.env.VERCEL &&
  !process.env.RAILWAY_ENVIRONMENT;
export const signalHash = (...fields: string[]) =>
  createHash("sha256").update(JSON.stringify(fields)).digest("hex");

export type Signal = Readonly<{
  tenant: string;
  route: string;
  delivery: string;
  resource: string;
  version: bigint;
  kind: "new" | "edit" | "remove";
}>;

// Process-local totals only. Never label by request, provider identifiers,
// account, payload or exception text. These are not proof of acceptance.
const pressure = {
  processLimit: 0,
  tenantLimit: 0,
  routeLimit: 0,
  grantLimit: 0,
  invalidated: 0,
  eventLoop: 0,
  waitingForLane: 0,
  lockTimeout: 0,
  unknownCommit: 0,
};
export function signalPressure() {
  return { ...pressure };
}
function decline(reason: keyof typeof pressure) {
  pressure[reason]++;
  return "busy";
}

// One short transaction for a few already-verified requests on the same
// route. The database locks and rechecks that grant, validates each item
// independently, then returns per-transport results in input order. A
// failed statement is unknown. Never retry or acknowledge from memory.
type Ticket = {
  hint: Signal;
  until: number;
  queued: boolean;
  ready: (state: string) => void;
  valid: () => boolean;
};
type Lane = { pending: Ticket[]; active: number; inFlight: number };
// Backpressure is scoped to a signed Slack installation, independent of
// how many channels it addresses. It cannot grant access or acknowledge.
const byTeam = new Map<string, number>();
const timing = () => ({ n: 0, totalMs: 0, maxMs: 0, over25: 0, over150: 0 });
const submitted = {
  ordinary: timing(),
  removal: timing(),
  sqlRoundTrip: timing(),
};
export function signalTiming() {
  return {
    ordinary: { ...submitted.ordinary },
    removal: { ...submitted.removal },
    sqlRoundTrip: { ...submitted.sqlRoundTrip },
  };
}
function sample(bucket: ReturnType<typeof timing>, ms: number) {
  bucket.n++;
  bucket.totalMs += ms;
  bucket.maxMs = Math.max(bucket.maxMs, ms);
  if (ms >= 25) bucket.over25++;
  if (ms >= 150) bucket.over150++;
}
const admissionMs = 300;
const outcomes = new Set([
  "accepted",
  "duplicate",
  "busy",
  "full",
  "conflict",
  "invalid",
  "unbound",
]);
function validTicket(t: Ticket) {
  try {
    return signalsEnabled() && t.valid();
  } catch {
    return false;
  }
}
const waiting = new Map<string, Lane>();
let admitted = 0;
async function submit(batch: Ticket[]) {
  return db.$queryRaw<
    { state: string }[]
  >`SELECT state FROM unnest(record_slack_batch(
    ${batch[0]!.hint.route},${batch.map((t) => t.hint.delivery)}::text[],
    ${batch.map((t) => t.hint.resource)}::text[], ${batch.map((t) => t.hint.version)}::bigint[],
    ${batch.map((t) => t.hint.kind)}::text[])) WITH ORDINALITY AS results(state,ord) ORDER BY ord`;
}
async function pump(route: string, lane: Lane) {
  lane.active++;
  // Coalesce same-turn admissions without parking an idle route behind
  // an entire poll phase. Keep the deadline check even on this first pass.
  await Promise.resolve();
  while (lane.pending.length) {
    const next = lane.pending.splice(0, 6);
    const batch: Ticket[] = [];
    for (const t of next) {
      if (!validTicket(t)) {
        t.ready(decline("invalidated"));
        continue;
      }
      const left = t.until - performance.now();
      if (left <= 0) {
        t.ready(decline(t.queued ? "waitingForLane" : "eventLoop"));
        continue;
      }
      sample(
        t.hint.kind === "remove" ? submitted.removal : submitted.ordinary,
        admissionMs - left,
      );
      batch.push(t);
    }
    if (!batch.length) continue;
    lane.inFlight++;
    const start = performance.now();
    try {
      const results = await submit(batch);
      // Never partially acknowledge a malformed driver response.
      if (
        results.length !== batch.length ||
        batch.some((_, i) => !outcomes.has(results[i]?.state ?? ""))
      )
        throw Error("Incomplete admission");
      batch.forEach((t, i) => {
        const state = results[i]!.state;
        if (state === "full") pressure.grantLimit++;
        t.ready(state === "busy" ? decline("lockTimeout") : state);
      });
    } catch {
      for (const t of batch) t.ready(decline("unknownCommit"));
    } finally {
      sample(submitted.sqlRoundTrip, performance.now() - start);
      lane.inFlight--;
    }
  }
  if (--lane.active === 0) waiting.delete(route);
}
export async function acceptSignal(
  hint: Signal,
  valid: () => boolean = () => true,
) {
  if (!signalsEnabled()) return "disabled";
  const lane = waiting.get(hint.route);
  const urgent = hint.kind === "remove";
  const occupied = byTeam.get(hint.tenant) ?? 0;
  // Reserve room at each boundary for authenticated removals. FIFO
  // within the route preserves progress for already admitted edits.
  if (admitted >= (urgent ? 128 : 112)) return decline("processLimit");
  if (occupied >= (urgent ? 24 : 20)) return decline("tenantLimit");
  if (lane && lane.pending.length >= (urgent ? 12 : 10))
    return decline("routeLimit");
  admitted++;
  byTeam.set(hint.tenant, occupied + 1);
  return new Promise<string>((resolve) => {
    const current = lane ?? { pending: [], active: 0, inFlight: 0 };
    const queue = current.pending;
    let backup: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    const ticket: Ticket = {
      hint,
      valid,
      queued: current.active > 0,
      until: performance.now() + admissionMs,
      ready(state) {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (backup) clearTimeout(backup);
        admitted--;
        const count = byTeam.get(hint.tenant)! - 1;
        if (count) byTeam.set(hint.tenant, count);
        else byTeam.delete(hint.tenant);
        resolve(state);
      },
    };
    queue.push(ticket);
    if (!lane) waiting.set(hint.route, current);
    const timer = current.active
      ? setTimeout(() => {
          const i = queue.indexOf(ticket);
          if (i !== -1) {
            queue.splice(i, 1);
            ticket.ready(decline("waitingForLane"));
          }
        }, admissionMs)
      : undefined;
    if (!current.active) {
      void pump(hint.route, current);
      return;
    }
    if (current.active === 1) {
      // A second group takes only distinct, still queued tickets. Do
      // not depend on a late timer for a burst behind an in-flight SQL
      // request. Keep microtask coalescing and the two-group ceiling.
      if (current.inFlight && (urgent || queue.length >= 4)) {
        void pump(hint.route, current);
      } else {
        backup = setTimeout(() => {
          if (current.active === 1 && queue[0] === ticket)
            void pump(hint.route, current);
        }, 25);
      }
    }
  });
}

// Atomic claim + apply. All work is local SQL. On worker loss before commit
// the due rows survive, after commit applied_at is the receipt. No I/O,
// network lease, mutable credential or event payload crosses a step.
export async function sweepConnectorEvents() {
  if (!signalsEnabled() || process.env.HEDWIGS_DRAIN === "1") return 0;
  return db.$transaction(async (tx) => {
    // Rank eligible subscriptions before expanding work. Skip a locked
    // owner before touching its outbox. Only one subscription per account
    // competes in a batch, rotating by served time. Both lanes fit 128
    // candidates per owner. The inner limit cannot drop a winning revision.
    // Avoid a cold-statistics self-join of the two full pending sets.
    const picks = await tx.$queryRaw<
      { id: string }[]
    >`WITH eligible AS MATERIALIZED (
     SELECT s.id,s.served,s.account_id,EXISTS (
       SELECT FROM assistant_sync_outbox o WHERE o.subscription_id=s.id AND o.state='signal'
       AND o.due_at<=now() AND (o.change_kind='remove' OR o.due_at<now()-interval '5 minutes')
     ) AS urgent
     FROM connector_subscriptions s
     WHERE EXISTS (SELECT FROM assistant_sync_outbox o WHERE o.subscription_id=s.id
       AND o.state='signal' AND o.due_at<=now())
   ), owners AS (
     SELECT DISTINCT ON(account_id) * FROM eligible
     ORDER BY account_id,served NULLS FIRST,urgent DESC,id
   ), priority AS (
     SELECT *,row_number() OVER(PARTITION BY urgent ORDER BY served NULLS FIRST,id) place FROM owners
   ), active AS MATERIALIZED (
     SELECT locked.* FROM (
       SELECT account_id FROM priority
       ORDER BY greatest(0,place-CASE WHEN urgent THEN 32 ELSE 0 END),urgent DESC,place OFFSET 0
     ) b CROSS JOIN LATERAL (
       SELECT s.id,s.served FROM eligible e JOIN connector_subscriptions s ON s.id=e.id
       JOIN memberships m ON m.id=s.member_id JOIN users u ON u.id=s.owner_id
       JOIN corsair_accounts a ON a.id=s.account_id JOIN corsair_integrations i ON i.id=a.integration_id
       WHERE e.account_id=b.account_id
       ORDER BY e.served NULLS FIRST,e.urgent DESC,e.id
       LIMIT 1 FOR NO KEY UPDATE OF s SKIP LOCKED FOR SHARE OF m,u,a,i SKIP LOCKED
     ) locked LIMIT 128
   ), due AS (
     SELECT o.id,o.due_at,o.urgent,s.served,
       row_number() OVER (PARTITION BY s.id,o.urgent ORDER BY o.due_at,o.id) AS turn
     FROM active s CROSS JOIN LATERAL (
       (SELECT id,due_at,true AS urgent FROM assistant_sync_outbox
         WHERE subscription_id=s.id AND state='signal' AND due_at<=now()
         AND (change_kind='remove' OR due_at<now()-interval '5 minutes')
         ORDER BY due_at,id LIMIT 128)
       UNION ALL
       (SELECT id,due_at,false FROM assistant_sync_outbox
         WHERE subscription_id=s.id AND state='signal' AND due_at<=now()
         AND change_kind<>'remove' AND due_at>=now()-interval '5 minutes'
         ORDER BY due_at,id LIMIT 128)
     ) o
   ), lanes AS (
     SELECT *,row_number() OVER(PARTITION BY urgent ORDER BY turn,served NULLS FIRST,due_at,id) place FROM due
   )
   SELECT hit.id FROM (
     SELECT id FROM lanes l
     ORDER BY greatest(0,l.place-CASE WHEN l.urgent THEN 32 ELSE 0 END),l.urgent DESC,l.place
     OFFSET 0
   ) pick CROSS JOIN LATERAL (
     SELECT o.id FROM assistant_sync_outbox o WHERE o.id=pick.id
       AND o.state='signal' AND o.due_at<=now() FOR NO KEY UPDATE SKIP LOCKED
   ) hit LIMIT 128`;
    if (!picks.length) return 0;
    // A delete is terminal for one immutable Slack message timestamp. A
    // later-arriving edit cannot undo it, even with a newer delivery time.
    // Check only the distinct claimed subscriptions. OFFSET 0 keeps
    // the authority lookup correlated on its primary key even when the
    // planner underestimates how many other grants exist.
    const rows = await tx.$queryRaw<
      { n: number }[]
    >`WITH batch AS MATERIALIZED (
    SELECT id,subscription_id,entity,source_us,change_kind FROM assistant_sync_outbox
    WHERE id=ANY(${picks.map((x) => x.id)}::text[]) AND state='signal'
   ), grants AS MATERIALIZED (
    SELECT x.subscription_id,live.id FROM (SELECT DISTINCT subscription_id FROM batch) x
    LEFT JOIN LATERAL (
      SELECT id FROM connector_authority a WHERE a.id=x.subscription_id OFFSET 0
    ) live ON TRUE
   ), decisions AS MATERIALIZED (
    SELECT o.id,CASE
      WHEN a.id IS NULL OR NOT EXISTS(SELECT FROM connector_deliveries d WHERE d.operation=o.id)
      THEN 'revoked'
      WHEN EXISTS(SELECT FROM assistant_sync_outbox newer
       WHERE newer.subscription_id=o.subscription_id AND newer.entity=o.entity AND
        ((newer.change_kind='remove' AND o.change_kind<>'remove') OR
         (newer.source_us>o.source_us AND (o.change_kind<>'remove' OR newer.change_kind='remove'))))
      THEN 'obsolete' ELSE 'applied' END AS result
    FROM batch o LEFT JOIN grants a ON a.subscription_id=o.subscription_id
   ), done AS (
    UPDATE assistant_sync_outbox o SET state=d.result,
      applied_at=CASE WHEN d.result='applied' THEN clock_timestamp() END
      FROM decisions d WHERE o.id=d.id AND o.state='signal'
      RETURNING o.subscription_id,o.source_us,o.state
   ), advanced AS (
    UPDATE connector_subscriptions s SET served=clock_timestamp(),watermark=greatest(s.watermark,x.mark)
     FROM (SELECT subscription_id,max(source_us) FILTER (WHERE state='applied') mark FROM done GROUP BY subscription_id) x
     WHERE s.id=x.subscription_id RETURNING s.id
   ) SELECT count(*)::int n FROM done`;
    // A second account can appear without modifying the locked account.
    // Revalidate in a fresh statement after writing the watermark. On
    // mismatch roll back this batch. A later wave can mark it revoked.
    const stale = await tx.$queryRaw<unknown[]>`WITH applied AS MATERIALIZED (
       SELECT DISTINCT subscription_id FROM assistant_sync_outbox
       WHERE id=ANY(${picks.map((x) => x.id)}::text[]) AND state='applied'
     )
     SELECT 1 FROM applied x LEFT JOIN LATERAL (
       SELECT id FROM connector_authority a WHERE a.id=x.subscription_id OFFSET 0
     ) live ON TRUE WHERE live.id IS NULL LIMIT 1`;
    if (stale.length) throw Error("Connector authority changed");
    return rows[0]!.n;
  });
}

// One cron callback owns a bounded wave. Stop between transactions. A
// retried callback can only consume still-pending work. No in-memory
// continuation is needed when the worker dies or its time budget expires.
export async function drainConnectorWave() {
  const start = performance.now();
  let processed = 0;
  for (let batch = 0; batch < 8 && performance.now() - start < 2500; batch++) {
    const n = await sweepConnectorEvents();
    processed += n;
    if (!n) break;
  }
  return processed;
}

// A pull-only, coalesced activity projection, never a message summary or
// another user's channel contents. Re-check actual membership on every page.
export async function connectorActivity(
  owner: string,
  workspace: string,
  after = "",
) {
  if (!signalsEnabled()) return [];
  return db.$queryRaw<
    { id: string; expires: Date; changedAt: Date | null }[]
  >`SELECT id,expires,
   to_timestamp(watermark/1000000.0) AS "changedAt" FROM connector_authority
   WHERE org_id=${workspace} AND user_id=${owner} AND id>${after}
   ORDER BY id LIMIT 25`;
}
export async function forgetSignal(
  owner: string,
  workspace: string,
  id: string,
) {
  return await db.$executeRaw`DELETE FROM connector_subscriptions s USING memberships m
   WHERE s.id=${id} AND s.owner_id=${owner} AND m.id=s.member_id
   AND m.user_id=s.owner_id AND m.org_id=${workspace} AND privacy_open(s.owner_id)`;
}

export async function retireSignals() {
  if (process.env.HEDWIGS_DRAIN === "1") return 0;
  // Keep acknowledgements through expiry. Bounded cascade, no account or
  // original provider data can be removed by this maintenance operation.
  return db.$executeRaw`WITH retired AS MATERIALIZED (
   SELECT id FROM connector_subscriptions WHERE expires<now()-interval '2 days'
   ORDER BY expires,id LIMIT 2 FOR UPDATE SKIP LOCKED)
   DELETE FROM connector_subscriptions s USING retired WHERE s.id=retired.id`;
}
