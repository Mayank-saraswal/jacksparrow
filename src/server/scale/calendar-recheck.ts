import "server-only";
import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import { Prisma } from "../../../generated/prisma";
import { db } from "@/server/db";
import { accountKey } from "@/server/agent/binding";
import { connectionGrant } from "@/server/privacy/connection";
import { TemporaryReadFailure } from "@/server/rate-limit";
import { draining } from "./intent";
import { getTenant } from "./tenant";
import { boundedRead } from "./capacity";
import { readJson } from "./mail-reader";

const plugin = "googlecalendar";
const sources = Prisma.sql`assistant_sync_outbox o JOIN corsair_accounts a ON a.id=o.account_id
 JOIN users u ON u.id=a.tenant_id AND u.deletion_scheduled_at IS NULL
 JOIN corsair_integrations i ON i.id=a.integration_id AND i.name='googlecalendar'
 JOIN corsair_entities e ON e.id=o.entity AND e.account_id=a.id
 JOIN sync_items s ON s.corsair_entity_id=e.id AND s.user_id=a.tenant_id`;
const eligible = Prisma.sql`o.plugin='googlecalendar' AND a.tenant_id NOT LIKE 'org:%'
 AND o.applied_at IS NOT NULL AND o.revision=feed_revision(e,a)
 AND s.org_id IS NULL AND s.shared_inbox_id IS NULL AND s.type='event'
 AND e.entity_type='events' AND e.updated_at>=a.updated_at AND length(e.entity_id) BETWEEN 5 AND 256 AND e.entity_id ~ '^[a-zA-Z0-9_-]+$'
 AND e.data->>'calendarId'='primary' AND e.entity_id=e.data->>'id'
 AND e.data->>'status' IN ('confirmed','tentative') AND NOT (e.data ? 'recurrence')
 AND privacy_valid(a.tenant_id,NULL,o.created_at)`;

// Explicit personal Resync only. Recheck a bounded subset of previously
// projected primary events in the existing backfill window. Give the normal
// SDK refresh a head start: any revision it replaces becomes ineligible.
export async function queueCalendarChecks(
  owner: string,
  proof: string,
  requested: Date,
) {
  if (draining() || owner.startsWith("org:") || !proof) return 0;
  const key = await accountKey(owner, plugin).catch(() => null);
  if (
    !key ||
    proof !== (await connectionGrant(owner, null, plugin).catch(() => null))
  )
    return 0;
  return db.$transaction(async (tx) => {
    const [a] = await tx.$queryRaw<
      { id: string }[]
    >`SELECT a.id FROM corsair_accounts a
 JOIN corsair_integrations i ON i.id=a.integration_id WHERE a.tenant_id=${owner} AND i.name='googlecalendar'
 AND privacy_valid(a.tenant_id,NULL,${requested}) FOR UPDATE OF a`;
    if (!a) return 0;
    const [busy] = await tx.$queryRaw<
      unknown[]
    >`SELECT 1 FROM assistant_sync_outbox WHERE account_id=${a.id}
 AND calendar_until>now() LIMIT 1`;
    if (busy) return 0;
    return tx.$executeRaw`WITH targets AS (
 SELECT o.id FROM ${sources} WHERE a.id=${a.id} AND ${eligible}
 AND e.updated_at<=${requested} AND s.timestamp BETWEEN ${requested}::timestamptz-interval '30 days' AND ${requested}::timestamptz+interval '30 days'
 ORDER BY o.calendar_until NULLS FIRST,s.timestamp,o.id LIMIT 8 FOR UPDATE OF o)
 UPDATE assistant_sync_outbox SET calendar_proof=${proof},calendar_at=now()+interval '90 seconds',
 calendar_until=${requested}::timestamptz+interval '15 minutes',calendar_attempt=0,calendar_state='pending'
 WHERE id IN (SELECT id FROM targets)`;
  });
}

export async function calendarCheckStatus(owner: string) {
  const [r] = await db.$queryRaw<
    { pending: boolean; unknown: boolean }[]
  >`WITH latest AS (
 SELECT o.calendar_state,o.calendar_at,o.calendar_until,o.account_id FROM assistant_sync_outbox o
 JOIN corsair_accounts a ON a.id=o.account_id JOIN corsair_integrations i ON a.integration_id=i.id
 WHERE a.tenant_id=${owner} AND i.name='googlecalendar' AND o.calendar_until IS NOT NULL
 AND o.calendar_until>now()-interval '30 days' AND privacy_valid(a.tenant_id,NULL,o.created_at)
 AND o.created_at>=a.updated_at ORDER BY calendar_until DESC LIMIT 8)
 SELECT bool_or(calendar_at IS NOT NULL AND calendar_until>now()) pending,
 bool_or(calendar_state='unknown' OR (calendar_at IS NOT NULL AND calendar_until<=now())) unknown
 FROM latest WHERE calendar_until=(SELECT max(calendar_until) FROM latest)`;
  return r?.pending ? "pending" : r?.unknown ? "incomplete" : "limited";
}

const point = z.union([
  z.object({ date: z.iso.date(), dateTime: z.never().optional() }),
  z.object({
    dateTime: z.iso.datetime({ offset: true }),
    date: z.never().optional(),
    timeZone: z.string().max(128).optional(),
  }),
]);
const info = z.object({
  id: z.string(),
  calendarId: z.literal("primary").optional(),
  status: z.enum(["cancelled", "confirmed", "tentative"]),
  updated: z.iso.datetime({ offset: true }).optional(),
  recurrence: z.never().optional(),
  recurringEventId: z.string().min(1).max(256).optional(),
  originalStartTime: point.optional(),
  start: point.optional(),
  end: point.optional(),
  summary: z.string().max(4096).optional(),
  location: z.string().max(4096).optional(),
  endTimeUnspecified: z.literal(false).optional(),
  etag: z.string().max(512).optional(),
});
const instant = (p: z.infer<typeof point>) =>
  "dateTime" in p && p.dateTime ? Date.parse(p.dateTime) : Date.parse(p.date!);

function change(current: unknown, response: unknown) {
  const old = info.parse(current),
    fresh = info.parse(response);
  if (fresh.id !== old.id || old.recurringEventId !== fresh.recurringEventId)
    throw Error("Different event");
  if (
    old.recurringEventId ||
    old.originalStartTime ||
    fresh.originalStartTime
  ) {
    const x = old.originalStartTime,
      y = fresh.originalStartTime;
    if (
      !old.recurringEventId ||
      !x ||
      !y ||
      x.date !== y.date ||
      instant(x) !== instant(y)
    )
      throw Error("Different occurrence");
  }
  if (
    old.updated &&
    fresh.updated &&
    Date.parse(fresh.updated) < Date.parse(old.updated)
  )
    throw Error("Older change");
  if (fresh.status === "cancelled") {
    // Deleted events may have only ID and status. Keep the exact occurrence
    // anchor, never delete the recurring series or infer deletion from absence.
    return {
      calendarId: "primary",
      id: fresh.id,
      status: fresh.status,
      updated: fresh.updated,
      recurringEventId: fresh.recurringEventId,
      originalStartTime: fresh.originalStartTime,
    };
  }
  if (
    !old.updated ||
    !fresh.updated ||
    !fresh.start ||
    !fresh.end ||
    !!fresh.start.date !== !!fresh.end.date ||
    instant(fresh.start) >= instant(fresh.end)
  )
    throw Error("Incomplete change");
  if (Date.parse(fresh.updated) === Date.parse(old.updated)) {
    if (
      !isDeepStrictEqual(
        { ...old, calendarId: "primary" },
        { ...fresh, calendarId: "primary" },
      )
    )
      throw Error("Conflicting change");
    return null;
  }
  return {
    ...(current as Record<string, unknown>),
    ...fresh,
    calendarId: "primary",
    summary: fresh.summary,
    location: fresh.location,
    etag: fresh.etag,
  };
}

type Claim = {
  id: string;
  owner: string;
  account: string;
  attempt: number;
  until: Date;
  proof: string;
};
type Known = {
  id: string;
  event: string;
  data: unknown;
  stamp: string;
  epoch: string;
};
function live(c: Claim) {
  return Prisma.sql`o.id=${c.id} AND a.id=${c.account} AND a.tenant_id=${c.owner} AND o.calendar_proof=${c.proof}
 AND o.calendar_attempt=${c.attempt} AND o.calendar_state='checking' AND o.calendar_at>clock_timestamp()
 AND o.calendar_until=${c.until} AND o.calendar_until>clock_timestamp() AND ${eligible}`;
}

async function inspect(c: Claim) {
  const key = await accountKey(c.owner, plugin);
  async function authorize() {
    if (
      draining() ||
      (await connectionGrant(c.owner, null, plugin)) !== c.proof ||
      (await accountKey(c.owner, plugin)) !== key
    )
      throw Error("Scope changed");
  }
  await authorize();
  const [row] = await db.$queryRaw<
    Known[]
  >`SELECT e.id,e.entity_id event,e.data,u.deletion_version::text epoch,privacy_source(e,a) stamp
 FROM ${sources} WHERE ${live(c)}`;
  if (!row) return "stale";
  info.parse(row.data);
  const params = new URLSearchParams({
    fields:
      "id,status,updated,etag,summary,location,start,end,endTimeUnspecified,recurrence,recurringEventId,originalStartTime",
  });
  // The SDK's events.get writes its cache before the caller can fence a late
  // result. Use the same server-only OAuth boundary as calendar/google-event
  // with a fixed GET endpoint, a field mask and a shared M5 reservation.
  let token: string | undefined;
  const raw = await boundedRead(
    { userId: c.owner, workspace: null },
    "calendar",
    c.id,
    async (signal) =>
      readJson(
        await fetch(
          "https://www.googleapis.com/calendar/v3/calendars/primary/events/" +
            encodeURIComponent(row.event) +
            "?" +
            params.toString(),
          {
            method: "GET",
            redirect: "error",
            cache: "no-store",
            signal,
            headers: { Authorization: "Bearer " + token },
          },
        ),
      ),
    {
      account: c.owner,
      signal: AbortSignal.timeout(10000),
      before: async () => {
        await authorize();
        token =
          (await getTenant(c.owner).googlecalendar.keys.get_access_token()) ??
          undefined;
        if (!token) throw Error("Calendar unavailable");
        await authorize();
        const [valid] = await db.$queryRaw<
          unknown[]
        >`SELECT 1 FROM ${sources} WHERE ${live(c)} AND u.deletion_version::text=${row.epoch} AND privacy_source(e,a)=${row.stamp}`;
        if (!valid) throw Error("Event retired");
      },
    },
  );
  const data = change(row.data, raw);
  await authorize();
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${c.owner},529))`;
    const [held] = await tx.$queryRaw<
      unknown[]
    >`SELECT 1 FROM ${sources} WHERE ${live(c)} AND u.deletion_version::text=${row.epoch} AND privacy_source(e,a)=${row.stamp} FOR UPDATE OF o,e FOR SHARE OF a,s,u`;
    if (!held) return "stale";
    if (data) {
      // Commit the corrected cache and a new M6 projection reference together.
      // No caller can revive this revision after another observation wins.
      await tx.$executeRaw`UPDATE corsair_entities SET data=${JSON.stringify(data)}::jsonb,
 updated_at=greatest(clock_timestamp(),updated_at+interval '1 millisecond') WHERE id=${row.id} AND account_id=${c.account}`;
    }
    await tx.$executeRaw`UPDATE assistant_sync_outbox SET calendar_state=${data ? "changed" : "checked"},calendar_at=NULL,calendar_proof=NULL WHERE id=${c.id}`;
    return data ? "changed" : "checked";
  });
}

async function processOne(c: Claim) {
  let state = "unknown",
    delay = 0;
  try {
    state = await inspect(c);
    if (state === "checked" || state === "changed") return state;
  } catch (error) {
    if (error instanceof TemporaryReadFailure && c.attempt < 3) {
      delay = Math.max(error.retryAfterMs, 30000 * 2 ** c.attempt);
      if (Date.now() + delay < +c.until) state = "retry";
    }
  }
  const n =
    await db.$executeRaw`UPDATE assistant_sync_outbox SET calendar_state=${state},calendar_at=CASE WHEN ${state}='retry'
 THEN clock_timestamp()+make_interval(secs=>${delay}::float8/1000) END,
 calendar_proof=CASE WHEN ${state}='retry' THEN calendar_proof END
 WHERE id=${c.id} AND calendar_state='checking' AND calendar_at>clock_timestamp()
 AND calendar_until=${c.until} AND calendar_attempt=${c.attempt}`;
  return n ? state : "stale";
}

export async function runCalendarChecks() {
  if (draining()) return [];
  await db.$executeRaw`UPDATE assistant_sync_outbox SET calendar_at=NULL,calendar_proof=NULL,calendar_state='unknown'
 WHERE id IN (SELECT id FROM assistant_sync_outbox WHERE calendar_at<=now() AND
 (calendar_until<=now() OR calendar_attempt>=3) LIMIT 32 FOR UPDATE SKIP LOCKED)`;
  const claims = await db.$queryRaw<Claim[]>`WITH candidates AS (
 SELECT id,calendar_at,row_number() OVER(PARTITION BY account_id ORDER BY calendar_at,id) n
 FROM assistant_sync_outbox o WHERE calendar_at<=now() AND calendar_until>now() AND calendar_attempt<3
 AND NOT EXISTS(SELECT FROM assistant_sync_outbox busy WHERE busy.account_id=o.account_id
 AND busy.calendar_at>now() AND busy.calendar_state='checking')
 ), picked AS (
 SELECT o.id FROM assistant_sync_outbox o JOIN candidates c ON o.id=c.id
 WHERE c.n=1 AND o.calendar_at<=now() AND o.calendar_until>now() AND o.calendar_attempt<3
 ORDER BY (SELECT count(*) FROM assistant_sync_outbox r WHERE r.account_id=o.account_id AND r.calendar_until=o.calendar_until AND r.calendar_attempt>0),c.calendar_at,c.id LIMIT 4 FOR UPDATE OF o SKIP LOCKED)
 UPDATE assistant_sync_outbox o SET calendar_at=clock_timestamp()+interval '45 seconds',calendar_state='checking',
 calendar_attempt=calendar_attempt+1 FROM picked,corsair_accounts a WHERE o.id=picked.id AND a.id=o.account_id
 RETURNING o.id,a.tenant_id AS owner,a.id AS account,calendar_attempt AS attempt,calendar_until AS until,calendar_proof AS proof`;
  return Promise.all(claims.map(processOne));
}
