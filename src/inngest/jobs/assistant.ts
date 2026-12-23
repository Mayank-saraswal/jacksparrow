import { z } from "zod";
import { createHash } from "node:crypto";
import { inngest } from "../client";
import { db } from "@/server/db";
import { runApproved } from "@/server/agent/approval";
import { checkRelease } from "@/server/agent/releases";
import { readDocument } from "@/server/agent/workspace-readers";
import { getTenant } from "@/server/corsair";
import { accountKey } from "@/server/agent/binding";
import { report } from "@/server/agent/runtime";
import { day, settle, wakeReport } from "@/server/agent/goals";
import { goalInput, localParts, renewal, tomorrow } from "@/lib/goal";
import type { AssistantTask, Prisma } from "../../../generated/prisma";

function due(now: Date): Prisma.AssistantTaskWhereInput {
  return {
    paused: false,
    expiresAt: { gt: now },
    OR: [
      { state: { in: ["queued", "waiting_for_event"] }, wakeAt: { lte: now } },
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
  const { company, jobId } = goalInput.parse(task.scope);
  if (!company || !jobId) throw Error("Incomplete scope");
  const url =
    "https://boards-api.greenhouse.io/v1/boards/" + company + "/jobs/" + jobId;
  const res = await fetch(url, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  const baseline = (task.scope as Record<string, string>).baseline;
  if (res.status === 404)
    return {
      message: baseline
        ? "This opening is no longer listed. " + url
        : "I couldn’t locate this opening. Check its URL.",
      closed: true,
    };
  if (!res.ok) throw Error("Provider unavailable");
  const item = z
    .object({
      id: z.number(),
      title: z.string().max(300),
      location: z.object({ name: z.string().max(300) }),
      content: z.string().max(500000).optional(),
    })
    .parse(await res.json());
  if (String(item.id) !== jobId) throw Error("Wrong opening");
  const hash = createHash("sha256").update(JSON.stringify(item)).digest("hex");
  return {
    baseline: hash,
    message:
      baseline && baseline !== hash
        ? "Opening updated · " +
          item.title +
          " · " +
          item.location.name +
          " https://boards.greenhouse.io/" +
          company +
          "/jobs/" +
          jobId
        : null,
    closed: false,
  };
}

// A briefing has no connector tools. Only visible commitments in this exact
// workspace can contribute. Changes to a review revision invalidate the digest.
async function morningBrief(task: AssistantTask, now: Date) {
  const rows = await db.assistantTask.findMany({
    where: {
      userId: task.userId,
      workspace: task.workspace,
      paused: false,
      expiresAt: { gt: now },
      OR: [
        { kind: "approval", state: "waiting_for_approval" },
        {
          kind: { in: ["reminder", "subscription"] },
          state: "waiting_for_event",
          wakeAt: { gte: now, lt: tomorrow(task.timeZone) },
        },
      ],
    },
    select: { id: true, kind: true, goal: true, wakeAt: true, updatedAt: true },
    orderBy: [{ wakeAt: { sort: "asc", nulls: "first" } }, { id: "asc" }],
    take: 6,
  });
  const baseline = createHash("sha256")
    .update(JSON.stringify(rows))
    .digest("hex");
  const unchanged =
    (task.scope as Record<string, string>).baseline === baseline;
  const lines = rows.map((r) => {
    const at = r.wakeAt?.toLocaleString("en-US", {
      timeZone: task.timeZone,
      hour: "numeric",
      minute: "2-digit",
    });
    const label =
      r.kind === "approval"
        ? "Review"
        : r.kind === "subscription"
          ? "Renewal alert at " + at
          : at;
    return "• " + label + " · " + r.goal.replace(/\s+/g, " ").slice(0, 140);
  });
  return {
    baseline,
    message:
      !lines.length || unchanged
        ? null
        : "Good morning. Here’s what needs your attention.\n\n" +
          lines.join("\n\n"),
  };
}

export async function runDue(id: string, userId: string) {
  const now = new Date();
  const record = await db.assistantTask.findFirst({
    where: { id, userId },
    select: { kind: true },
  });
  if (record?.kind === "approval") return runApproved(id, userId);
  const task = await db.$transaction(async (tx) => {
    const claim = await tx.assistantTask.updateMany({
      where: { id, userId, ...due(now) },
      data: {
        state: "running",
        attempts: { increment: 1 },
        version: { increment: 1 },
        leaseUntil: new Date(now.getTime() + 120000),
      },
    });
    if (!claim.count) return null;
    const row = await tx.assistantTask.findUniqueOrThrow({ where: { id } });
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
  if (task.attempts > task.budget)
    return settle(task, "failed", "Check limit reached.", "budget");
  let result: string | null = task.goal;
  let wakeAt: Date | null = null;
  let baseline: string | undefined;
  try {
    if (task.kind === "work") {
      const outcome = await report(
        {
          userId,
          conversationId: task.conversationId ?? undefined,
          workspace: task.workspace,
          timeZone: task.timeZone,
        },
        task.goal,
        task.scope,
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
            },
            data: {
              state: "waiting_for_event",
              version: { increment: 1 },
              wakeAt: new Date(),
              leaseUntil: null,
              scope: {
                ...(task.scope as Record<string, string>),
                notes: outcome.notes,
                progress: outcome.notes.length,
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
        const brief = await morningBrief(task, now);
        result = brief.message;
        baseline = brief.baseline;
        wakeAt = tomorrow(task.timeZone);
      } else if (task.kind === "document") {
        const update = await checkDocument(task);
        result = update.message;
        baseline = update.baseline;
        if (!update.matched) wakeAt = new Date(Date.now() + day);
      } else if (task.kind === "release") {
        const update = await checkRelease(
          scope.repository!,
          (task.scope as Record<string, string>).baseline,
        );
        result = update.message;
        baseline = update.baseline;
        wakeAt = new Date(Date.now() + day);
      } else if (task.kind === "opening") {
        const update = await checkOpening(task);
        result = update.message;
        baseline = update.baseline;
        if (!update.closed) wakeAt = new Date(Date.now() + day);
      } else if (task.kind === "subscription") {
        // Look one day ahead, including a month or year boundary.
        const p = localParts(new Date(now.getTime() + day), task.timeZone);
        const date = renewal(p.year, p.month - 1, scope.at!, task.timeZone);
        wakeAt = new Date(
          renewal(p.year, p.month, scope.at!, task.timeZone).getTime() - day,
        );
        if (date >= task.expiresAt) wakeAt = null;
        result =
          date >= task.expiresAt
            ? null
            : task.goal +
              " · renewal " +
              date.toLocaleDateString("en-US", {
                timeZone: task.timeZone,
                month: "short",
                day: "numeric",
              }) +
              " · $" +
              (scope.cents! / 100).toFixed(2);
      } else if (task.kind === "reminder") {
        result = "Reminder · " + task.goal;
        if (scope.everyHours)
          wakeAt = new Date(Date.now() + scope.everyHours * 3600000);
      } else throw Error("Unsupported wake");
    }
  } catch {
    if (
      task.attempts >=
        (task.kind === "work" ? task.budget : Math.min(3, task.budget)) ||
      task.kind === "opening" ||
      task.kind === "document"
    ) {
      return settle(
        task,
        "failed",
        "I couldn’t verify the result. Check the source and permissions.",
        "blocked",
      );
    }
    return settle(
      task,
      "waiting_for_event",
      null,
      "retry",
      new Date(Date.now() + 60000 * task.attempts),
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
    },
    data: { state: "verifying" },
  });
  if (!verified.count) return "superseded";
  return settle(
    { ...task, state: "verifying" },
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
    concurrency: { limit: 2, key: "event.data.userId" },
    triggers: { event: "assistant/wake" },
  },
  async ({ event, step }) => {
    const { id, userId } = z
      .object({ id: z.string(), userId: z.string() })
      .parse(event.data);
    return step.run("claim-and-verify", () => runDue(id, userId));
  },
);

export async function sweep() {
  const now = new Date();
  await db.$transaction([
    db.$executeRaw`UPDATE assistant_tasks SET scope=scope - 'notes' WHERE kind='work' AND scope ? 'notes' AND "expiresAt" <= ${now}`,
    db.assistantRun.updateMany({
      where: {
        endedAt: null,
        state: "running",
        task: { expiresAt: { lte: now } },
      },
      data: { state: "canceled", endedAt: now },
    }),
    db.assistantTask.updateMany({
      where: {
        kind: { not: "approval" },
        state: "verifying",
        expiresAt: { lte: now },
      },
      data: { state: "canceled", result: "Expired", version: { increment: 1 } },
    }),
    db.assistantTask.updateMany({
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
      where: {
        status: { in: ["pending", "approved"] },
        expiresAt: { lte: now },
      },
      data: { status: "expired", resolvedAt: now },
    }),
    db.assistantRun.updateMany({
      where: {
        state: "verifying",
        startedAt: { lt: new Date(Date.now() - 300000) },
        endedAt: null,
      },
      data: { state: "failed", endedAt: now },
    }),
    db.assistantTask.updateMany({
      where: {
        kind: "approval",
        state: "verifying",
        updatedAt: { lt: new Date(Date.now() - 300000) },
      },
      data: {
        state: "failed",
        result: "Outcome uncertain. Check the provider before retrying.",
      },
    }),
    db.pendingAction.updateMany({
      where: {
        status: "executing",
        claimedAt: { lt: new Date(Date.now() - 300000) },
      },
      data: { status: "uncertain", resolvedAt: now },
    }),
  ]);
  return db.assistantTask.findMany({
    where: due(now),
    select: { id: true, userId: true },
    orderBy: { wakeAt: "asc" },
    take: 200,
  });
}
export const assistantClock = inngest.createFunction(
  { id: "assistant-clock", triggers: { cron: "* * * * *" } },
  async ({ step }) => {
    const tasks = await step.run("due", sweep);
    if (tasks.length)
      await step.sendEvent(
        "resume",
        tasks.map((data) => ({ name: "assistant/wake", data })),
      );
    const notices = await step.run("outbox", () =>
      db.assistantEvent.findMany({
        where: { delivery: "queued" },
        orderBy: { createdAt: "asc" },
        take: 100,
        select: { id: true, task: { select: { userId: true } } },
      }),
    );
    if (notices.length)
      await step.sendEvent(
        "notify",
        notices.map((row) => ({
          name: "assistant/notify",
          data: { id: row.id, userId: row.task.userId },
        })),
      );
    const mail = await step.run("unsent", () =>
      db.scheduledEmail.findMany({
        where: { status: "scheduled", sendAt: { lte: new Date() } },
        take: 100,
        select: { id: true, userId: true },
      }),
    );
    if (mail.length)
      await step.sendEvent(
        "recover-scheduled",
        mail.map((row) => ({
          name: "email/scheduled.send",
          data: { scheduledId: row.id, userId: row.userId },
        })),
      );
  },
);
