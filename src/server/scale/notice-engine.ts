import "server-only";
import { db } from "@/server/db";
import { Prisma } from "../../../generated/prisma";
import type { Tx } from "@/server/bots/rooms";
import { accountKey } from "@/server/agent/binding";
import { responseStatus, TemporaryReadFailure } from "@/server/rate-limit";
import { boundedRead, wait } from "./capacity";
import { readJson } from "./mail-reader";
import {
  noticeHash,
  parseNotice,
  type Notice,
  type FeedPage,
} from "./notice-contract";
import {
  current,
  readers,
  readsEnabled,
  registration,
  type CalendarIntent,
  type Reader,
} from "./notice-registry";

type Claim = {
  id: string;
  version: number;
  attempts: number;
  position: string | null;
  checkpoint: string | null;
  staged: string | null;
  page: string | null;
  visited: string[];
  resetting: boolean;
  boundary: number;
  applied: number;
};
class Fence extends Error {}
function ensure(ok: unknown): asserts ok {
  if (!ok) throw new Fence("Read no longer available");
}
const draining = () => process.env.HEDWIGS_DRAIN === "1";
async function linked(f: Reader) {
  return (
    current(f) &&
    (await accountKey(f.owner, f.plugin).catch(() => null)) === f.binding &&
    current(f)
  );
}

async function lock(tx: Tx, f: Pick<Reader, "owner" | "account" | "plugin">) {
  await tx.$queryRaw`SELECT 1 FROM corsair_accounts a JOIN users u ON a.tenant_id=u.id
 JOIN corsair_integrations i ON a.integration_id=i.id
 WHERE a.id=${f.account} AND u.id=${f.owner} AND i.name=${f.plugin}
 FOR SHARE OF a,u,i`;
}
function grantQuery(f: Reader, c?: Claim) {
  return Prisma.sql`SELECT received,deliveries
 FROM connector_read_access WHERE id=${f.id} AND owner_id=${f.owner} AND account_id=${f.account}
 AND plugin=${f.plugin} AND encode(grant_hash,'hex')=${f.grant} AND phase='active' AND step='connector.read/v1'
 AND expires=${new Date(f.expires)} AND allow_reset=${f.allowReset}
 ${c ? Prisma.sql`AND version=${c.version} AND lease_until>clock_timestamp()` : Prisma.empty}`;
}
async function access(tx: Tx, f: Reader, c?: Claim) {
  const [r] = await tx.$queryRaw<{ received: number; deliveries: number }[]>(
    grantQuery(f, c),
  );
  return current(f) && r;
}
async function fence(tx: Tx, f: Reader, c: Claim, commit = false) {
  if (commit) {
    await tx.$queryRaw`SELECT 1 FROM connector_reads WHERE id=${c.id} FOR UPDATE`;
    await lock(tx, f);
  }
  ensure((await access(tx, f, c)) && !draining());
}

// Reserve independent channel, token and intent hashes atomically. Early
// callbacks have no enrolled route and never create reads. An abandoned
// registration cannot recycle channel IDs or secrets on another grant.
export async function prepareCalendar(input: CalendarIntent) {
  const f = Object.freeze({
    ...input,
    trust: Object.freeze({ ...input.trust }),
    plugin: "googlecalendar" as const,
  });
  const { pending, channel, credential } = registration(f);
  ensure((await accountKey(f.owner, f.plugin)) === f.binding);
  await db.$transaction(async (tx) => {
    await lock(tx, f);
    const [p] = await tx.$queryRaw<
      unknown[]
    >`SELECT 1 FROM connector_permissions
   WHERE owner_id=${f.owner} AND account_id=${f.account} AND plugin=${f.plugin} AND encode(grant_hash,'hex')=${f.grant}`;
    ensure(p && registration(f).pending === pending);
    const n =
      await tx.$executeRaw`INSERT INTO connector_nonces(id) VALUES (${channel}),(${credential}),(${pending}) ON CONFLICT DO NOTHING`;
    if (n !== 3) {
      const [open] = await tx.$queryRaw<
        unknown[]
      >`SELECT 1 FROM connector_nonces WHERE id=${pending}`;
      ensure(n === 0 && open);
    }
  });
}

export async function abandonCalendar(input: CalendarIntent) {
  const { pending } = registration(input);
  return db.$executeRaw`DELETE FROM connector_nonces WHERE id=${pending}`;
}

// Internal fixture entrypoint only. Reinstallation after process loss may
// resume the same receipt. A replacement must have fresh channel/secret,
// owner consent and a new baseline. Never inherit a prior account's cursor.
export async function bindRead(f: Reader) {
  ensure(await linked(f));
  await db.$transaction(async (tx) => {
    await lock(tx, f);
    if (await access(tx, f)) return;
    await retire(tx, f.account);
    if (f.plugin === "googlecalendar") {
      ensure(
        f.pending &&
          (await tx.$executeRaw`DELETE FROM connector_nonces WHERE id=${f.pending}`) ===
            1,
      );
    } else
      ensure(
        (await tx.$executeRaw`INSERT INTO connector_nonces(id) VALUES (${f.channel}),(${f.credential}) ON CONFLICT DO NOTHING`) ===
          2,
      );
    const n = await tx.$executeRaw`INSERT INTO connector_reads
 (id,owner_id,account_id,plugin,grant_hash,allow_reset,expires)
 SELECT ${f.id},owner_id,account_id,plugin,grant_hash,${f.allowReset},${new Date(f.expires)}
 FROM connector_permissions WHERE account_id=${f.account} AND owner_id=${f.owner} AND plugin=${f.plugin} AND encode(grant_hash,'hex')=${f.grant} ON CONFLICT DO NOTHING`;
    ensure(n === 1 && (await access(tx, f)));
  });
}
export async function revokeRead(owner: string, id: string) {
  return db.$transaction(async (tx) => {
    const n =
      await tx.$executeRaw`UPDATE connector_reads SET phase='revoked',version=version+1,lease_until=NULL,
 page=NULL,position=NULL,visited='{}',staged=NULL,checkpoint=NULL,reason='revoked'
 WHERE id=${id} AND owner_id=${owner} AND phase!='revoked' AND step='connector.read/v1'`;
    if (n)
      await tx.$executeRaw`UPDATE assistant_sync_outbox SET state='feed_revoked' WHERE feed_id=${id} AND state='feed_waiting'`;
    return n;
  });
}

// No provider payload or authority comes from an outbox item. Transport
// and semantic identity are independent; only new operations wake a scan.
export async function accept(f: Reader, h: Notice) {
  if (!(await linked(f))) return 403;
  const batch = (h.members ?? [h]).map(({ delivery, semantic }) => ({
    delivery: noticeHash("read.delivery/v1", f.id, delivery),
    op: noticeHash("read.operation/v1", f.id, semantic),
    semantic,
  }));
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL lock_timeout='500ms'`;
    await tx.$queryRaw`SELECT 1 FROM connector_reads WHERE id=${f.id} FOR UPDATE`;
    await lock(tx, f);
    // The reader lock serializes admissions. Use one fresh post-lock
    // snapshot for the grant and both bounded receipt sets. Delivery keys
    // are grant-bound digests, not provider-controlled object properties.
    const [grant] = await tx.$queryRaw<
      {
        received: number;
        deliveries: number;
        seen: Record<string, string>;
        known: string[];
      }[]
    >`SELECT g.*,
        coalesce((SELECT jsonb_object_agg(id,operation) FROM connector_deliveries
          WHERE id=ANY(${batch.map((e) => e.delivery)}::text[])),'{}'::jsonb) AS seen,
        ARRAY(SELECT id FROM assistant_sync_outbox WHERE feed_id=${f.id}
          AND id=ANY(${batch.map((e) => e.op)}::text[])) AS known
      FROM (${grantQuery(f)}) g`;
    if (!grant || !current(f)) return 403;
    const fresh = new Map<string, string>();
    const unique = new Map<string, string>();
    for (const e of batch) {
      const previous = grant.seen[e.delivery] ?? fresh.get(e.delivery);
      if (previous !== undefined) {
        if (previous !== e.op) return 409;
        continue;
      }
      fresh.set(e.delivery, e.op);
      unique.set(e.op, e.semantic);
    }
    if (!fresh.size) return 204;
    if (grant.deliveries + fresh.size > 8192) return 503;
    for (const id of grant.known) unique.delete(id);
    if (grant.received + unique.size > 4096) return 503;
    if (unique.size)
      await tx.$executeRaw`INSERT INTO assistant_sync_outbox(id,account_id,entity,revision,plugin,state,feed_id,feed_ordinal)
 SELECT op,${f.account},${f.id},revision,${f.plugin},'feed_waiting',${f.id},${grant.received}::int+n::int
 FROM unnest(${[...unique.keys()]}::text[],${[...unique.values()]}::text[]) WITH ORDINALITY v(op,revision,n)`;
    const advanced = await tx.$executeRaw`WITH stored AS (
      INSERT INTO connector_deliveries(id,operation)
      SELECT * FROM unnest(${[...fresh.keys()]}::text[],${[...fresh.values()]}::text[]) RETURNING 1
    ) UPDATE connector_reads SET deliveries=deliveries+${fresh.size}::int,received=received+${unique.size}::int,
 ready_at=CASE WHEN ${unique.size > 0} AND attempts=0 AND boundary IS NULL THEN clock_timestamp() ELSE ready_at END
 WHERE id=${f.id} AND (SELECT count(*) FROM stored)=${fresh.size}::int`;
    ensure(advanced === 1);
    // A separate statement must observe authority and expiry after writes.
    ensure(await access(tx, f));
    return 204;
  });
}

async function retire(tx: Tx, account: string | null) {
  // Urgent invalidations are independent of ready_at, cooldown and leases.
  await tx.$executeRaw`WITH invalid AS (
 SELECT r.id FROM connector_reads r WHERE (${account}::text IS NULL OR r.account_id=${account}) AND r.phase!='revoked' AND r.step='connector.read/v1'
 AND NOT EXISTS(SELECT FROM connector_read_access a WHERE a.id=r.id)
 ORDER BY r.expires,r.id LIMIT 8 FOR UPDATE SKIP LOCKED),
 closed AS (UPDATE connector_reads r SET phase='revoked',version=version+1,lease_until=NULL,page=NULL,
 position=NULL,visited='{}',staged=NULL,checkpoint=NULL,reason='revoked'
 FROM invalid i WHERE i.id=r.id RETURNING r.id)
 UPDATE assistant_sync_outbox SET state='feed_revoked' WHERE feed_id IN(SELECT id FROM closed) AND state='feed_waiting'`;
  await tx.$executeRaw`DELETE FROM connector_reads WHERE id IN (
 SELECT id FROM connector_reads WHERE phase='revoked' AND expires<now()-interval '30 days'
 AND step='connector.read/v1' ORDER BY expires,id LIMIT 2 FOR UPDATE SKIP LOCKED)`;
}
async function claim(ids: string[]) {
  return db.$transaction(async (tx) => {
    await retire(tx, null);
    if (!ids.length) return [];
    // Bound candidates to the configured registry. One job per owner per
    // wave, least recently served first. A lease fixes the arrival boundary
    // through ALL pages, including a consented 410 restart.
    return tx.$queryRaw<Claim[]>`WITH due AS (
 SELECT DISTINCT ON(owner_id) id,owner_id,served,ready_at FROM connector_reads
 WHERE id=ANY(${ids}::text[]) AND phase='active' AND step='connector.read/v1'
 AND ready_at<=now() AND expires>now() AND (lease_until IS NULL OR lease_until<=now())
 ORDER BY owner_id,served NULLS FIRST,ready_at,id),
 picks AS (SELECT r.id FROM due d JOIN connector_reads r USING(id)
 WHERE r.phase='active' AND r.ready_at<=now() AND (r.lease_until IS NULL OR r.lease_until<=now())
 ORDER BY d.served NULLS FIRST,d.ready_at,r.id LIMIT 4 FOR UPDATE OF r SKIP LOCKED),
 leased AS (UPDATE connector_reads r SET version=version+1,served=clock_timestamp(),attempts=least(4,attempts+1),
 lease_until=CASE WHEN attempts<4 THEN clock_timestamp()+interval '30 seconds' END,
 boundary=coalesce(boundary,received),phase=CASE WHEN attempts<4 THEN phase ELSE 'held' END,
 reason=CASE WHEN attempts>=4 THEN 'exhausted' END FROM picks WHERE r.id=picks.id RETURNING r.*)
 SELECT id,version,attempts,position,checkpoint,staged,page,visited,resetting,boundary,applied FROM leased WHERE phase='active'`;
  });
}

async function save(tx: Tx, c: Claim, f: Reader, page: FeedPage) {
  await fence(tx, f, c, true);
  if (c.staged && page.evidence && c.staged !== page.evidence)
    throw Error("Conflicting pages");
  const staged = c.staged ?? page.evidence;
  if (page.next) {
    const marker = noticeHash(f.id, page.next);
    if (page.cursor || c.visited.length >= 3 || c.visited.includes(marker))
      throw Error("Incomplete scan");
    ensure(
      (await tx.$executeRaw`UPDATE connector_reads SET page=${page.next},visited=array_append(visited,${marker}),staged=${staged},
 attempts=0,lease_until=NULL,ready_at=clock_timestamp() WHERE id=${c.id} AND phase='active' AND version=${c.version} AND lease_until>clock_timestamp()
 AND expires>clock_timestamp() AND EXISTS(SELECT FROM connector_read_access WHERE id=${c.id})`) ===
        1,
    );
  } else {
    if (!page.cursor) throw Error("No final cursor");
    // Checkpoint records the last observed fingerprint only. No change,
    // removal or workflow conclusion is inferred from absence.
    const proof = noticeHash(
      "read.receipt/v1",
      c.id,
      String(c.version),
      page.cursor,
      staged ?? "",
    );
    const count =
      await tx.$executeRaw`UPDATE assistant_sync_outbox SET state='feed_checked',applied_at=clock_timestamp(),feed_proof=${proof}
 WHERE feed_id=${c.id} AND feed_ordinal>${c.applied} AND feed_ordinal<=${c.boundary} AND state='feed_waiting'`;
    if (count !== c.boundary - c.applied) throw Error("Missing read receipt");
    ensure(
      (await tx.$executeRaw`UPDATE connector_reads SET position=${page.cursor},checkpoint=${staged ?? c.checkpoint},applied=boundary,
 boundary=NULL,checked_at=clock_timestamp(),page=NULL,staged=NULL,visited='{}',resetting=false,lease_until=NULL,attempts=0,
 ready_at=CASE WHEN received>boundary THEN clock_timestamp() ELSE clock_timestamp()+interval '15 minutes' END
 WHERE id=${c.id} AND phase='active' AND version=${c.version} AND lease_until>clock_timestamp()
 AND expires>clock_timestamp() AND EXISTS(SELECT FROM connector_read_access WHERE id=${c.id})`) ===
        1,
    );
  }
  ensure(current(f) && !draining());
}

async function processPage(c: Claim, f: Reader) {
  const before = async () => {
    ensure(await linked(f));
    await fence(db, f, c);
  };
  try {
    const p = {
      cursor: c.position,
      page: c.page,
      reset: c.resetting,
      checkpoint: c.checkpoint,
    };
    const plan = f.plan(p);
    const page = await boundedRead(
      { userId: f.owner, workspace: null },
      f.plugin === "googlecalendar" ? "calendar" : f.plugin,
      noticeHash(c.id, String(c.version)),
      async (signal) => {
        const response = await f.read({
          ...plan,
          accountId: f.account,
          signal,
        });
        if (response.redirected || (response.ok && response.status !== 200))
          throw Error("Unexpected response");
        return f.project(p, await readJson(response, parseNotice));
      },
      { before, account: f.owner, signal: AbortSignal.timeout(15000) },
    );
    await before();
    await db.$transaction((tx) => save(tx, c, f, page));
    return true;
  } catch (e) {
    if (e instanceof Fence || !current(f) || draining()) return false;
    const gone = responseStatus(e) === 410 && f.plugin !== "github";
    const retry = e instanceof TemporaryReadFailure && c.attempts < 4;
    const ms = Math.max(60000 * 2 ** (c.attempts - 1), wait(e));
    await db.$transaction(async (tx) => {
      await fence(tx, f, c, true);
      if (gone) {
        // Never follow a provider-supplied reset URL. Restart just this scope
        // from its original bounded query, at most once per repair.
        const reset = !!c.position && f.allowReset && !c.resetting;
        ensure(
          (await tx.$executeRaw`UPDATE connector_reads SET position=NULL,checkpoint=NULL,staged=NULL,page=NULL,visited='{}',
 phase=CASE WHEN ${reset} THEN 'active' ELSE 'held' END,resetting=${reset},attempts=0,lease_until=NULL,
 ready_at=clock_timestamp(),reason=CASE WHEN ${reset} THEN 'rebaseline' ELSE 'invalid_cursor' END
 WHERE id=${c.id} AND phase='active' AND version=${c.version} AND lease_until>clock_timestamp()
 AND expires>clock_timestamp() AND EXISTS(SELECT FROM connector_read_access WHERE id=${c.id})`) ===
            1,
        );
      } else {
        const reason = retry
          ? "retry"
          : e instanceof TemporaryReadFailure
            ? "exhausted"
            : "unverified";
        ensure(
          (await tx.$executeRaw`UPDATE connector_reads SET phase=CASE WHEN ${retry} THEN 'active' ELSE 'held' END,
 ready_at=clock_timestamp()+make_interval(secs=>${ms}::int/1000.0),reason=${reason},lease_until=NULL
 WHERE id=${c.id} AND phase='active' AND version=${c.version} AND lease_until>clock_timestamp()
 AND expires>clock_timestamp() AND EXISTS(SELECT FROM connector_read_access WHERE id=${c.id})`) ===
            1,
        );
      }
    });
    return false;
  }
}

export async function sweepNotices() {
  const list = readers();
  if (!readsEnabled() || draining()) return 0;
  const batch = await claim(list.map((f) => f.id));
  const outcomes = await Promise.allSettled(
    batch.map(async (c) => {
      const f = list.find((item) => item.id === c.id);
      return f && current(f) && !draining() && (await processPage(c, f));
    }),
  );
  return outcomes.filter((row) => row.status === "fulfilled" && row.value)
    .length;
}
