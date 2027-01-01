import "server-only";
import { db } from "@/server/db";
import { accountKey } from "@/server/agent/binding";
import type { AssistantTask } from "../../../generated/prisma";

type Status = { note: string; retry: boolean };
type Row = {
  id: string;
  binding: string;
  checked_at: Date | null;
  expiry: Date | null;
  reason: string | null;
  outcome: string | null;
  lag: number;
};

export async function mailStatus(
  userId: string,
  workspace: string | null,
  ids: string[],
) {
  const notes = new Map<string, Status>();
  if (!ids.length) return notes;
  const rows = await db.$queryRaw<
    Row[]
  >`SELECT t.id,t.scope->>'account' binding,m.checked_at,m.reason,c.outcome,c.observed_until expiry,
 greatest(0,floor(extract(epoch FROM now()-coalesce(m.checked_at,t."createdAt"))/60))::int lag
 FROM assistant_tasks t LEFT JOIN assistant_mail_cursor c ON c.binding=t.scope->>'account'
 LEFT JOIN assistant_mail_checks m ON m.id=t.id AND m.account_id=c.account_id AND m.task_version=t.version
 WHERE t.id=ANY(${ids.slice(0, 150)}::text[]) AND t.user_id=${userId} AND t.workspace IS NOT DISTINCT FROM ${workspace}::text
 AND t.kind='reply' AND t.state='waiting_for_event' AND NOT t.paused AND t."expiresAt">now()
 AND privacy_valid(t.user_id,t.workspace,t."createdAt")`;
  const binding = await accountKey(userId, "gmail").catch(() => null);
  for (const r of rows) {
    let note = "",
      retry = false;
    const age = r.checked_at
      ? " Last checked " + (r.lag ? r.lag + " min ago." : "just now.")
      : " No complete check yet.";
    if (!binding || binding !== r.binding)
      note = "Gmail connection changed. Start a new watch after reconnecting.";
    else if (process.env.HEDWIGS_GMAIL_RECONCILE !== "1")
      note =
        r.expiry && +r.expiry <= Date.now()
          ? "Gmail notifications expired. Replies may be missed."
          : "Using Gmail notifications only. Delayed replies may be missed.";
    else if (r.outcome === "review" || r.reason === "review") {
      note = "Reply checks stopped after repeated failures." + age;
      retry = true;
    } else if (
      r.outcome === "retry" ||
      r.reason === "provider" ||
      r.reason === "incomplete"
    )
      note = "Reply check delayed. I’ll retry automatically." + age;
    else if (r.expiry && +r.expiry <= Date.now())
      note = "Gmail notifications expired. Checking the thread directly." + age;
    else if (r.reason === "partial" || r.reason === "rebaseline" || r.lag > 35)
      note = "Catching up on this thread." + age;
    else
      note = r.checked_at ? age.trim() : "Waiting for the first reply check.";
    notes.set(r.id, { note, retry });
  }
  return notes;
}

// Re-arm only an exhausted watch on its current account. Do not change the
// permission, activeSince, evidence, provider breaker or other failed targets.
export async function retryWatch(t: AssistantTask) {
  if (
    t.kind !== "reply" ||
    t.paused ||
    t.state !== "waiting_for_event" ||
    process.env.HEDWIGS_GMAIL_RECONCILE !== "1"
  )
    return false;
  const binding = await accountKey(t.userId, "gmail").catch(() => null);
  if (!binding || binding !== (t.scope as Record<string, string>).account)
    return false;
  return db.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<
      { account_id: string }[]
    >`SELECT c.account_id FROM assistant_mail_cursor c
 JOIN corsair_accounts a ON c.account_id=a.id
 JOIN assistant_tasks t ON t.user_id=a.tenant_id AND t.scope->>'account'=c.binding
 LEFT JOIN assistant_mail_checks m ON m.id=t.id AND m.task_version=t.version AND m.account_id=c.account_id
 WHERE t.id=${t.id} AND t.user_id=${t.userId} AND t.version=${t.version} AND c.binding=${binding}
 AND t.workspace IS NOT DISTINCT FROM ${t.workspace}::text AND t."expiresAt">clock_timestamp() AND privacy_valid(t.user_id,t.workspace,t."createdAt")
 AND t.kind='reply' AND NOT t.paused AND t.state='waiting_for_event' AND c.binding=gmail_watch_key(a) AND c.outcome IS DISTINCT FROM 'checking'
 AND (c.outcome='review' OR m.reason='review') FOR UPDATE OF t,c`;
    if (!row) return false;
    await tx.assistantTask.update({
      where: { id: t.id },
      data: { version: { increment: 1 } },
    });
    await tx.$executeRaw`UPDATE assistant_mail_checks SET task_version=task_version+1,reason='changed',ready_at=now(),failures=0,position=0,batch=NULL WHERE id=${t.id} AND task_version=${t.version}`;
    await tx.$executeRaw`UPDATE assistant_mail_cursor SET failures=0,ready_at=now(),outcome='retry',version=version+1 WHERE account_id=${row.account_id}`;
    return true;
  });
}
