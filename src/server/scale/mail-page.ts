import "server-only";
import { Prisma } from "../../../generated/prisma";
import { db } from "@/server/db";
import { getTenant } from "./tenant";
import { accountKey } from "@/server/agent/binding";
import { onReply } from "@/server/agent/goals";
import { boundedRead, Congested } from "./capacity";
import { draining } from "./intent";
import { TemporaryReadFailure } from "@/server/rate-limit";
import {
  historyId,
  changes,
  Inactive,
  Gap,
  inspectThread,
  readJson,
  type Target,
  type Reader,
} from "./mail-reader";

type Claim = {
  version: number;
  failures: number;
  history_id: string | null;
  history_page: string | null;
  history_pages: number;
  history_at: Date | null;
  observed_until: Date | null;
};
const eligible = Prisma.sql`NOT EXISTS (SELECT FROM gmail_subscriptions g WHERE g.task_id=t.id AND g.task_version=t.version)
 AND t.kind='reply' AND t.state='waiting_for_event' AND NOT t.paused
 AND t."expiresAt">clock_timestamp() AND privacy_valid(t.user_id,t.workspace,t."createdAt")
 AND NOT EXISTS (SELECT FROM assistant_mail_checks closed WHERE closed.id=t.id AND closed.task_version=t.version AND closed.failures>=6)
 AND t.scope->>'threadId' ~ '^[A-Za-z0-9_-]{1,160}$'
 AND (t.conversation_id IS NULL OR EXISTS(SELECT FROM chat_conversations r
 WHERE r.id=t.conversation_id AND r.user_id=t.user_id AND r.workspace IS NOT DISTINCT FROM t.workspace
 AND r.id NOT LIKE 'bot-%'))`;
const retry = (attempt: number, e: unknown) =>
  Math.min(
    86400000,
    Math.max(
      e instanceof TemporaryReadFailure ? e.retryAfterMs : 0,
      60000 * 2 ** Math.min(attempt, 5) + Math.floor(Math.random() * 10000),
    ),
  );
const failed = (e: unknown) =>
  e instanceof TemporaryReadFailure ? "provider" : "incomplete";

// A renewal confirms future hints. Never replace an earlier unconsumed cursor
// with a newer high-water mark and never bind an old response to a new grant.
export async function observeWatch(
  user: string,
  grant: string,
  history: unknown,
  expires: unknown,
) {
  if (
    user.startsWith("org:") ||
    !historyId.safeParse(history).success ||
    typeof expires !== "string" ||
    !/^\d{13}$/.test(expires) ||
    Number(expires) <= Date.now()
  )
    return false;
  const binding = await accountKey(user, "gmail").catch(() => null);
  if (!binding) return false;
  return (
    (await db.$executeRaw`INSERT INTO assistant_mail_cursor AS c
 (account_id,binding,since_at,until_at,history_id,observed_until,subscription)
 SELECT a.id,${binding},now(),now(),${String(history)},${new Date(Number(expires))},1 FROM corsair_accounts a
 JOIN corsair_integrations i ON a.integration_id=i.id WHERE a.tenant_id=${user} AND i.name='gmail'
 AND privacy_open(a.tenant_id) AND encode(intent_grant(a.tenant_id,NULL,'gmail'),'hex')=${grant}
 ON CONFLICT(account_id) DO UPDATE SET subscription=c.subscription+1,
 observed_until=excluded.observed_until,
 history_id=CASE WHEN c.binding=excluded.binding THEN coalesce(c.history_id,excluded.history_id) ELSE excluded.history_id END,
 history_page=CASE WHEN c.binding=excluded.binding THEN c.history_page END,
 history_at=CASE WHEN c.binding=excluded.binding THEN c.history_at END,
 history_pages=CASE WHEN c.binding=excluded.binding THEN c.history_pages ELSE 0 END,
 binding=excluded.binding,version=c.version+1,
 failures=CASE WHEN c.binding=excluded.binding THEN c.failures ELSE 0 END,
 ready_at=CASE WHEN c.binding<>excluded.binding OR c.outcome='checking' THEN now() ELSE c.ready_at END,
 outcome=CASE WHEN c.outcome='checking' OR c.binding<>excluded.binding THEN 'renewed' ELSE c.outcome END
 WHERE c.binding<>excluded.binding OR c.observed_until IS NULL OR c.observed_until<excluded.observed_until`) ===
    1
  );
}

export async function reconcilePage(userId: string, accountId: string) {
  if (draining()) return "draining";
  const account = await db.corsairAccount.findFirst({
    where: { id: accountId, tenantId: userId, integration: { name: "gmail" } },
    select: { updatedAt: true },
  });
  const binding =
    account && (await accountKey(userId, "gmail").catch(() => null));
  if (!binding || !account) return "revoked";
  const active = Prisma.sql`t.user_id=${userId} AND t.scope->>'account'=${binding} AND ${eligible}`;
  const [any] = await db.$queryRaw<
    unknown[]
  >`SELECT 1 FROM assistant_tasks t WHERE ${active} LIMIT 1`;
  if (!any) return "inactive";
  const [cursor] = await db.$queryRaw<
    Claim[]
  >`INSERT INTO assistant_mail_cursor AS c
 (account_id,binding,since_at,until_at,ready_at,last_visit,outcome,version)
 VALUES(${accountId},${binding},now(),now(),now()+interval '90 seconds',now(),'checking',1)
 ON CONFLICT(account_id) DO UPDATE SET version=c.version+1,last_visit=now(),ready_at=now()+interval '90 seconds',
 binding=excluded.binding,outcome='checking',page=NULL,
 history_id=CASE WHEN c.binding=excluded.binding THEN c.history_id END,
 history_page=CASE WHEN c.binding=excluded.binding THEN c.history_page END,
 history_at=CASE WHEN c.binding=excluded.binding THEN c.history_at END,
 observed_until=CASE WHEN c.binding=excluded.binding THEN c.observed_until END,
 history_pages=CASE WHEN c.binding=excluded.binding THEN c.history_pages ELSE 0 END,
 failures=CASE WHEN c.binding<>excluded.binding THEN 0 WHEN c.outcome='checking' THEN c.failures+1 ELSE c.failures END
 WHERE (c.ready_at<=now() AND c.failures<6) OR c.binding<>excluded.binding RETURNING *`;
  if (!cursor) return "held";
  const lease = Prisma.sql`c.account_id=${accountId} AND c.binding=${binding} AND c.version=${cursor.version}
 AND c.outcome='checking' AND c.ready_at>clock_timestamp()`;
  const authorized = Prisma.sql`EXISTS(SELECT FROM corsair_accounts a WHERE a.id=${accountId} AND a.tenant_id=${userId}
 AND date_trunc('milliseconds',a.updated_at)=${account.updatedAt} AND privacy_open(a.tenant_id))`;
  if (cursor.failures >= 6) {
    await db.$executeRaw`UPDATE assistant_mail_cursor c SET outcome='review' WHERE ${lease}`;
    return "review";
  }
  const signal = AbortSignal.timeout(45000);
  const target = (task?: Target) =>
    task
      ? Prisma.sql`AND t.id=${task.id} AND t.version=${task.version} AND t.scope->>'threadId'=${task.thread}`
      : Prisma.empty;
  async function current(task?: Target) {
    signal.throwIfAborted();
    if (
      draining() ||
      (await accountKey(userId, "gmail").catch(() => null)) !== binding
    )
      throw new Inactive();
    const [row] = await db.$queryRaw<
      unknown[]
    >`SELECT 1 FROM assistant_mail_cursor c WHERE ${lease} AND ${authorized}
 AND EXISTS(SELECT FROM assistant_tasks t WHERE ${active} ${target(task)})`;
    if (!row) throw new Inactive();
  }
  let remaining = 11,
    more = false,
    gap = false,
    historyFresh = false;
  try {
    let token: string | undefined;
    const reader =
      (task?: Target): Reader =>
      (path, params) =>
        boundedRead(
          { userId, workspace: null },
          "gmail",
          accountId + ":" + cursor.version,
          async (attempt) =>
            readJson(
              await fetch(
                "https://gmail.googleapis.com/gmail/v1/users/me/" +
                  path +
                  "?" +
                  params.toString(),
                {
                  headers: { Authorization: "Bearer " + token },
                  redirect: "error",
                  cache: "no-store",
                  signal: attempt,
                },
              ),
            ),
          {
            account: userId,
            signal,
            before: async () => {
              await current(task);
              if (!token) {
                token =
                  (await getTenant(userId).gmail.keys.get_access_token()) ??
                  undefined;
                await current(task);
              }
              if (!token || --remaining < 0) throw new Gap();
            },
          },
        );
    // History is only a hint. Advance together with durable, matching, dirty
    // targets. Initial, overdue and unfinished watches get a targeted pass too.
    const start = cursor.history_id;
    if (start && cursor.observed_until && cursor.observed_until <= new Date()) {
      await db.$executeRaw`UPDATE assistant_mail_checks m SET ready_at=least(m.ready_at,now()),reason='rebaseline'
 FROM assistant_mail_cursor c WHERE m.account_id=c.account_id AND ${lease} AND m.failures=0
 AND (m.checked_at IS NULL OR m.checked_at<c.observed_until)`;
      gap = true;
    }
    if (start && cursor.observed_until && cursor.observed_until > new Date()) {
      const params = new URLSearchParams({
        startHistoryId: start,
        maxResults: "100",
        fields:
          "history(messagesAdded(message(threadId)),labelsAdded(message(threadId))),nextPageToken,historyId",
        ...(cursor.history_page ? { pageToken: cursor.history_page } : {}),
      });
      params.append("historyTypes", "messageAdded");
      params.append("historyTypes", "labelAdded");
      try {
        const delta = changes.parse(await reader()("history", params));
        const next = delta.nextPageToken ?? null;
        if (
          (next &&
            (next === cursor.history_page || cursor.history_pages >= 11)) ||
          BigInt(delta.historyId) < BigInt(start)
        )
          throw new Gap();
        const ids = [
          ...new Set(
            delta.history.flatMap((h) =>
              [...(h.messagesAdded ?? []), ...(h.labelsAdded ?? [])].map(
                (x) => x.message.threadId,
              ),
            ),
          ),
        ];
        await current();
        await db.$transaction(async (tx) => {
          if (
            !(await tx.$executeRaw`UPDATE assistant_mail_cursor c SET history_page=${next},
 history_pages=CASE WHEN ${next}::text IS NULL THEN 0 ELSE history_pages+1 END,
 history_id=${next ? start : delta.historyId},history_at=CASE WHEN ${next}::text IS NULL THEN clock_timestamp() ELSE history_at END
 WHERE ${lease} AND ${authorized}`)
          )
            throw new Inactive();
          if (ids.length)
            await tx.$executeRaw`UPDATE assistant_mail_checks m SET ready_at=least(m.ready_at,now()),reason='changed'
 FROM assistant_tasks t WHERE m.id=t.id AND m.task_version=t.version AND m.account_id=${accountId}
 AND m.failures=0 AND ${active} AND t.scope->>'threadId'=ANY(${ids}::text[])`;
        });
        more = !!next;
        historyFresh = !next;
      } catch (e) {
        if (
          e instanceof TemporaryReadFailure ||
          e instanceof Inactive ||
          signal.aborted
        )
          throw e;
        const status = (e as { status?: number }).status;
        if (status !== 404 && status !== 400 && !(e instanceof Gap)) throw e;
        // Expired history or a looping token. Keep the existing scope and rebuild
        // only watched threads. No mailbox-wide listing or permission expansion.
        await db.$transaction(async (tx) => {
          if (
            !(await tx.$executeRaw`UPDATE assistant_mail_cursor c SET history_id=NULL,history_page=NULL,history_at=NULL,history_pages=0
 WHERE ${lease} AND ${authorized}`)
          )
            throw new Inactive();
          await tx.$executeRaw`UPDATE assistant_mail_checks SET ready_at=least(ready_at,now()),reason='rebaseline'
 WHERE account_id=${accountId} AND failures=0`;
        });
        gap = true;
      }
    }
    const targets = await db.$queryRaw<
      Target[]
    >`SELECT t.id,t.version,t.scope->>'threadId' thread,
 greatest(t."createdAt",CASE WHEN t.scope->>'activeSince' ~ '^[0-9]{13}$' THEN to_timestamp((t.scope->>'activeSince')::double precision/1000) END) since,
 coalesce(m.position,0) position,m.batch,coalesce(m.failures,0) failures
 FROM assistant_tasks t LEFT JOIN assistant_mail_checks m ON t.id=m.id AND m.account_id=${accountId} AND m.task_version=t.version
 WHERE ${active} AND (m.id IS NULL OR (m.ready_at<=now() AND m.failures<6))
 ORDER BY coalesce(m.ready_at,t."createdAt"),t.id LIMIT 11`;
    let attempted = 0;
    for (const t of targets) {
      if (remaining < 2 || attempted >= 10 || signal.aborted) {
        more = true;
        break;
      }
      attempted++;
      let position = 0,
        batch: string | null = null,
        reason: string | null = null,
        failures = 0,
        delay = historyFresh ? 1800000 : 240000;
      let failure: unknown;
      try {
        const progress = await inspectThread(
          t,
          reader(t),
          Math.min(4, remaining - 1),
          async (hit) => {
            await current(t);
            return onReply({
              userId,
              accountId,
              threadId: t.thread,
              cursor: { binding, version: cursor.version },
              ...hit,
            });
          },
        );
        position = progress.position;
        batch = progress.batch;
        if (position) {
          reason = "partial";
          delay = 0;
          more = true;
        }
      } catch (e) {
        if (e instanceof Inactive) continue;
        if (e instanceof Congested) throw e;
        failures = t.failures + 1;
        delay = retry(t.failures, e);
        reason = failures >= 6 ? "review" : failed(e);
        failure = e;
        position = t.position;
        batch = t.batch;
      }
      await db.$executeRaw`INSERT INTO assistant_mail_checks AS m(id,account_id,task_version,ready_at,checked_at,reason,failures,position,batch)
 SELECT t.id,${accountId},t.version,clock_timestamp()+make_interval(secs=>${delay}::int/1000.0),
 CASE WHEN ${reason}::text IS NULL THEN now() END,${reason},${failures},${position},${batch}
 FROM assistant_tasks t,assistant_mail_cursor c WHERE ${lease} AND ${authorized} AND ${active} ${target(t)}
 ON CONFLICT(id) DO UPDATE SET task_version=excluded.task_version,account_id=excluded.account_id,
 checked_at=coalesce(excluded.checked_at,CASE WHEN m.task_version=excluded.task_version THEN m.checked_at END),
 ready_at=excluded.ready_at,reason=excluded.reason,failures=excluded.failures,position=excluded.position,batch=excluded.batch`;
      if (failure instanceof TemporaryReadFailure) throw failure;
      if (failure) gap = true;
    }
    const outcome = more ? "more" : gap ? "partial" : "checked";
    const n =
      await db.$executeRaw`UPDATE assistant_mail_cursor c SET failures=0,outcome=${outcome},
 since_at=CASE WHEN ${outcome}='checked' THEN now() ELSE since_at END,until_at=now(),
 ready_at=CASE WHEN ${more} THEN now() ELSE now()+interval '4 minutes' END WHERE ${lease} AND ${authorized}`;
    return n ? outcome : "stale";
  } catch (e) {
    const revoked = e instanceof Inactive,
      failures = cursor.failures + (revoked || e instanceof Congested ? 0 : 1);
    const outcome = revoked ? "stale" : failures >= 6 ? "review" : "retry";
    const delay = retry(cursor.failures, e);
    const n =
      await db.$executeRaw`UPDATE assistant_mail_cursor c SET failures=${failures},outcome=${outcome},
 ready_at=clock_timestamp()+make_interval(secs=>${delay}::int/1000.0) WHERE ${lease}`;
    return n ? outcome : "stale";
  }
}

// At most four in flight. Oldest visits go first even if a large tenant
// always has more pages. Spare waves catch up without an extra scheduler.
export async function duePages() {
  const results: string[] = [];
  await db.$executeRaw`UPDATE assistant_mail_cursor SET outcome='review'
 WHERE account_id IN (SELECT account_id FROM assistant_mail_cursor WHERE outcome='checking' AND failures>=6 AND ready_at<=now()
 LIMIT 100 FOR UPDATE SKIP LOCKED)`;
  for (let wave = 0; wave < 3 && !draining(); wave++) {
    const rows = await db.$queryRaw<
      { account: string; owner: string }[]
    >`SELECT a.id account,a.tenant_id owner
 FROM corsair_accounts a JOIN corsair_integrations i ON i.id=a.integration_id AND i.name='gmail'
 LEFT JOIN assistant_mail_cursor c ON c.account_id=a.id
 WHERE (c.ready_at IS NULL OR c.ready_at<=now()) AND (coalesce(c.failures,0)<6 OR c.binding<>gmail_watch_key(a))
 AND EXISTS(SELECT FROM assistant_tasks t WHERE t.user_id=a.tenant_id AND t.scope->>'account'=gmail_watch_key(a) AND ${eligible})
 ORDER BY coalesce(c.last_visit,a.created_at),a.id LIMIT 4`;
    if (!rows.length) break;
    const done = await Promise.all(
      rows.map(async (r) => {
        const outcome = await reconcilePage(r.owner, r.account);
        if (outcome === "inactive" || outcome === "revoked") {
          await db.$executeRaw`INSERT INTO assistant_mail_cursor AS c(account_id,binding,since_at,until_at,ready_at,outcome,last_visit)
 SELECT id,'',now(),now(),now()+interval '15 minutes',${outcome},now() FROM corsair_accounts WHERE id=${r.account} AND tenant_id=${r.owner}
 ON CONFLICT(account_id) DO UPDATE SET ready_at=excluded.ready_at,last_visit=now(),outcome=excluded.outcome WHERE c.ready_at<=now()`;
        }
        return outcome;
      }),
    );
    results.push(...done);
  }
  return results;
}
