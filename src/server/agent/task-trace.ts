import { ownerScope } from "@/server/privacy/access";
import "server-only";
import { db } from "@/server/db";
import { registry } from "./policy";
import { z } from "zod";

const mail = z.object({
  provider: z.literal("gmail"),
  reason: z.enum(["blocked", "uncertain", "verified_in_sent", "provider_ack"]),
  writes: z.number(),
  reads: z.number(),
});
const metrics = z.object({
  id: z.number(),
  revision: z.number(),
  role: z.enum(["planner", "reader", "analysis", "synthesis", "verification"]),
  outcome: z
    .enum([
      "planned",
      "timeout",
      "interrupted",
      "complete",
      "invalid_plan",
      "verification_failed",
      "insufficient_evidence",
      "blocked",
    ])
    .optional(),
  claimedVersion: z.number().int().optional(),
  dependsOn: z.array(z.number().int()).max(4).optional(),
  elapsed: z.number().optional(),
  tokens: z.number().nullable().optional(),
  tools: z.array(z.string()).optional(),
});
// Internal diagnostics only. Scope is supplied by an authenticated caller.
// Never spread user goals, report notes, provider payloads or message text.
export async function taskTrace(
  userId: string,
  workspace: string | null,
  id: string,
) {
  if (workspace)
    await db.membership.findFirstOrThrow({
      where: { userId, orgId: workspace },
      select: { userId: true },
    });
  const task = await db.assistantTask.findFirstOrThrow({
    where: { id, userId, ...(await ownerScope(userId, workspace)) },
    select: {
      state: true,
      createdAt: true,
      updatedAt: true,
      paused: true,
      runs: {
        orderBy: { attempt: "asc" },
        select: {
          id: true,
          attempt: true,
          state: true,
          session: true,
          startedAt: true,
          endedAt: true,
        },
      },
      events: { select: { delivery: true, createdAt: true, seen: true } },
    },
  });
  const tenant = workspace ? "org:" + workspace : "user:" + userId;
  const [[summary], receipt] = await Promise.all([
    db.$queryRaw<{ queued: number; attempts: unknown }[]>`
      SELECT (SELECT count(*)::int FROM assistant_tasks WHERE user_id=${userId} AND workspace IS NOT DISTINCT FROM ${workspace}::text
        AND state='queued' AND NOT paused) queued, jsonb_agg(a) attempts
      FROM (SELECT operation,provider,tier,outcome,sent,held,estimate_micros,run_key,step_key,
        extract(epoch FROM ended_at-started_at)*1000 ms,(usage_report->>'total')::int tokens
        FROM assistant_slots WHERE owner_id=${userId} AND tenant=${tenant}
        AND root_key IN (encode(sha256(convert_to('effect:'||${id},'UTF8')),'hex'),encode(sha256(convert_to('work:'||${id},'UTF8')),'hex'))
        AND privacy_valid(owner_id,${workspace},started_at) ORDER BY started_at LIMIT 96) a`,
    db.pendingAction.findFirst({
      where: { userId, taskId: id, status: { not: "superseded" } },
      select: { status: true, claimedAt: true, resolvedAt: true },
    }),
  ]);
  return {
    id,
    queued: summary!.queued,
    attempts: summary!.attempts,
    receipt,
    ...task,
    runs: task.runs.map(({ session, ...run }) => {
      const data = metrics.safeParse(session).data;
      const gmail = mail.safeParse(session).data;
      return {
        ...run,
        step: data?.id,
        revision: data?.revision,
        role: data?.role,
        claimedVersion: data?.claimedVersion,
        dependencies: data?.dependsOn,
        toolResults: data?.tools?.length ?? null,
        tools: data?.tools?.filter((t) => Object.hasOwn(registry, t)),
        modelMs: data?.elapsed ?? null,
        tokens: data?.tokens ?? null,
        cost: null,
        provider: gmail?.provider,
        writeAttempts: gmail?.writes,
        receiptReads: gmail?.reads,
        reason:
          gmail?.reason ??
          data?.outcome ??
          (run.state === "failed"
            ? "failed_or_lease_lost"
            : run.state === "waiting_for_event"
              ? "retry_or_wait"
              : run.state),
      };
    }),
  };
}
