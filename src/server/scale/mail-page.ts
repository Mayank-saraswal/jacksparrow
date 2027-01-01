import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { getTenant } from "@/server/scale/tenant";
import { accountKey } from "@/server/agent/binding";
import { onReply } from "@/server/agent/goals";
import { possibleReplyHeaders } from "@/server/mail/gmail-reply";
import { parseAddress } from "@/lib/email";
import { boundedRead } from "./capacity";
import { draining } from "./intent";
import { TemporaryReadFailure } from "@/server/rate-limit";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,192}$/);
const hit = z.object({ id, threadId: id });
const page = z.object({
  messages: z.array(hit).max(10).default([]),
  nextPageToken: z.string().min(1).max(2048).optional(),
});
const detail = hit.extend({
  internalDate: z.string().regex(/^\d{13}$/),
  labelIds: z.array(z.string()).max(256),
  payload: z.object({
    headers: z
      .array(
        z.object({ name: z.string().max(128), value: z.string().max(2048) }),
      )
      .max(32),
  }),
});
type Cursor = {
  version: number;
  since_at: Date;
  until_at: Date;
  page: string | null;
  failures: number;
};

async function scopes(userId: string, binding: string) {
  return db.$queryRaw<
    { thread: string }[]
  >`SELECT DISTINCT scope->>'threadId' thread FROM assistant_tasks t
 WHERE kind='reply' AND user_id=${userId} AND state='waiting_for_event' AND NOT paused AND "expiresAt">now()
 AND scope->>'account'=${binding}
 AND (workspace IS NULL OR EXISTS(SELECT 1 FROM memberships m WHERE m.user_id=t.user_id AND m.org_id=t.workspace))
 ORDER BY thread LIMIT 101`;
}
// Only existing, unpaused, account-bound reply watches. The direct Gmail
// metadata endpoint supports a field mask and an abort signal (like readSent).
export async function reconcilePage(userId: string, accountId: string) {
  if (draining()) return "draining";
  const account = await db.corsairAccount.findFirst({
    where: { id: accountId, tenantId: userId, integration: { name: "gmail" } },
  });
  if (!account) return "revoked";
  const binding = await accountKey(userId, "gmail").catch(() => null);
  if (!binding) return "revoked";
  const allowed = await scopes(userId, binding);
  if (!allowed.length || allowed.length > 100) return "inactive";
  const [cursor] = await db.$queryRaw<
    Cursor[]
  >`INSERT INTO assistant_mail_cursor AS c
 (account_id,binding,since_at,until_at,ready_at,version)
 VALUES(${accountId},${binding},now()-interval '24 hours',now(),now()+interval '90 seconds',1)
 ON CONFLICT(account_id) DO UPDATE SET version=c.version+1,ready_at=now()+interval '90 seconds',
 binding=excluded.binding,
 since_at=CASE WHEN c.binding!=excluded.binding THEN excluded.since_at ELSE c.since_at END,
 until_at=CASE WHEN c.binding!=excluded.binding OR c.page IS NULL THEN now() ELSE c.until_at END,
 page=CASE WHEN c.binding!=excluded.binding THEN null ELSE c.page END,
 failures=CASE WHEN c.binding!=excluded.binding THEN 0 ELSE c.failures END
 WHERE (c.ready_at<=now() AND c.failures<6) OR c.binding!=excluded.binding RETURNING *`;
  if (!cursor) return "held";
  const signal = AbortSignal.timeout(45000);
  async function current(thread?: string) {
    signal.throwIfAborted();
    const [valid] = await db.$queryRaw<
      unknown[]
    >`SELECT 1 FROM assistant_mail_cursor WHERE account_id=${accountId} AND version=${cursor!.version}
 AND binding=${binding} AND ready_at>clock_timestamp()`;
    if (!valid || draining() || (await accountKey(userId, "gmail")) !== binding)
      throw Error("Revoked");
    const active = await scopes(userId, binding);
    if (
      !active.length ||
      active.length > 100 ||
      (thread && !active.some((r) => r.thread === thread))
    )
      throw Error("Inactive");
  }
  try {
    let calls = 0;
    const token = await getTenant(userId).gmail.keys.get_access_token();
    const read = async (
      path: string,
      params: URLSearchParams,
      thread?: string,
    ) =>
      boundedRead(
        { userId, workspace: null },
        "gmail",
        accountId + ":" + cursor.version,
        async (attempt) => {
          const response = await fetch(
            "https://gmail.googleapis.com/gmail/v1/users/me/messages" +
              path +
              "?" +
              params.toString(),
            {
              method: "GET",
              headers: { Authorization: "Bearer " + token },
              redirect: "error",
              cache: "no-store",
              signal: attempt,
            },
          );
          if (!response.ok)
            throw Object.assign(Error("Gmail unavailable"), {
              status: response.status,
              headers: { "retry-after": response.headers.get("retry-after") },
            });
          return response.json() as Promise<unknown>;
        },
        {
          signal,
          account: userId,
          before: async () => {
            await current(thread);
            if (!token || ++calls > 11) throw Error("Unavailable");
          },
        },
      );
    const start = Math.floor(cursor.since_at.getTime() / 1000),
      end = Math.ceil(cursor.until_at.getTime() / 1000);
    const listing = page.parse(
      await read(
        "",
        new URLSearchParams({
          q: "after:" + start + " before:" + end,
          labelIds: "INBOX",
          maxResults: "10",
          fields: "messages(id,threadId),nextPageToken",
          ...(cursor.page && { pageToken: cursor.page }),
        }),
      ),
    );
    if (listing.nextPageToken === cursor.page) throw Error("No progress");
    const seen = new Set<string>();
    for (const message of listing.messages) {
      if (
        seen.has(message.id) ||
        !allowed.some((x) => x.thread === message.threadId)
      )
        continue;
      seen.add(message.id);
      const fields = new URLSearchParams({
        format: "metadata",
        fields: "id,threadId,labelIds,internalDate,payload/headers",
      });
      for (const h of ["From", "Auto-Submitted", "Content-Type"])
        fields.append("metadataHeaders", h);
      const m = detail.parse(
        await read("/" + message.id, fields, message.threadId),
      );
      if (m.id !== message.id || m.threadId !== message.threadId)
        throw Error("Mismatched message");
      const at = new Date(Number(m.internalDate));
      if (
        at < cursor.since_at ||
        at > cursor.until_at ||
        !possibleReplyHeaders(m.payload.headers)
      )
        continue;
      const from = m.payload.headers.find(
        (h) => h.name.toLowerCase() === "from",
      );
      if (
        !from ||
        m.payload.headers.some(
          (h) =>
            h.name.toLowerCase() === "content-type" &&
            /^multipart\/alternative/i.test(h.value),
        )
      )
        continue;
      await current(m.threadId);
      await onReply({
        accountId,
        userId,
        threadId: m.threadId,
        messageId: m.id,
        sender: parseAddress(from.value).email.toLowerCase(),
        at,
        labels: m.labelIds,
      });
    }
    const next = listing.nextPageToken ?? null;
    const saved =
      await db.$executeRaw`UPDATE assistant_mail_cursor SET page=${next},failures=0,outcome='checked',
 since_at=CASE WHEN ${next}::text IS NULL THEN until_at-interval '2 minutes' ELSE since_at END, ready_at=now()+interval '4 minutes'
 WHERE account_id=${accountId} AND binding=${binding} AND version=${cursor.version} AND ready_at>clock_timestamp()`;
    return saved ? (next ? "more" : "checked") : "stale";
  } catch (e) {
    const delay = Math.max(
      e instanceof TemporaryReadFailure ? e.retryAfterMs : 0,
      60000 * 2 ** cursor.failures + Math.floor(Math.random() * 10000),
    );
    // Restart the same interval on invalid pagination. Never advance on failure.
    const reset = (e as { status?: number })?.status === 400;
    await db.$executeRaw`UPDATE assistant_mail_cursor SET failures=failures+1,
 outcome=CASE WHEN failures>=5 THEN 'review' ELSE 'retry' END, page=CASE WHEN ${reset} THEN NULL ELSE page END,
 ready_at=now()+make_interval(secs=>${delay}::int/1000.0)
 WHERE account_id=${accountId} AND version=${cursor.version} AND ready_at>clock_timestamp()`;
    return "retry";
  }
}
export async function duePages() {
  const rows = await db.$queryRaw<
    { account: string; owner: string }[]
  >`SELECT a.id account,a.tenant_id owner FROM corsair_accounts a
 JOIN corsair_integrations i ON i.id=a.integration_id AND i.name='gmail'
 LEFT JOIN assistant_mail_cursor c ON c.account_id=a.id
 WHERE (c.ready_at IS NULL OR c.ready_at<=now()) AND coalesce(c.failures,0)<6
 AND EXISTS(SELECT 1 FROM assistant_tasks t WHERE t.user_id=a.tenant_id AND kind='reply' AND state='waiting_for_event' AND NOT paused AND "expiresAt">now())
 ORDER BY c.ready_at NULLS FIRST,a.id LIMIT 4`;
  return Promise.all(
    rows.map(async (r) => {
      const outcome = await reconcilePage(r.owner, r.account);
      if (outcome === "inactive" || outcome === "revoked") {
        // Disconnected accounts must not monopolize the first page.
        await db.$executeRaw`INSERT INTO assistant_mail_cursor AS c(account_id,binding,since_at,until_at,ready_at,outcome)
       SELECT id,'',now(),now(),now()+interval '15 minutes',${outcome} FROM corsair_accounts WHERE id=${r.account} AND tenant_id=${r.owner}
       ON CONFLICT(account_id) DO UPDATE SET ready_at=excluded.ready_at,outcome=excluded.outcome WHERE c.ready_at<=now()`;
      }
      return outcome;
    }),
  );
}
