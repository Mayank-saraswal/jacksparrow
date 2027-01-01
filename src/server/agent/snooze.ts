import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/server/db";
import { providerEpoch } from "@/server/privacy/derived";
import {
  adapter,
  connector,
  currentScope,
  providerFetch,
  DispatchBlocked,
} from "@/server/scale/scope";
import { getTenant } from "@/server/scale/tenant";
import { draining, hash } from "@/server/scale/intent";
import { inngest } from "@/inngest/client";
import { actionBinding } from "./binding";
import { readJson } from "@/server/scale/mail-reader";
import { confirmed as approved } from "./approval-proof";
import { sameEffect } from "./effects";
import type { Prisma } from "../../../generated/prisma";

type Tx = Prisma.TransactionClient;
const eventSchema = z.strictObject({
  snoozeId: z.string().min(1),
  userId: z.string().min(1),
  revision: z.string().uuid(),
  due: z.string().datetime(),
});
type Hint = z.infer<typeof eventSchema>;
type Input = { threadId: string; snoozeUntil: string };
type Approval = {
  actionId: string;
  binding: string;
  deadline: Date;
  current?: () => Promise<boolean>;
};
type Revision = {
  revision: string;
  snooze_id: string;
  workspace: string | null;
  origin: string | null;
  user_id: string;
  thread_id: string;
  due: Date;
  archive_sent: Date | null;
  restore_sent: Date | null;
  archived_at: Date | null;
  restored_at: Date | null;
  op: "archive" | "restore" | "wake";
  grant_stamp: string;
  intent: string;
  fence: string;
  status: string;
  checks: number;
  check_at: Date | null;
};
const unavailable =
  "Snooze changed or access unavailable. Check Gmail before trying again.";
const stale = () => new DispatchBlocked(unavailable);
const clock = () => new Date();
const nextCheck = () => new Date(Date.now() + 120000);
const hint = (r: Revision): Hint => ({
  snoozeId: r.snooze_id,
  userId: r.user_id,
  due: r.due.toISOString(),
  revision: r.revision,
});
const digest = (
  user: string,
  id: string,
  thread: string,
  due: Date,
  workspace: string | null,
  grant: string,
  origin: string | null,
) =>
  hash(
    "snooze/v1",
    user,
    id,
    thread,
    due.toISOString(),
    workspace,
    grant,
    origin,
  );

async function load(tx: Tx, id: string) {
  const [r] = await tx.$queryRaw<
    Revision[]
  >`SELECT m.*,s.user_id,s.thread_id,s.status FROM mail_snooze m
 JOIN snoozed_threads s ON m.snooze_id=s.id AND s.snooze_until=m.due
 WHERE m.revision=${id}::uuid AND NOT m.retired`;
  return r;
}
// The grant includes both the connector revision and current membership.
// The snooze FK cascades on owner deletion. A recreated account cannot adopt it.
async function stamp(
  userId: string,
  workspace: string | null,
  expected?: string,
) {
  const binding = await actionBinding(userId, "snooze_thread", {}, workspace);
  if (!binding.startsWith("gmail · ") || (expected && expected !== binding))
    throw stale();
  const grant = await providerEpoch(userId, "gmail", workspace);
  if (!grant) throw stale();
  return hash(grant, binding);
}
async function authorize(r: Revision, approval?: Approval) {
  const { user_id: u, workspace: w, grant_stamp: g } = r;
  if (
    (await stamp(u, w, approval?.binding)) !== g ||
    r.intent !== digest(u, r.snooze_id, r.thread_id, r.due, w, g, r.origin)
  )
    throw stale();
  if (r.origin) {
    const ok = await db.$transaction(async (tx) => {
      const a = await tx.pendingAction.findFirst({
        where: { id: r.origin!, kind: "snooze_thread", userId: u },
      });
      if (!a?.taskId) return false;
      const task = await tx.assistantTask.findFirst({
        where: {
          id: a.taskId,
          userId: u,
          workspace: w,
          kind: "approval",
          paused: false,
        },
      });
      if (!task) return false;
      if (task.conversationId !== a.conversationId) return false;
      if (r.op === "archive" && !r.archived_at) {
        if (
          task.state !== "verifying" ||
          (approval &&
            (task.attempts !== 1 ||
              task.version !== currentScope()?.version)) ||
          !(await approved(tx, a, {
            ...task,
            version: task.version - task.attempts,
            state: "queued",
            attempts: 0,
          }))
        )
          return false;
      } else if (task.state !== "completed") return false;
      return (
        (r.op === "archive" && !r.archived_at
          ? a.status === "executing" && !!a.expiresAt && a.expiresAt > clock()
          : a.status === "executed") && (await sameEffect(tx, a, w))
      );
    });
    if (!ok) throw stale();
  }
  if (
    approval &&
    (approval.actionId !== r.origin ||
      (approval.current && !(await approval.current())) ||
      approval.deadline <= clock())
  )
    throw stale();
}
async function active(r: Revision, approval?: Approval) {
  await authorize(r, approval);
  const current = await load(db, r.revision);
  if (!current) throw stale();
  if (
    current.fence !== r.fence ||
    current.intent !== r.intent ||
    current.user_id !== r.user_id ||
    current.thread_id !== r.thread_id ||
    current.status !== r.status ||
    current.op !== r.op ||
    current.restored_at ||
    (r.op === "archive" && current.archived_at)
  )
    throw stale();
  await currentScope()?.check?.();
}

const labels = z.object({
  nextPageToken: z.never().optional(),
  id: z.string(),
  messages: z
    .array(
      z.object({
        id: z.string().min(1),
        threadId: z.string(),
        labelIds: z.array(z.string().min(1)).max(2048),
      }),
    )
    .min(1)
    .max(500),
});
function confirmed(r: Revision, body: unknown) {
  const parsed = labels.safeParse(body).data;
  return (
    parsed?.id === r.thread_id &&
    new Set(parsed.messages.map((m) => m.id)).size === parsed.messages.length &&
    parsed.messages.every(
      (m) =>
        m.threadId === r.thread_id &&
        new Set(m.labelIds).size === m.labelIds.length &&
        !m.labelIds.includes("TRASH") &&
        !m.labelIds.includes("SPAM") &&
        (r.op === "archive"
          ? !m.labelIds.includes("INBOX")
          : m.labelIds.includes("INBOX") &&
            (r.op !== "wake" || m.labelIds.includes("UNREAD"))),
    )
  );
}

// Use the tenant credential inside the admitted request only. A write has
// exactly one HTTP attempt, including on 429 or transport failure. The SDK
// may retry a mutation internally and cache incomplete thread projections.
async function attempt(r: Revision, write: boolean, approval?: Approval) {
  if (draining()) throw stale();
  if (!write && !(r.op === "archive" ? r.archive_sent : r.restore_sent))
    throw stale();
  const guard = () => active(r, approval);
  await guard();
  const token = await getTenant(r.user_id).gmail.keys.get_access_token();
  if (!token) throw stale();
  const url =
    "https://gmail.googleapis.com/gmail/v1/users/me/threads/" +
    encodeURIComponent(r.thread_id);
  const signal = AbortSignal.timeout(9000);
  const payload =
    r.op === "archive"
      ? { removeLabelIds: ["INBOX"] }
      : { addLabelIds: r.op === "wake" ? ["INBOX", "UNREAD"] : ["INBOX"] };
  if (write) {
    try {
      await connector(
        "gmail",
        "write",
        async (s) => {
          signal.throwIfAborted();
          if (r.op === "archive" && r.due <= clock()) throw stale();
          // Persist the one-way barrier *after* admission. Recovery may only
          // read a dispatched change. Never arm a wake on a guessed archive.
          const archive = r.op === "archive";
          const sealed = await db.$executeRaw`UPDATE mail_snooze m SET
            archive_sent=CASE WHEN ${archive} THEN ${clock()} ELSE archive_sent END,
            restore_sent=CASE WHEN ${!archive} THEN ${clock()} ELSE restore_sent END
            FROM snoozed_threads t WHERE m.snooze_id=t.id AND t.user_id=${r.user_id}
             AND t.thread_id=${r.thread_id} AND t.status=${r.status} AND t.snooze_until=m.due
             AND m.revision=${r.revision}::uuid AND NOT m.retired AND m.op=${r.op}
             AND m.fence=${r.fence}::uuid AND privacy_open(t.user_id)
             AND (CASE WHEN ${archive} THEN m.archive_sent ELSE m.restore_sent END) IS NULL`;
          if (sealed !== 1 || draining()) throw stale();
          await guard();
          if (draining() || (r.op === "archive" && r.due <= clock())) throw stale();
          const res = await providerFetch(url + "/modify", {
            method: "POST",
            body: JSON.stringify(payload),
            headers: {
              Authorization: "Bearer " + token,
              "Content-Type": "application/json",
            },
            redirect: "error",
            cache: "no-store",
            signal: AbortSignal.any([signal, s]),
          });
          await res.body?.cancel();
          if (!res.ok)
            throw Object.assign(Error("Modify failed"), { status: res.status });
        },
        guard,
      );
    } catch (error) {
      if (error instanceof DispatchBlocked) throw error;
      // No attribution claim based on a transport result. Only the state
      // observed at the original account can resolve a lost response.
    }
  }
  return connector(
    "gmail",
    "verify",
    async (s) => {
      const res = await providerFetch(
        url + "?format=minimal&fields=id,messages(id,threadId,labelIds)",
        {
          method: "GET",
          headers: { Authorization: "Bearer " + token },
          redirect: "error",
          cache: "no-store",
          signal: AbortSignal.any([signal, s]),
        },
      );
      if (!res.ok)
        throw Object.assign(Error("Cannot verify thread"), {
          status: res.status,
        });
      return confirmed(r, await readJson(res));
    },
    guard,
  );
}

async function settle(r: Revision, write: boolean, approval?: Approval) {
  let verified = false;
  try {
    verified = await adapter(
      { userId: r.user_id, workspace: r.workspace },
      "snooze:" + r.revision,
      () => attempt(r, write, approval),
    );
    if (verified) await active(r, approval);
  } catch {
    verified = false;
  }
  const now = clock();
  const archive = r.op === "archive";
  const status = !verified
    ? "uncertain"
    : archive
      ? "snoozed"
      : r.op === "wake"
        ? "woken"
        : "canceled";
  const next =
    !verified && archive && r.origin
      ? null
      : verified
        ? archive
          ? r.due
          : null
        : r.checks < 3
          ? nextCheck()
          : null;
  const saved = await db.$transaction(async (tx) => {
    const changed = await tx.snoozedThread.updateMany({
      where: {
        id: r.snooze_id,
        userId: r.user_id,
        threadId: r.thread_id,
        snoozeUntil: r.due,
        status: r.status,
      },
      data: { status, ...(status === "woken" && { wokenAt: now }) },
    });
    if (!changed.count) return false;
    const n = await tx.$executeRaw`UPDATE mail_snooze SET check_at=${next},
    checks=CASE WHEN ${verified} THEN 0 ELSE checks END,
    archived_at=CASE WHEN ${verified && archive} THEN ${now} ELSE archived_at END,
    restored_at=CASE WHEN ${verified && !archive} THEN ${now} ELSE restored_at END
    WHERE revision=${r.revision}::uuid AND NOT retired AND fence=${r.fence}::uuid AND op=${r.op}
    AND restored_at IS NULL AND (op<>'archive' OR archived_at IS NULL)`;
    if (n !== 1) throw stale();
    return true;
  });
  return saved && verified;
}

export async function scheduleSnooze(
  userId: string,
  input: Input,
  approval?: Approval,
  workspace = currentScope()?.workspace ?? null,
) {
  const { threadId } = input;
  const due = new Date(input.snoozeUntil);
  if (
    !/^[A-Za-z0-9_-]{1,192}$/.test(threadId) ||
    !Number.isFinite(due.getTime()) ||
    due <= clock()
  )
    throw stale();
  if (draining()) throw stale();
  const grant = await stamp(userId, workspace, approval?.binding);
  const revision = randomUUID(),
    origin = approval?.actionId ?? null;
  const created = await db.$transaction(async (tx) => {
    await tx.user.upsert({
      where: { id: userId },
      create: { id: userId },
      update: {},
    });
    const row = await tx.snoozedThread.upsert({
      where: { userId_threadId: { userId, threadId } },
      update: {},
      create: {
        userId,
        threadId,
        corsairEntityId: threadId,
        snoozeUntil: due,
        status: "archiving",
      },
    });
    const [s] = await tx.$queryRaw<
      { status: string }[]
    >`SELECT status FROM snoozed_threads WHERE id=${row.id} FOR UPDATE`;
    const [old] = await tx.$queryRaw<
      Revision[]
    >`SELECT * FROM mail_snooze WHERE snooze_id=${row.id} AND NOT retired`;
    const intent = digest(
      userId,
      row.id,
      threadId,
      due,
      workspace,
      grant,
      origin,
    );
    if (
      old?.intent === intent &&
      old.archived_at &&
      s?.status === "snoozed"
    )
      return { id: row.id, revision: old.revision, replay: true };
    if (
      !s ||
      (old
        ? !["snoozed", "woken", "canceled"].includes(s.status) ||
          old.workspace !== workspace ||
          old.grant_stamp !== grant
        : s.status !== "archiving")
    )
      throw stale();
    if (old && approval) {
      // A drafted snooze cannot replace a newer explicit user operation.
      const newer = await tx.$queryRaw<
        unknown[]
      >`SELECT 1 FROM pending_actions a, mail_snooze m
        WHERE a.id=${approval.actionId} AND a.user_id=${userId} AND a.status='executing'
        AND m.revision=${old.revision}::uuid AND a.created_at>m.dispatched_at`;
      if (!newer.length) throw stale();
    }
    if (old)
      await tx.$executeRaw`UPDATE mail_snooze SET retired=true,check_at=NULL WHERE revision=${old.revision}::uuid`;
    await tx.snoozedThread.update({
      where: { id: row.id },
      data: { status: "archiving", snoozeUntil: due, wokenAt: null },
    });
    await tx.$executeRaw`INSERT INTO mail_snooze(revision,snooze_id,due,workspace,grant_stamp,origin,intent,op,fence,dispatched_at,check_at)
    VALUES(${revision}::uuid,${row.id},${due},${workspace},${grant},${origin},${intent},'archive',gen_random_uuid(),${clock()},${nextCheck()})`;
    return { id: row.id, revision, replay: false };
  });
  const r = await load(db, created.revision);
  if (!r) throw stale();
  if (!created.replay) {
    if (!(await settle(r, true, approval))) throw Error(unavailable);
    await inngest
      .send({ name: "thread/snooze.created", data: hint(r) })
      .catch(() => undefined);
  }
  return {
    id: created.id,
    revision: created.revision,
    snoozeUntil: due.toISOString(),
  };
}

export async function snoozeHint(data: unknown) {
  const parsed = eventSchema.safeParse(data).data;
  if (!parsed) return;
  const row = await load(db, parsed.revision);
  if (!row) return;
  if (
    row.snooze_id !== parsed.snoozeId ||
    row.user_id !== parsed.userId ||
    row.due.toISOString() !== parsed.due ||
    row.status !== "snoozed" ||
    !row.archived_at ||
    row.op !== "archive"
  )
    return;
  return row;
}
async function restore(row: Revision, op: "wake" | "restore") {
  if (draining() || (op === "wake" && row.due > clock())) return false;
  // Archive projection may be durable before the approval result is projected.
  if (
    row.origin &&
    (await db.pendingAction.count({
      where: { id: row.origin, userId: row.user_id, status: "executing" },
    }))
  )
    return false;
  const status = op === "wake" ? "waking" : "restoring";
  const r = await db.$transaction(async (tx) => {
    const n = await tx.snoozedThread.updateMany({
      where: {
        id: row.snooze_id,
        userId: row.user_id,
        threadId: row.thread_id,
        status: "snoozed",
        snoozeUntil: row.due,
      },
      data: { status },
    });
    if (!n.count) return;
    const count =
      await tx.$executeRaw`UPDATE mail_snooze SET op=${op},fence=gen_random_uuid(),dispatched_at=${clock()},check_at=${nextCheck()}
    WHERE revision=${row.revision}::uuid AND NOT retired AND op='archive' AND archived_at IS NOT NULL`;
    if (count !== 1) throw stale();
    return load(tx, row.revision);
  });
  return !!r && settle(r, true);
}
export async function wakeSnooze(data: unknown) {
  const r = await snoozeHint(data);
  return r && (await restore(r, "wake"))
    ? { woken: true }
    : { skipped: "stale or unverified" };
}
export async function unsnooze(
  userId: string,
  thread: string,
  revision: string,
  workspace: string | null,
) {
  const r = await load(db, revision);
  if (!r) throw stale();
  if (
    r.thread_id !== thread ||
    r.user_id !== userId ||
    r.workspace !== workspace
  )
    throw stale();
  await authorize(r);
  if (!(await restore(r, "restore"))) throw Error(unavailable);
  return { ok: true };
}
async function recheck(id: string, now: Date, origin: string | null = null) {
  const [claim] = await db.$queryRaw<
    { revision: string }[]
  >`UPDATE mail_snooze SET checks=checks+1,fence=gen_random_uuid(),check_at=CASE WHEN checks=2 THEN NULL ELSE ${nextCheck()} END
  WHERE revision=${id}::uuid AND NOT retired AND restored_at IS NULL AND (op<>'archive' OR archived_at IS NULL)
   AND checks<3 AND (check_at<=${now} OR (${origin}::text IS NOT NULL AND origin=${origin} AND op='archive'))
    RETURNING revision`;
  if (claim) {
    const r = await load(db, id);
    if (r) await settle(r, false);
  }
}

export async function reconcileArchive(userId: string, actionId: string) {
  const [target] = await db.$queryRaw<
    { revision: string }[]
  >`SELECT m.revision FROM mail_snooze m JOIN snoozed_threads s ON s.id=m.snooze_id WHERE s.user_id=${userId} AND m.origin=${actionId} AND NOT m.retired`;
  if (!target) return;
  await recheck(target.revision, clock(), actionId);
  const r = await load(db, target.revision);
  if (
    r?.archived_at &&
    r.status === "snoozed" &&
    r.user_id === userId &&
    r.origin === actionId &&
    (await stamp(userId, r.workspace)) === r.grant_stamp
  )
    return { summary: "Snoozed until " + r.due.toISOString() };
}

// Durable due time is also the outbox. The sleep event is only a hint.
export async function recoverSnoozes(now = clock(), limit = 20) {
  if (draining()) return { selected: 0, completed: 0 };
  const rows = await db.$queryRaw<
    { revision: string }[]
  >`SELECT m.revision FROM mail_snooze m
 JOIN snoozed_threads s ON s.id=m.snooze_id WHERE NOT retired AND check_at<=${now}
   AND (m.origin IS NULL OR m.op<>'archive' OR (m.archived_at IS NOT NULL AND
        NOT EXISTS(SELECT 1 FROM pending_actions a WHERE a.id=m.origin AND a.status='executing')))
 ORDER BY row_number() OVER(PARTITION BY s.user_id ORDER BY check_at,m.revision),check_at,m.revision LIMIT ${Math.min(20, Math.max(1, limit))}`;
  let completed = 0;
  for (let i = 0; i < rows.length; i += 3) {
    await Promise.all(
      rows.slice(i, i + 3).map(async ({ revision }) => {
        try {
          const r = await load(db, revision);
          if (!r) return;
          if (r.op === "archive" && r.archived_at) {
            if ((await wakeSnooze(hint(r))).woken) completed++;
          } else await recheck(revision, now);
        } catch {
          /* A competing claim or lost projection stays behind its fence. */
        }
      }),
    );
  }
  return { selected: rows.length, completed };
}

export async function currentSnoozes(
  userId: string,
  workspace: string | null,
  threads?: string[],
) {
  const grant = await stamp(userId, workspace).catch(() => null);
  if (!grant) return [];
  const rows = await db.$queryRaw<
    { threadId: string; snoozeUntil: Date; revision: string }[]
  >`
      SELECT s.thread_id AS "threadId",s.snooze_until AS "snoozeUntil",m.revision
      FROM snoozed_threads s JOIN mail_snooze m ON m.snooze_id=s.id
      WHERE s.user_id=${userId} AND NOT m.retired AND s.status='snoozed' AND s.snooze_until=m.due AND m.archived_at IS NOT NULL
       AND m.workspace IS NOT DISTINCT FROM ${workspace}::text AND m.grant_stamp=${grant}
       AND (m.origin IS NULL OR EXISTS(SELECT FROM pending_actions a JOIN chat_conversations c ON a.conversation_id=c.id
        WHERE a.id=m.origin AND a.status='executed' AND a.user_id=s.user_id AND c.user_id=s.user_id
          AND c.workspace IS NOT DISTINCT FROM m.workspace AND privacy_valid(c.user_id,c.workspace,c.created_at)))
       AND (${!threads} OR s.thread_id=ANY(${threads ?? []}::text[]))
      ORDER BY s.snooze_until,s.id LIMIT 100`;
  if (
    rows.length &&
    (await stamp(userId, workspace).catch(() => null)) !== grant
  )
    return [];
  return rows.map((r) => ({ ...r, snoozeUntil: r.snoozeUntil.toISOString() }));
}
