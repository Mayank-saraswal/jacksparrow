import "server-only";
import type {
  AssistantTask,
  PendingAction,
  Prisma,
} from "../../../generated/prisma";
import { db } from "@/server/db";
import { hash } from "@/server/scale/intent";
import { audience } from "./approval-proof";
import { fingerprint } from "./revision";

type Tx = Prisma.TransactionClient;
type Reservation = { operation: string; attempt: number; exhausted: boolean };
export type Acknowledgment = {
  summary: string;
  reference?: string;
  verified?: boolean;
};

// Short, read-only preparation may be recovered. Dispatch itself never is.
// The task version, authorization receipt and immutable action must still match.
export async function reserveEffect(
  a: PendingAction,
  task: AssistantTask,
  wake?: string,
) {
  const operation = fingerprint(a, task.workspace);
  const evidence = hash(task.version, task.scope);
  return db.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM assistant_tasks WHERE id=${task.id} AND user_id=${a.userId}
      AND version=${task.version} AND state='queued' AND NOT paused AND attempts=0
      AND kind='approval' AND (${wake ?? null}::uuid IS NULL OR
       (wake_version=version AND wake_token=${wake ?? null}::uuid AND wake_until>clock_timestamp()))
      FOR UPDATE SKIP LOCKED`;
    if (!locked) return;
    const [prior] = await tx.$queryRaw<
      {
        attempt: number;
        phase: string;
        busy: boolean;
        operation: string;
        evidence: string;
      }[]
    >`
      SELECT *,recorded_at + interval '75 seconds'>clock_timestamp() AS busy
      FROM assistant_effects WHERE action_id=${a.id} ORDER BY (phase='claimed'),attempt DESC LIMIT 1`;
    if (prior && (prior.phase !== "claimed" || prior.busy)) return;
    const attempt = (prior?.attempt ?? 0) + 1;
    if (
      attempt > 3 ||
      (prior && (prior.operation !== operation || prior.evidence !== evidence))
    )
      return { operation, attempt: prior!.attempt, exhausted: true };
    await tx.$executeRaw`INSERT INTO assistant_effects(action_id,task_id,operation,phase,attempt,evidence)
      VALUES(${a.id},${task.id},${operation},'claimed',${attempt},${evidence})`;
    return { operation, attempt, exhausted: false };
  });
}

// The caller already owns the versioned task update. A missed lease rolls the
// transaction back, including the change to verifying and the run insertion.
export async function sealDispatch(
  tx: Tx,
  a: PendingAction,
  r: Reservation,
  authority: false | { key: string; link: string | null },
) {
  const n =
    await tx.$executeRaw`INSERT INTO assistant_effects(action_id,task_id,operation,phase,attempt,link_id,evidence)
    SELECT action_id,task_id,operation,${authority ? "dispatch" : "blocked"},attempt,
      ${authority ? authority.link : null},${authority ? hash(r.operation, authority.key) : null}
    FROM assistant_effects c WHERE action_id=${a.id} AND task_id=${a.taskId}
    AND phase='claimed' AND attempt=${r.attempt}
    AND (${r.exhausted} OR (operation=${r.operation} AND recorded_at+interval '75 seconds'>clock_timestamp()))
    AND NOT EXISTS(SELECT FROM assistant_effects s WHERE s.action_id=c.action_id AND s.attempt>c.attempt)`;
  if (n !== 1) throw Error("Preparation lease lost");
}

// A receipt read is never an authorization to repeat a write. Historical
// receipts without a dispatch row retain the prior read-only policy.
export async function sameEffect(
  tx: Tx,
  a: PendingAction,
  workspace: string | null,
  legacy = false,
) {
  const [row] = await tx.$queryRaw<
    { operation: string; link_id: string | null; evidence: string }[]
  >`
    SELECT operation,link_id,evidence FROM assistant_effects
    WHERE action_id=${a.id} AND task_id=${a.taskId} AND phase='dispatch'`;
  if (!row) return legacy;
  if (row.operation !== fingerprint(a, workspace)) return false;
  const key = await audience(tx, a, workspace, row.link_id);
  return !!key && row.evidence === hash(row.operation, key);
}

export async function stillAuthorized(
  a: PendingAction,
  workspace: string | null,
) {
  return db.$transaction(async (tx) => {
    const current = await tx.pendingAction.findFirst({
      where: {
        id: a.id,
        userId: a.userId,
        taskId: a.taskId,
        status: "executing",
        expiresAt: { gt: new Date() },
      },
    });
    return !!current && (await sameEffect(tx, current, workspace));
  });
}

// Persist a positive provider response separately from the Activity projection.
// An interrupted projection is recoverable with no subsequent provider call.
export async function recordAnswer(
  a: PendingAction,
  r: Reservation,
  result: Acknowledgment,
) {
  const phase = result.verified ? "verified" : "acknowledged";
  const evidence = hash(r.operation, phase, result.reference ?? null);
  const ref =
    result.reference &&
    ((a.kind === "slack_reply" &&
      /^\d{1,20}\.\d{1,12}$/.test(result.reference)) ||
      (a.kind.startsWith("notion_") &&
        /^[a-f0-9-]{36}$/i.test(result.reference)))
      ? result.reference
      : null;
  return db.$transaction(async (tx) => {
    const saved = await tx.assistantTask.updateMany({
      where: {
        id: a.taskId!,
        userId: a.userId,
        kind: "approval",
        state: "verifying",
        attempts: 1,
        paused: false,
      },
      data: { leaseUntil: new Date() },
    });
    if (!saved.count) return false;
    const n =
      await tx.$executeRaw`INSERT INTO assistant_effects(action_id,task_id,operation,phase,attempt,evidence,provider_ref)
      SELECT action_id,task_id,operation,${phase},attempt,${evidence},${ref}
      FROM assistant_effects WHERE action_id=${a.id} AND task_id=${a.taskId}
      AND operation=${r.operation} AND phase='dispatch' AND attempt=${r.attempt}`;
    if (n !== 1) throw Error("No matching dispatch");
    return true;
  });
}

export async function readAnswer(tx: Tx, taskId: string, userId: string) {
  const [ack] = await tx.$queryRaw<
    { id: string; kind: string; phase: string }[]
  >`
    SELECT a.id,a.kind,r.phase FROM assistant_effects r
    JOIN pending_actions a ON a.id=r.action_id AND a.task_id=r.task_id
    JOIN assistant_effects d ON d.action_id=r.action_id AND d.operation=r.operation
      AND d.phase='dispatch' AND d.attempt=r.attempt
    WHERE a.user_id=${userId} AND a.task_id=${taskId} AND a.status='executing'
    AND r.phase IN ('verified','acknowledged') AND r.evidence IS NOT NULL`;
  if (!ack) return;
  const task = await tx.assistantTask.findFirstOrThrow({
    where: { id: taskId, userId },
    select: { workspace: true, conversationId: true },
  });
  const action = await tx.pendingAction.findUniqueOrThrow({
    where: { id: ack.id },
  });
  const valid =
    task.conversationId === action.conversationId &&
    (await sameEffect(tx, action, task.workspace));
  return { ...ack, valid };
}

// Old receipt-only tasks can finish a read but never gain a dispatch record.
export async function recordDisposition(
  tx: Tx,
  id: string,
  taskId: string,
  attempt: number,
  phase: "blocked" | "verified" | "uncertain" | "intervention",
) {
  await tx.$executeRaw`INSERT INTO assistant_effects(action_id,task_id,operation,phase,attempt,evidence)
    SELECT action_id,task_id,operation,${phase},${attempt},
      encode(sha256(convert_to(operation||${phase}||${attempt}::text,'UTF8')),'hex')
    FROM assistant_effects WHERE action_id=${id} AND task_id=${taskId} AND phase='dispatch'`;
}
