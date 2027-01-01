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
  route: string;
  delivery: string;
  resource: string;
  version: bigint;
  kind: "new" | "edit" | "remove";
}>;

// Admission and both deduplication keys commit in one database call.
// A timeout is unknown. Never retry inside the handler. A provider retry
// uses the same delivery and semantic keys whether or not COMMIT won.
export async function acceptSignal(hint: Signal) {
  if (!signalsEnabled()) return "disabled";
  const [outcome] = await db.$queryRaw<
    { state: string }[]
  >`SELECT record_connector_signal(
   ${hint.route},${hint.delivery},${hint.resource},${hint.version},${hint.kind}) AS state`;
  return outcome?.state ?? "busy";
}

// Atomic claim + apply. All work is local SQL. On worker loss before commit
// the due rows survive, after commit applied_at is the receipt. No I/O,
// network lease, mutable credential or event payload crosses a step.
export async function sweepConnectorEvents() {
  if (!signalsEnabled() || process.env.HEDWIGS_DRAIN === "1") return 0;
  return db.$transaction(async (tx) => {
    const picks = await tx.$queryRaw<{ id: string }[]>`WITH due AS (
     SELECT o.id,s.served,o.due_at,
       o.change_kind='remove' OR o.due_at<now()-interval '5 minutes' AS urgent,
       row_number() OVER (PARTITION BY o.account_id,
          (o.change_kind='remove' OR o.due_at<now()-interval '5 minutes') ORDER BY o.due_at,o.id) AS turn
     FROM assistant_sync_outbox o JOIN connector_subscriptions s ON s.id=o.subscription_id
     WHERE o.state='signal' AND o.due_at<=now()
   ), lanes AS (
     SELECT *,row_number() OVER(PARTITION BY urgent ORDER BY turn,served NULLS FIRST,due_at,id) place FROM due
   )
   SELECT o.id FROM lanes l JOIN assistant_sync_outbox o ON o.id=l.id
   JOIN connector_subscriptions s ON s.id=o.subscription_id
   JOIN memberships m ON m.id=s.member_id JOIN users u ON u.id=s.owner_id
   JOIN corsair_accounts a ON a.id=o.account_id JOIN corsair_integrations i ON i.id=a.integration_id
   WHERE o.state='signal' AND o.due_at<=now()
   ORDER BY greatest(0,l.place-CASE WHEN l.urgent THEN 32 ELSE 0 END),l.urgent DESC,l.place
   LIMIT 128 FOR UPDATE OF o,s SKIP LOCKED FOR SHARE OF m,u,a,i SKIP LOCKED`;
    if (!picks.length) return 0;
    // A delete is terminal for one immutable Slack message timestamp. A
    // later-arriving edit cannot undo it, even with a newer delivery time.
    const rows = await tx.$queryRaw<
      { n: number }[]
    >`WITH decisions AS MATERIALIZED (
    SELECT o.id,CASE
      WHEN a.id IS NULL OR NOT EXISTS(SELECT FROM connector_deliveries d WHERE d.operation=o.id)
      THEN 'revoked'
      WHEN EXISTS(SELECT FROM assistant_sync_outbox newer
       WHERE newer.subscription_id=o.subscription_id AND newer.entity=o.entity AND
        ((newer.change_kind='remove' AND o.change_kind<>'remove') OR
         (newer.source_us>o.source_us AND (o.change_kind<>'remove' OR newer.change_kind='remove'))))
      THEN 'obsolete' ELSE 'applied' END AS result
    FROM assistant_sync_outbox o LEFT JOIN connector_authority a ON a.id=o.subscription_id
    WHERE o.id=ANY(${picks.map((x) => x.id)}::text[]) AND o.state='signal'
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
    if (n < 128) break;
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
  return db.$executeRaw`DELETE FROM connector_subscriptions WHERE id IN (
   SELECT id FROM connector_subscriptions WHERE expires<now()-interval '2 days'
   ORDER BY expires,id LIMIT 2 FOR UPDATE SKIP LOCKED)`;
}
