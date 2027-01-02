import { recoverSnoozes } from "@/server/agent/snooze";
import { recordSweep } from "@/server/scale/sweeps";
import { publishReport, retireDetachedReports } from "@/server/agent/report-routines";
import { inspectTasks, expireWakes, lockWake } from "@/server/scale/recovery";

import { available } from "@/server/privacy/access";
import { drainMemory } from "@/server/memory/enrich";
import { InvalidGraph, isGraph, graphBudget } from "@/server/agent/workflow";
import { nextWorker, runWorker } from "@/server/agent/workflow-runner";
import { gmailFixture } from "@/server/scale/gmail-fixture";
import { readsEnabled } from "@/server/scale/notice-registry";
import { retireSignals, signalsEnabled, drainConnectorWave } from "@/server/scale/connector-events";
import { flushSync } from "@/server/scale/outbox";
import { inScope, connector } from "@/server/scale/scope";
import { AdmissionDenied, trimSlots } from "@/server/scale/capacity";
import { maintainTurns, draining } from "@/server/scale/intent";
import { workerStep } from "@/server/agent/report-plan";
import { z } from "zod";
import { createHash } from "node:crypto";
import { inngest } from "../client";
import { dueScheduledReceipts } from "./scheduled-receipt";
import { dueNotifications } from "./delivery";
import { db } from "@/server/db";
import { parseRetryAfter, TemporaryReadFailure } from "@/server/rate-limit";
import {
  approvalTimeoutMs,
  recoverReceipt,
  runApproved,
} from "@/server/agent/approval";
import {
  ashbyUpdate,
  checkCity,
  postingUpdate,
  smartRecruitersUpdate,
  readPosting,
} from "@/server/agent/job-providers";
import { checkRelease } from "@/server/agent/releases";
import { readDocument } from "@/server/agent/workspace-readers";
import { getTenant } from "@/server/scale/tenant";
import { accountKey } from "@/server/agent/binding";
import { ciRecheckKind } from "@/lib/developer-request";
import { closeCiRecheck, runCiRecheck } from "@/server/agent/ci-recheck";
import { readScheduledCi } from "@/server/agent/personal-reader";
import { report } from "@/server/agent/runtime";
import { day, settle, wakeReport } from "@/server/agent/goals";
import { readBrief } from "@/server/agent/briefing";
import { reminderWindow } from "@/lib/routine";
import {
  cityAlertInput,
  goalInput,
  jobLink,
  nextRenewal,
  openingKey,
} from "@/lib/goal";
import type { AssistantTask, Prisma } from "../../../generated/prisma";

function due(now: Date): Prisma.AssistantTaskWhereInput {
  return {
    paused: false,
    expiresAt: { gt: now },
    OR: [
      { state: { in: ["queued", "waiting_for_event"] }, wakeAt: { lte: now } },
      {
        kind: "approval",
        state: "verifying",
        OR: [
          { attempts: 1, budget: { gte: 2 } },
          {
            attempts: 2,
            budget: { gte: 3 },
            scope: { path: ["receipt", "requested"], equals: true },
          },
        ],
        leaseUntil: { lte: now },
      },
      {
        state: { in: ["running", "verifying"] },
        leaseUntil: { lte: now },
        kind: { not: "approval" },
      },
    ],
  };
}
async function checkDocument(task: AssistantTask) {
  const { documentId, phrase } = goalInput.parse(task.scope);
  const { account, baseline } = task.scope as Record<string, string>;
  if (
    !documentId ||
    !account ||
    account !== (await accountKey(task.userId, "googledocs"))
  )
    throw Error("Google Docs connection changed");
  if (task.workspace)
    await db.membership.findFirstOrThrow({
      where: { userId: task.userId, orgId: task.workspace },
    });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { text } = await Promise.race([
      readDocument(getTenant(task.userId), documentId),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error("Document timed out")), 12000);
      }),
    ]);
    const normalized = text.normalize("NFC").replace(/\s+/gu, " ").trim();
    const digest = createHash("sha256").update(normalized).digest("hex");
    const matched = Boolean(
      phrase &&
      normalized
        .toLowerCase()
        .includes(phrase.normalize("NFC").replace(/\s+/gu, " ").toLowerCase()),
    );
    const changed = !phrase && Boolean(baseline && baseline !== digest);
    const message =
      matched || changed
        ? task.goal +
          (matched
            ? " · Found the requested phrase."
            : " · Document text changed.") +
          "\n\n[Open Google Doc](https://docs.google.com/document/d/" +
          documentId +
          ")"
        : null;
    return { message, baseline: digest, matched };
  } finally {
    clearTimeout(timer);
  }
}

async function checkOpening(task: AssistantTask) {
  const { board = "greenhouse", company, jobId } = goalInput.parse(task.scope);
  const link = jobLink(board, company, jobId);
  if (!link || !company || !jobId) throw Error("Incomplete scope");
  const scope = task.scope as Record<string, unknown>;
  const city = cityAlertInput.optional().parse(scope.cityAlert);
  if (
    (city &&
      (scope.source !== board ||
        (board !== "lever" && board !== "lever-eu"))) ||
    ((city || scope.watchKey) && scope.watchKey !== openingKey(link, city))
  )
    throw Error("Inconsistent job watch");
  const url = {
    smartrecruiters:
      "https://api.smartrecruiters.com/v1/companies/" +
      company +
      "/postings/" +
      jobId,
    ashby: "https://api.ashbyhq.com/posting-api/job-board/" + company,
    greenhouse:
      "https://boards-api.greenhouse.io/v1/boards/" +
      company +
      "/jobs/" +
      jobId,
    lever:
      "https://api.lever.co/v0/postings/" +
      company +
      "/" +
      jobId +
      "?mode=json",
    "lever-eu":
      "https://api.eu.lever.co/v0/postings/" +
      company +
      "/" +
      jobId +
      "?mode=json",
  }[board];
  return connector("jobs", "read", async (signal) => {
    const res = await fetch(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    }).catch(() => {
      throw new TemporaryReadFailure();
    });
    const baseline = (task.scope as Record<string, string>).baseline;
    if (res.status === 404 && board !== "ashby")
      return {
        baseline,
        message: baseline
          ? "This opening is no longer listed. " + link
          : "I couldn’t locate this opening. Check its URL.",
        closed: true,
      };
    if (res.status === 429 || res.status >= 500)
      throw new TemporaryReadFailure(
        parseRetryAfter(res.headers.get("Retry-After")) ?? 0,
      );
    if (!res.ok) throw Error("Provider unavailable");
    const data: unknown = await readPosting(res);
    const expected = { company, jobId, link, goal: task.goal, baseline };
    if (city) return checkCity(data, expected, city);
    if (board === "ashby") return ashbyUpdate(data, expected);
    if (board === "smartrecruiters")
      return smartRecruitersUpdate(data, expected);
    return postingUpdate(
      board,
      data,
      expected,
      (task.scope as Record<string, unknown>).jobFields,
    );
  });
}

export async function runDue(id: string, userId: string, wake?: string) {
  if (draining() || !(await available(userId))) return "skipped";
  const now = new Date();
  const record = await db.assistantTask.findFirst({
    where: { id, userId },
    select: { kind: true, state: true, workspace: true },
  });
  if (!record) return "skipped";
  if (record.kind === "approval")
    return record.state === "verifying"
      ? recoverReceipt(id, userId, wake)
      : runApproved(id, userId, wake);
  const task = await db.$transaction(async (tx) => {
    if (wake) {
      if (!(await lockWake(tx, id, userId, wake))) return null;
      // A separate recovery pool per class. Concurrency is also bounded in
      // PostgreSQL when the event service is down or several ticks overlap.
      const urgent = record.kind === "reminder";
      const tenant = record.workspace ?? userId;
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${tenant},${urgent ? 531 : 532}::bigint))`;
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${userId},${urgent ? 533 : 534}::bigint))`;
      const [busy] = await tx.$queryRaw<
        { blocked: boolean }[]
      >`SELECT count(*) FILTER(WHERE user_id=${userId})>=2
        OR count(*) FILTER(WHERE workspace=${record.workspace}::text)>=8 AS blocked
        FROM assistant_tasks WHERE state='running' AND "leaseUntil">clock_timestamp()
        AND (kind='reminder')=${urgent} AND (user_id=${userId} OR workspace=${record.workspace}::text)`;
      if (busy?.blocked) return null;
    }
    const [row] = await tx.assistantTask.updateManyAndReturn({
      where: { id, userId, ...due(now) },
      data: {
        state: "running",
        attempts: { increment: 1 },
        version: { increment: 1 },
        leaseUntil: new Date(now.getTime() + 120000),
      },
    });
    if (!row) return null;
    // Old chat requests may have spawned a separate queued report. Check
    // those on initial claim and lease recovery, leaving subscribed alerts,
    // reminders and read-only reconciliation on their own delivery paths.
    if (row.kind === "work" && row.conversationId) {
      const room = await tx.chatConversation.findFirst({
        where: {id: row.conversationId, userId, workspace: row.workspace},
        select: {title: true},
      });
      if (!room || /^(tg-|wa-)/.test(row.conversationId) ||
          /^channel:(telegram|whatsapp)$/.test(room.title)) {
        await tx.assistantTask.update({
          where: {id, userId, version: row.version},
          data: {state:"failed", wakeAt:null, leaseUntil:null,
            attempts: {decrement:1}, result:"Open Hedwigs to request a new report."},
        });
        await tx.assistantRun.updateMany({
          where: {taskId:id,endedAt:null}, data:{state:"failed",endedAt:now},
        });
        return null;
      }
    }
    await tx.assistantRun.updateMany({
      where: { taskId: id, endedAt: null },
      data: { state: "failed", endedAt: now },
    });
    await tx.assistantRun.create({
      data: { taskId: id, state: "running", attempt: row.attempts },
    });
    return row;
  });
  if (!task) return "skipped";
  const job = {
    kind: "work" as const,
    root: id,
    userId,
    workspace: task.workspace,
    version: task.version,
    run: String(task.attempts),
  };
  if (task.kind === "routine") return publishReport(task);
  if (task.kind === ciRecheckKind) return inScope(job, () => runCiRecheck(task, readScheduledCi));
  if (task.attempts > task.budget)
    return settle(task, "failed", "Check limit reached.", "budget");
  let result: string | null = task.goal;
  let wakeAt: Date | null = null;
  let baseline: string | undefined;
  let nextScope = task.scope;
  try {
    if (task.kind === "work") {
      const graph =
        isGraph(task.scope) || task.budget === graphBudget
          ? nextWorker(task)
          : undefined;
      const child = graph?.session ?? workerStep(task.scope);
      const where = {
        taskId: id,
        attempt: task.attempts,
        endedAt: null,
        task: {
          userId,
          workspace: task.workspace,
          version: task.version,
          state: "running" as const,
          paused: false,
        },
      };
      const session = { ...child, claimedVersion: task.version };
      const opened = await db.assistantRun.updateMany({
        where,
        data: { session },
      });
      if (!opened.count) return "superseded";
      const active = async () => {
        const now = new Date();
        await db.assistantTask.findFirstOrThrow({
          where: {
            id,
            ...where.task,
            leaseUntil: { gt: now },
            expiresAt: { gt: now },
          },
          select: { id: true },
        });
      };
      const measure = async (usage: {
        tools: string[];
        elapsed: number;
        tokens: number | null;
        outcome?: string;
      }) => {
        await db.assistantRun.updateMany({
          where,
          data: { session: { ...session, ...usage } },
        });
      };
      const outcome = await inScope(
        { ...job, step: String(child?.id), check: active },
        async () =>
          graph
            ? runWorker(task, graph, active, measure)
            : report(
                {
                  userId,
                  conversationId: task.conversationId ?? undefined,
                  workspace: task.workspace,
                  timeZone: task.timeZone,
                },
                task.goal,
                task.scope,
                active,
                measure,
              ),
      );
      if (typeof outcome !== "string") {
        if (task.attempts >= task.budget)
          return settle(task, "failed", "Research limit reached.", "budget");
        const saved = await db.$transaction(async (tx) => {
          const updated = await tx.assistantTask.updateMany({
            where: {
              id,
              userId,
              version: task.version,
              state: "running",
              paused: false,
              expiresAt: { gt: new Date() },
              leaseUntil: { gt: new Date() },
            },
            data: {
              state: "waiting_for_event",
              version: { increment: 1 },
              wakeAt: new Date(),
              leaseUntil: null,
              scope: {
                ...(task.scope as Record<string, string>),
                ...("plan" in outcome
                  ? outcome
                  : { notes: outcome.notes, progress: outcome.notes.length }),
              },
            },
          });
          if (!updated.count) return false;
          await tx.assistantRun.updateMany({
            where: { taskId: id, attempt: task.attempts, endedAt: null },
            data: { state: "completed", endedAt: new Date() },
          });
          return true;
        });
        if (saved) await wakeReport(task);
        return saved ? "checkpoint" : "superseded";
      }
      result = outcome;
    } else {
      const scope = goalInput.parse(task.scope);
      if (task.kind === "briefing") {
        const brief = await inScope(job, () => readBrief(task, now, "scheduled"));
        if (!brief) return settle(task, "failed", null, "membership");
        baseline = brief.baseline;
        const previous = (task.scope as Record<string, string>).baseline;
        result =
          brief.body && previous !== baseline
            ? "Good morning. Here’s what needs your attention.\n\n" + brief.body
            : null;
        wakeAt = brief.nextMorning;
      } else if (task.kind === "document") {
        const update = await inScope(
          {
            ...job,
            signal: AbortSignal.timeout(12000),
            check: async () => {
              if (
                (await accountKey(task.userId, "googledocs")) !==
                (task.scope as Record<string, string>).account
              )
                throw Error("Google Docs connection changed");
            },
          },
          () => checkDocument(task),
        );
        result = update.message;
        baseline = update.baseline;
        if (!update.matched) wakeAt = new Date(Date.now() + day);
      } else if (task.kind === "release") {
        const update = await inScope(job, () =>
          checkRelease(
            scope.repository!,
            (task.scope as Record<string, string>).baseline,
          ),
        );
        // Only a verified GitHub read advances this pointer. settle() saves
        // it together with the baseline and the matching run's end time.
        nextScope = {
          ...(task.scope as Record<string, string>),
          lastReleaseCheck: {
            taskId: task.id,
            repository: scope.repository!,
            attempt: task.attempts,
          },
        };
        result = update.message;
        baseline = update.baseline;
        wakeAt = new Date(Date.now() + day);
      } else if (task.kind === "opening") {
        const update = await inScope(job, () => checkOpening(task));
        // Settle both snapshots in the existing version-checked transaction.
        if ("jobFields" in update && typeof update.jobFields === "string")
          nextScope = {
            ...(task.scope as Record<string, string>),
            jobFields: update.jobFields,
          };
        // The version after settlement invalidates suggestions on edits,
        // pause/resume, retries or another wake. Never send these as alerts.
        if ("choices" in update && Array.isArray(update.choices))
          nextScope = {
            ...(task.scope as Record<string, string>),
            cityChoices: update.choices.length
              ? {
                  version: task.version + 1,
                  checkedAt: new Date().toISOString(),
                  suffixes: z.array(z.string()).max(3).parse(update.choices),
                }
              : null,
          };
        result = update.message;
        baseline = update.baseline;
        if (!update.closed) wakeAt = new Date(Date.now() + day);
      } else if (task.kind === "subscription") {
        // A late wake may already be past the renewal. Recompute from the
        // saved anchor, and only alert within the upcoming 24-hour window.
        const date = nextRenewal(scope.at!, task.timeZone, now);
        const dueSoon = date < task.expiresAt && +date - +now <= day;
        const next = dueSoon
          ? nextRenewal(scope.at!, task.timeZone, date)
          : date;
        if (next < task.expiresAt) wakeAt = new Date(+next - day);
        result = dueSoon
          ? task.goal +
            " · renewal " +
            date.toLocaleDateString("en-US", {
              timeZone: task.timeZone,
              month: "short",
              day: "numeric",
            }) +
            " · $" +
            (scope.cents! / 100).toFixed(2)
          : null;
      } else if (task.kind === "reminder") {
        result = "Reminder · " + task.goal;
        if (scope.cadence && scope.at) {
          const { next, dueToday } = reminderWindow(
            scope.cadence,
            scope.at,
            task.timeZone,
            now,
          );
          wakeAt = next;
          // wakeAt is the earliest unprocessed occurrence, possibly days old.
          if (!dueToday || !task.wakeAt || dueToday < task.wakeAt)
            result = null;
        } else if (scope.everyHours) {
          const interval = scope.everyHours * 3600000;
          const start = task.wakeAt!.getTime();
          wakeAt = new Date(
            start +
              (Math.floor((now.getTime() - start) / interval) + 1) * interval,
          );
        }
      } else throw Error("Unsupported wake");
    }
  } catch (error) {
    const failures =
      Number((task.scope as Record<string, number>).failures ?? 0) + 1;
    if (
      task.attempts >= task.budget ||
      failures >= 3 ||
      error instanceof AdmissionDenied ||
      error instanceof InvalidGraph ||
      (task.kind === "opening" && !(error instanceof TemporaryReadFailure)) ||
      task.kind === "document"
    ) {
      return settle(
        task,
        "failed",
        "I couldn’t verify the result. Check the source and permissions.",
        "blocked",
      );
    }
    const retryAt =
      Date.now() +
      Math.max(
        60000 * failures,
        error instanceof TemporaryReadFailure ? error.retryAfterMs : 0,
      );
    if (
      retryAt >= task.expiresAt.getTime()
    ) {
      return settle(
        task,
        "failed",
        task.kind === "release"
          ? "I can’t check GitHub again before the release watch expires."
          : task.kind === "opening"
            ? "I can’t retry this job check before the watch expires."
            : "The service is unavailable before this task expires.",
        "blocked",
      );
    }
    return settle(
      task,
      "waiting_for_event",
      null,
      "retry",
      new Date(retryAt),
      undefined,
      failures,
    );
  }
  if (wakeAt && (wakeAt >= task.expiresAt || task.attempts >= task.budget))
    wakeAt = null;
  const verified = await db.assistantTask.updateMany({
    where: {
      id,
      userId,
      state: "running",
      version: task.version,
      paused: false,
      ...(task.kind === "work" && { leaseUntil: { gt: new Date() } }),
    },
    data: { state: "verifying" },
  });
  if (!verified.count) return "superseded";
  return settle(
    { ...task, scope: nextScope, state: "verifying" },
    wakeAt ? "waiting_for_event" : "completed",
    result,
    "wake:" + task.attempts,
    wakeAt,
    baseline,
  );
}

export const wakeAssistant = inngest.createFunction(
  {
    id: "assistant-wake",
    retries: 2,
    concurrency: [{ limit: 16 }, { limit: 2, key: "event.data.userId" }],
    triggers: { event: "assistant/wake" },
  },
  async ({ event, step }) => {
    const { id, userId, token } = z
      .object({
        id: z.string(),
        userId: z.string(),
        token: z.string().uuid().optional(),
      })
      .parse(event.data);
    return step.run("claim-and-verify", () => runDue(id, userId, token));
  },
);

export async function maintainTasks() {
  const now = new Date();
  const cutoff = new Date(now.getTime() - approvalTimeoutMs);
  await db.$transaction([
    db.$executeRaw`UPDATE assistant_tasks SET scope=scope - 'notes' - 'plan' WHERE id IN (SELECT id FROM assistant_tasks WHERE kind='work' AND (scope ? 'notes' OR scope ? 'plan') AND "expiresAt" <= ${now} LIMIT 200 FOR UPDATE SKIP LOCKED)`,
    db.assistantTask.updateMany({
      limit: 200,
      where: {
        kind: ciRecheckKind,
        state: { in: ["waiting_for_event", "running"] },
        expiresAt: { lte: now },
      },
      data: { ...closeCiRecheck, state: "canceled", result: "Expired" },
    }),
    db.assistantRun.updateMany({
      limit: 200,
      where: {
        endedAt: null,
        state: "running",
        task: { expiresAt: { lte: now } },
      },
      data: { state: "canceled", endedAt: now },
    }),
    db.assistantTask.updateMany({
      limit: 200,
      where: {
        kind: { not: "approval" },
        state: "verifying",
        expiresAt: { lte: now },
      },
      data: { state: "canceled", result: "Expired", version: { increment: 1 } },
    }),
    db.assistantTask.updateMany({
      limit: 200,
      where: {
        expiresAt: { lte: now },
        state: {
          in: [
            "queued",
            "running",
            "waiting_for_approval",
            "waiting_for_event",
          ],
        },
      },
      data: { state: "canceled", result: "Expired", version: { increment: 1 } },
    }),
    db.pendingAction.updateMany({
      limit: 200,
      where: {
        status: { in: ["pending", "approved"] },
        expiresAt: { lte: now },
      },
      data: { status: "expired", resolvedAt: now },
    }),
    db.assistantRun.updateMany({
      limit: 200,
      where: {
        state: "verifying",
        startedAt: { lt: cutoff },
        endedAt: null,
      },
      data: { state: "failed", endedAt: now },
    }),
    db.assistantTask.updateMany({
      limit: 200,
      where: {
        kind: "approval",
        state: "verifying",
        updatedAt: { lt: cutoff },
        OR: [
          { leaseUntil: null },
          { expiresAt: { lte: now } },
          { paused: true },
          { budget: { lt: 2 } },
        ],
      },
      data: {
        state: "failed",
        leaseUntil: null,
        result: "Outcome uncertain. Check the provider before retrying.",
      },
    }),
    // Keep the immutable claim while a receipt check is due or in flight.
    // PendingAction.taskId has no Prisma relation, so join on owner as well.
    db.$executeRaw`WITH abandoned AS (UPDATE pending_actions AS a SET status='uncertain', resolved_at=${now}
      WHERE a.id IN (SELECT a.id FROM pending_actions a WHERE a.status='executing' AND a.claimed_at < ${cutoff}
      AND NOT EXISTS (SELECT 1 FROM assistant_tasks t
        WHERE t.id=a.task_id AND t.user_id=a.user_id AND t.kind='approval' AND t.state='verifying') LIMIT 200 FOR UPDATE SKIP LOCKED)
      RETURNING id,task_id,kind)
      INSERT INTO assistant_effects(action_id,task_id,operation,phase,attempt)
      SELECT d.action_id,d.task_id,d.operation,
        CASE WHEN a.kind IN ('create_event','send_email') THEN 'uncertain' ELSE 'intervention' END,d.attempt
      FROM abandoned a JOIN assistant_effects d ON a.id=d.action_id AND a.task_id=d.task_id
      WHERE d.phase='dispatch' AND NOT EXISTS (SELECT FROM assistant_effects r
        WHERE r.action_id=a.id AND r.phase IN ('verified','acknowledged')) ON CONFLICT DO NOTHING`,
  ]);
  await retireDetachedReports(now);
}
export async function sweep() {
  await maintainTasks();
  return inspectTasks(new Date());
}
// Independent functions avoid a failing step blocking a different deadline.
export const notificationClock = inngest.createFunction(
  {
    id: "assistant-notices",
    retries: 1,
    concurrency: { limit: 1 },
    triggers: { cron: "* * * * *" },
  },
  async ({ step, event }) => {
    const observe = () =>
      step.run("observe-sweep", () => recordSweep("delivery", event?.ts));
    if (draining()) {
      await observe();
      return;
    }
    const notices = await step.run("outbox", dueNotifications);
    if (notices.length)
      await step.sendEvent(
        "notify",
        notices.map((row) => ({
          name: "assistant/notify",
          data: { id: row.id, userId: row.task.userId },
        })),
      );
    await observe();
  },
);
export const mailReceiptClock = inngest.createFunction(
  {
    id: "assistant-mail-receipts",
    retries: 1,
    concurrency: { limit: 1 },
    triggers: { cron: "* * * * *" },
  },
  async ({ step, event }) => {
    const observe = () =>
      step.run("observe-sweep", () => recordSweep("verification", event?.ts));
    if (draining()) {
      await observe();
      return;
    }
    const interrupted = await step.run(
      "interrupted-mail",
      dueScheduledReceipts,
    );
    if (interrupted.length)
      await step.sendEvent(
        "verify-scheduled",
        interrupted.map((row) => ({
          name: "email/scheduled.verify",
          data: { scheduledId: row.id, userId: row.userId },
        })),
      );
    await observe();
  },
);
export const mailClock = inngest.createFunction(
  {
    id: "assistant-scheduled",
    retries: 1,
    concurrency: { limit: 1 },
    triggers: { cron: "* * * * *" },
  },
  async ({ step, event }) => {
    const observe = () =>
      step.run("observe-sweep", () => recordSweep("mail", event?.ts));
    if (draining()) {
      await observe();
      return;
    }
    const mail = await step.run(
      "unsent",
      () =>
        db.$queryRaw<
          { id: string; userId: string }[]
        >`SELECT id,user_id AS "userId" FROM scheduled_emails
        WHERE status='scheduled' AND send_at<=${new Date()}
        ORDER BY row_number() OVER(PARTITION BY user_id ORDER BY send_at,id),send_at,id LIMIT 100`,
    );
    if (mail.length)
      await step.sendEvent(
        "recover-scheduled",
        mail.map((row) => ({
          name: "email/scheduled.send",
          data: { scheduledId: row.id, userId: row.userId },
        })),
      );
    await step.run("reconcile-snoozes", () => recoverSnoozes());
    await observe();
  },
);
export const memoryClock = inngest.createFunction(
  {
    id: "assistant-enrichment",
    retries: 1,
    concurrency: { limit: 1 },
    triggers: { cron: "* * * * *" },
  },
  async ({ step, event }) => {
    const observe = () =>
      step.run("observe-sweep", () => recordSweep("memory", event?.ts));
    if (draining()) {
      await observe();
      return;
    }
    const { claimed, completed } = await step.run(
      "memory-enrichment",
      drainMemory,
    );
    await step.run("observe-sweep", () =>
      recordSweep("memory", event?.ts, {
        offered: claimed,
        local: 0,
        failed: claimed - completed,
      }),
    );
  },
);
export const exportClock = inngest.createFunction(
  {
    id: "assistant-private-exports",
    retries: 1,
    concurrency: { limit: 1 },
    triggers: { cron: "* * * * *" },
  },
  async ({ step, event }) => {
    const observe = () =>
      step.run("observe-sweep", () => recordSweep("exports", event?.ts));
    if (draining()) {
      await observe();
      return;
    }
    await step.run("private-exports", async () =>
      (await import("./gdpr")).maintainExports(),
    );
    await observe();
  },
);

export const syncClock = inngest.createFunction(
  {
    id: "assistant-sync-outbox",
    retries: 1,
    concurrency: { limit: 1 },
    triggers: { cron: "* * * * *" },
  },
  async ({ step, event }) => {
    const observe = () =>
      step.run("observe-sweep", () => recordSweep("sync", event?.ts));
    if (!draining()) await step.run("sync-outbox", flushSync);
    if (!draining())
      await step.run("calendar-rechecks", async () =>
        (await import("@/server/scale/calendar-recheck")).runCalendarChecks(),
      );
    await observe();
  },
);
export const maintenanceClock = inngest.createFunction(
  {
    id: "assistant-maintenance",
    retries: 1,
    concurrency: { limit: 1 },
    triggers: { cron: "* * * * *" },
  },
  async ({ step, event }) => {
    const observe = () =>
      step.run("observe-sweep", () => recordSweep("maintenance", event?.ts));
    if (draining()) {
      await observe();
      return;
    }
    // Independent of the slow provider sync clock. Inngest stores only counts.
    await Promise.all([
      ...(signalsEnabled()
        ? [
            step.run("channel-projection/v1", drainConnectorWave),
          ]
        : []),
      ...(readsEnabled()
        ? [step.run("connector-read/v1", async () =>
            (await import("@/server/scale/notice-engine")).sweepNotices(),
          )]
        : []),
      ...(gmailFixture()
        ? [step.run("gmail-history/v1", async () =>
            (await import("@/server/scale/gmail-push")).sweepGmail(),
          )]
        : []),
      step.run("channel-retention/v1", retireSignals),
      step.run("trim-slots", trimSlots),
      step.run("retire-turns", maintainTurns),
      step.run("retire-tasks", maintainTasks),
      step.run("exhausted", () => expireWakes()),
    ]);
    await observe();
  },
);
