import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { accountKey } from "@/server/agent/binding";
import { settle } from "@/server/agent/goals";
import type { Tx } from "@/server/bots/rooms";
import {
  responseStatus,
  retryAfterFromError,
  TemporaryReadFailure,
} from "@/server/rate-limit";
import { boundedRead } from "./capacity";
import { signalHash } from "./connector-events";
import { gmailFixture, mailPolicy, type GmailFixture } from "./gmail-fixture";
import type { PushHint } from "./pubsub";
import { Gap, inspectThread, readJson } from "./mail-reader";
import { historyNumber, readPage } from "./gmail-history";

export { installGmailFixture } from "./gmail-fixture";

const active = (f: GmailFixture) =>
  f === gmailFixture() && process.env.HEDWIGS_DRAIN !== "1";
const route = (f: GmailFixture, address: string) =>
  signalHash("gmail.mailbox/v1", mailPolicy(f), address.toLowerCase());
export async function acceptMailHint(f: GmailFixture, h: PushHint) {
  if (f !== gmailFixture() || h.subscription !== f.trust.subscription)
    return "unbound";
  const delivery = signalHash("gmail.delivery/v1", f.trust.topic, h.messageId);
  const key = route(f, h.emailAddress);
  const [grant] = await db.$queryRaw<
    { id: string; owner_id: string; binding: string }[]
  >`SELECT id, owner_id, binding FROM gmail_authority WHERE route=${key}`;
  // A missing grant permits only the SQL receipt lookup. A fresh grant
  // installed during this check must never inherit the previous identity.
  if (
    grant &&
    (await accountKey(grant.owner_id, "gmail").catch(() => null)) !==
      grant.binding
  )
    return "unbound";
  if (f !== gmailFixture()) return "unbound";
  const [row] = await db.$queryRaw<
    { status: string }[]
  >`SELECT record_mail_signal(
 ${key},${delivery},${h.historyId},${h.publishTime}::timestamptz,${grant?.id ?? null}::text) AS status`;
  return row?.status;
}

type Consent = {
  taskId: string;
  userId: string;
  version: number;
  accountId: string;
  binding: string;
  allowResync: boolean;
};
type Access = { grant: string; deadline: Date; starts: Date };
type Claim = {
  id: string;
  task_id: string;
  task_version: number;
  account_id: string;
  owner_id: string;
  account_at: Date;
  binding: string;
  route: string;
  thread: string;
  sender: string | null;
  starts: Date;
  allow_resync: boolean;
  history_id: string;
  phase: "history" | "baseline" | "thread";
  page: string | null;
  last_record: string | null;
  pending: string | null;
  visited: string[];
  candidates: string[];
  resetting: boolean;
  version: number;
  attempts: number;
};
const profile = z.object({
  emailAddress: z.email().max(254),
  historyId: historyNumber,
});
const watch = z.strictObject({
  historyId: historyNumber,
  expiration: z.string().regex(/^\d{13}$/),
});
class Stale extends Error {}
function ensure(ok: unknown): asserts ok {
  if (!ok) throw new Stale("Invalid watch authority");
}

async function permission(client: Tx, c: Consent) {
  const [a] = await client.$queryRaw<
    Access[]
  >`SELECT encode(grant_hash,'hex') AS grant,deadline,clock_timestamp() AS starts
 FROM gmail_permissions WHERE account_id=${c.accountId} AND owner_id=${c.userId} AND task_id=${c.taskId}
 AND task_version=${c.version} AND binding=${c.binding}`;
  if (!a) throw new Stale();
  return a;
}

function reader(
  f: GmailFixture,
  userId: string,
  account: string,
  trace: string,
  binding: string,
  check: () => Promise<void>,
) {
  const signal = AbortSignal.timeout(18000);
  let budget = 6;
  const before = async () => {
    ensure(
      active(f) &&
        !signal.aborted &&
        (await accountKey(userId, "gmail").catch(() => null)) === binding,
    );
    await check();
    ensure(active(f) && !signal.aborted);
  };
  const read = async (path: string, params = new URLSearchParams()) => {
    if (--budget < 0) throw new Gap();
    return boundedRead(
      { userId, workspace: null },
      "gmail",
      trace,
      async (s) =>
        readJson(await f.read({ accountId: account, path, params, signal: s })),
      { signal, account: userId, before },
    );
  };
  return { read, before };
}

// The fixture models an already approved, account-specific watch receipt.
// There is no provider mutation, implicit enrollment, HTTP consent route,
// shared mailbox, or blind retry of a watch. Renewal cannot extend consent.
export async function bindWatch(
  c: Consent,
  renewal?: { id: string; generation: number },
) {
  const f = gmailFixture();
  if (!f || !active(f) || typeof c.allowResync !== "boolean") throw new Stale();
  const policy = mailPolicy(f);
  const p = await permission(db, c);
  const current = async (client: Tx) => {
    ensure((await permission(client, c)).grant === p.grant);
    if (renewal) {
      const [a] = await client.$queryRaw<
        { route: string }[]
      >`SELECT route FROM gmail_authority WHERE id=${renewal.id}
     AND task_id=${c.taskId} AND account_id=${c.accountId} AND renewal=${renewal.generation}
     AND policy=${policy} AND allow_resync=${c.allowResync}`;
      ensure(a);
      return a.route;
    }
  };
  const { read, before } = reader(
    f,
    c.userId,
    c.accountId,
    signalHash("watch", c.taskId, String(c.version)),
    c.binding,
    async () => {
      await current(db);
    },
  );
  const base = profile.parse(
    await read(
      "profile",
      new URLSearchParams({ fields: "emailAddress,historyId" }),
    ),
  );
  const key = route(f, base.emailAddress);
  if (renewal) ensure((await current(db)) === key);
  const receipt = watch.parse(
    await read(
      "watch-receipt",
      new URLSearchParams({ topicName: f.trust.topic }),
    ),
  );
  const end = Number(receipt.expiration);
  ensure(
    BigInt(receipt.historyId) >= BigInt(base.historyId) &&
      end > Date.now() &&
      end <= Date.now() + 7 * 86400000,
  );
  const renewAt = new Date(Math.min(Date.now() + 86400000, end - 60000));
  await before();
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM assistant_tasks t JOIN chat_conversations r ON r.id=t.conversation_id
    JOIN users u ON u.id=t.user_id JOIN corsair_accounts a ON a.tenant_id=u.id
    JOIN corsair_integrations i ON a.integration_id=i.id WHERE t.id=${c.taskId} AND a.id=${c.accountId}
    FOR SHARE OF t,r,u,a,i`;
    const prev = await current(tx);
    ensure(active(f));
    if (renewal) {
      ensure(prev === key);
      const n =
        await tx.$executeRaw`UPDATE gmail_subscriptions SET renewal=renewal+1,
    renew_at=least(${renewAt},starts+interval '7 days',${p.deadline}),
    expires=least(${new Date(end)},starts+interval '7 days',${p.deadline}),watch_history=${receipt.historyId}
    WHERE id=${renewal.id} AND renewal=${renewal.generation} AND phase IN ('history','baseline','thread')
    AND expires>clock_timestamp() AND expires<least(${new Date(end)},starts+interval '7 days',${p.deadline})
    AND history_id::numeric<=${receipt.historyId}::numeric AND watch_history::numeric<=${receipt.historyId}::numeric`;
      ensure(n === 1);
      return renewal.id;
    }
    const [s] = await tx.$queryRaw<
      { id: string }[]
    >`INSERT INTO gmail_subscriptions(
    owner_id,account_id,task_id,task_version,grant_hash,route,policy,allow_resync,starts,expires,renew_at,watch_history,history_id)
    SELECT ${c.userId},${c.accountId},${c.taskId},${c.version},decode(${p.grant},'hex'),${key},${policy},${c.allowResync},${p.starts},
    least(${new Date(end)},${p.deadline},${p.starts}::timestamptz+interval '7 days'),
    least(${renewAt},${p.deadline}),${receipt.historyId},${base.historyId}
    WHERE clock_timestamp()<least(${new Date(end)},${p.deadline}) RETURNING id`;
    ensure(s);
    return s.id;
  });
}

export async function revokeWatch(user: string, id: string) {
  if (!gmailFixture()) throw new Stale();
  return db.$transaction(async (tx) => {
    const n =
      await tx.$executeRaw`UPDATE gmail_subscriptions SET phase='revoked',version=version+1,lease_until=NULL,
 page=NULL,visited='{}',candidates='{}',pending=NULL WHERE id=${id} AND owner_id=${user} AND phase NOT IN ('revoked','complete')`;
    if (n)
      await tx.$executeRaw`UPDATE assistant_sync_outbox SET state='mail_revoked' WHERE mail_id=${id} AND state='mail_hint'`;
    return n;
  });
}

// Claim a single page or one bounded thread inspection, never a mailbox job.
// A lost worker consumes an attempt. An old worker cannot even record failure
// after lease replacement. Revocation does not compete for provider capacity.
async function claim(f: GmailFixture) {
  const policy = mailPolicy(f);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`WITH retired AS (
   SELECT id FROM gmail_subscriptions WHERE expires<now()-interval '31 days'
    AND phase IN ('complete','revoked') ORDER BY expires,id LIMIT 4 FOR UPDATE SKIP LOCKED)
   DELETE FROM gmail_subscriptions s USING retired r WHERE s.id=r.id`;
    await tx.$executeRaw`WITH closed AS (
   SELECT s.id FROM gmail_subscriptions s WHERE (s.policy=${policy} OR s.expires<=clock_timestamp()) AND s.step='gmail.history/v1'
    AND s.phase NOT IN ('complete','revoked') AND
      (s.expires<=clock_timestamp() OR NOT EXISTS (SELECT FROM gmail_permissions p WHERE p.task_id=s.task_id
       AND p.account_id=s.account_id AND p.grant_hash=s.grant_hash))
    ORDER BY s.expires,s.id LIMIT 8 FOR UPDATE SKIP LOCKED),
   revoked AS (UPDATE gmail_subscriptions s SET phase='revoked',version=version+1,lease_until=NULL,page=NULL,visited='{}',
     candidates='{}',pending=NULL FROM closed c WHERE s.id=c.id RETURNING s.id)
   UPDATE assistant_sync_outbox SET state='mail_revoked' WHERE mail_id IN(SELECT id FROM revoked) AND state='mail_hint'`;
    const picks = await tx.$queryRaw<{ id: string }[]>`WITH due AS (
    SELECT id FROM gmail_subscriptions WHERE policy=${policy} AND step='gmail.history/v1'
    AND phase IN ('history','thread','baseline') AND ready_at<=clock_timestamp()
    AND expires>clock_timestamp() AND (lease_until IS NULL OR lease_until<=clock_timestamp())
    ORDER BY served NULLS FIRST,ready_at,id LIMIT 4 FOR UPDATE SKIP LOCKED)
    UPDATE gmail_subscriptions s SET served=clock_timestamp(),version=version+1,
      attempts=least(4,attempts+1),lease_until=CASE WHEN attempts<4 THEN clock_timestamp()+interval '30 seconds' END,
      phase=CASE WHEN attempts>=4 THEN 'review' ELSE phase END,reason=CASE WHEN attempts>=4 THEN 'exhausted' END
     FROM due WHERE s.id=due.id RETURNING s.id`;
    if (!picks.length) return [];
    return tx.$queryRaw<
      Claim[]
    >`SELECT * FROM gmail_authority WHERE id=ANY(${picks.map((p) => p.id)}::text[])`;
  });
}

async function fence(tx: Tx, c: Claim, f: GmailFixture, lock = false) {
  ensure(active(f));
  if (lock)
    await tx.$queryRaw`SELECT 1 FROM gmail_subscriptions s JOIN assistant_tasks t ON t.id=s.task_id
   JOIN chat_conversations r ON r.id=t.conversation_id JOIN users u ON u.id=s.owner_id
   JOIN corsair_accounts a ON a.id=s.account_id JOIN corsair_integrations i ON i.id=a.integration_id
   WHERE s.id=${c.id} FOR UPDATE OF s,t FOR SHARE OF r,u,a,i`;
  const [held] = await tx.$queryRaw<
    unknown[]
  >`SELECT 1 FROM gmail_authority WHERE id=${c.id}
 AND version=${c.version} AND policy=${mailPolicy(f)} AND lease_until>clock_timestamp()`;
  ensure(held && active(f));
}

async function checked(
  tx: Tx,
  c: Claim,
  f: GmailFixture,
  high: string,
  done: boolean,
) {
  await fence(tx, c, f, true);
  // A spurious, future watermark is not proof. Leave it outstanding until
  // independently seen, or retire it explicitly on grant termination.
  await tx.$executeRaw`UPDATE assistant_sync_outbox
 SET state=CASE WHEN mail_watermark::numeric<=${high}::numeric THEN 'mail_checked' ELSE 'mail_revoked' END,
 applied_at=CASE WHEN mail_watermark::numeric<=${high}::numeric THEN clock_timestamp() END
 WHERE mail_id=${c.id} AND state='mail_hint' AND (${done} OR mail_watermark::numeric<=${high}::numeric)`;
  ensure(
    (await tx.$executeRaw`UPDATE gmail_subscriptions SET
  history_id=${high},phase=${done ? "complete" : "history"},page=NULL,visited='{}',last_record=NULL,pending=NULL,
  resetting=false,candidates='{}',attempts=0,reason=NULL,lease_until=NULL,checked_at=clock_timestamp(),
  ready_at=clock_timestamp()+interval '5 minutes'
  WHERE id=${c.id} AND version=${c.version} AND lease_until>clock_timestamp() AND expires>clock_timestamp()`) ===
      1,
  );
}

type Next = {
  phase: "history" | "baseline" | "thread";
  pending?: string;
  last?: string;
  visited?: string[];
  token?: string | null;
  candidates?: string[];
  resetting?: boolean;
};
async function checkpoint(c: Claim, f: GmailFixture, n: Next) {
  await db.$transaction(async (tx) => {
    await fence(tx, c, f, true);
    ensure(
      (await tx.$executeRaw`UPDATE gmail_subscriptions SET phase=${n.phase},pending=${n.pending ?? null},
    last_record=${n.last ?? null},visited=${n.visited ?? []}::text[],page=${n.token ?? null},
    candidates=${n.candidates ?? []}::text[],resetting=${n.resetting ?? false},
    attempts=0,reason=NULL,ready_at=clock_timestamp(),lease_until=NULL
    WHERE id=${c.id} AND version=${c.version} AND lease_until>clock_timestamp() AND expires>clock_timestamp()`) ===
        1,
    );
  });
}

class Review extends Error {}
async function perform(f: GmailFixture, c: Claim) {
  const { read, before } = reader(
    f,
    c.owner_id,
    c.account_id,
    signalHash(c.id, c.history_id, c.phase, String(c.visited.length)),
    c.binding,
    () => fence(db, c, f),
  );
  if (c.phase === "history") {
    let page;
    try {
      page = await readPage(c, read);
    } catch (e) {
      if (responseStatus(e) !== 404) throw e;
      if (!c.allow_resync) throw new Review();
      return checkpoint(c, f, {
        phase: "baseline",
        resetting: true,
        candidates: c.candidates,
        pending: c.pending ?? undefined,
      });
    }
    await before();
    if (page.token)
      return checkpoint(c, f, {
        ...page,
        phase: "history",
        pending: page.high,
      });
    if (page.candidates.length)
      return checkpoint(c, f, {
        phase: "thread",
        pending: page.high,
        candidates: page.candidates,
      });
    return db.$transaction((tx) => checked(tx, c, f, page.high, false));
  }
  if (c.phase === "baseline") {
    if (!c.allow_resync) throw new Review();
    const base = profile.parse(
      await read(
        "profile",
        new URLSearchParams({ fields: "emailAddress,historyId" }),
      ),
    );
    if (
      route(f, base.emailAddress) !== c.route ||
      BigInt(base.historyId) < BigInt(c.pending ?? c.history_id)
    )
      throw new Review();
    await before();
    return checkpoint(c, f, {
      phase: "thread",
      resetting: true,
      pending: base.historyId,
      candidates: c.candidates,
    });
  }
  const high = historyNumber.parse(c.pending);
  if (c.resetting ? !c.allow_resync : !c.candidates.length) throw new Review();
  const hits: { at: Date; messageId: string }[] = [];
  const scan = await inspectThread(
    {
      id: c.task_id,
      version: c.task_version,
      thread: c.thread,
      position: 0,
      batch: null,
      since: c.starts,
      failures: 0,
    },
    read,
    4,
    async (h) => {
      if (
        (!c.sender || c.sender.toLowerCase() === h.sender) &&
        (c.resetting ||
          c.candidates.includes(signalHash("gmail.message/v1", h.messageId)))
      )
        hits.push(h);
      return 0;
    },
    (ids) => {
      const seen = new Set(ids.map((id) => signalHash("gmail.message/v1", id)));
      if (c.candidates.some((id) => !seen.has(id))) throw new Gap();
    },
  );
  if (scan.position) throw new Gap();
  const hit = hits[0];
  await before();
  if (!hit) return db.$transaction((tx) => checked(tx, c, f, high, false));
  const task = await db.assistantTask.findUnique({ where: { id: c.task_id } });
  if (task?.version !== c.task_version) throw new Stale();
  const n = await settle(
    task,
    "completed",
    "A new reply arrived in the Gmail thread you’re watching.",
    "gmail:" + hit.messageId,
    null,
    undefined,
    undefined,
    {
      id: c.account_id,
      receivedAt: hit.at,
      updatedAt: c.account_at,
      privateReceipt: (tx) => checked(tx, c, f, high, true),
    },
  );
  ensure(n === 1);
}

async function run(f: GmailFixture, c: Claim) {
  try {
    await perform(f, c);
  } catch (e) {
    // Never serialize provider exceptions or include opaque page tokens.
    const terminal =
      e instanceof Review ||
      e instanceof Stale ||
      [401, 403].includes(responseStatus(e) ?? 0) ||
      c.attempts >= 4;
    const delay = Math.max(
      e instanceof TemporaryReadFailure
        ? e.retryAfterMs
        : (retryAfterFromError(e) ?? 0),
      60000 * 2 ** (c.attempts - 1),
    );
    const review = terminal || !Number.isFinite(delay) || delay > 86400000;
    if (!active(f)) return;
    await db.$executeRaw`UPDATE gmail_subscriptions SET lease_until=NULL,reason=${review ? "review" : "retry"},
   phase=CASE WHEN ${review} THEN 'review' ELSE phase END, ready_at=clock_timestamp()+${review ? 0 : delay}*interval '1 millisecond'
   WHERE id=${c.id} AND version=${c.version} AND lease_until>clock_timestamp() AND phase=${c.phase}`;
  }
}
export async function sweepGmail() {
  const f = gmailFixture();
  if (!f || !active(f)) return 0;
  const claims = await claim(f);
  await Promise.all(claims.map((c) => run(f, c)));
  return claims.length;
}
