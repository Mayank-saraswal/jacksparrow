import "server-only";
import { signalReport } from "./report-routines";
import { activityLabel } from "@/lib/activity-label";
import { reminderCursor } from "./follow-up";
import { quietPrefix, summaryReminderPrefix } from "./quiet-hours";
import { isIncomingGmail } from "@/server/mail/gmail-reply";
import { createHash } from "node:crypto";
import { db } from "@/server/db";
import { inngest } from "@/inngest/client";
import {
  cityAlertInput,
  goalInput,
  jobLink,
  localParts,
  openingKey,
  zone,
  type CityAlert,
  type Goal,
} from "@/lib/goal";
import { nextLocalRun, nextReminder } from "@/lib/routine";
import { graphBudget, makePlan, wantsGraph } from "./workflow";
import { compilePlan, reportGroups, clearReportNotes } from "./report-plan";
import {
  reportBindings,
  type ReportChoice,
  choiceFor,
  reportChoice,
} from "./read-grants";
import { accountKey } from "./binding";
import type { Tx } from "@/server/bots/rooms";
import type { AssistantTask } from "../../../generated/prisma";

export type Identity = {
  userId: string;
  timeZone: string;
  conversationId?: string;
  workspace?: string | null;
};
export const day = 86400000;
const maxAge = 366 * day;
export function routineKey(
  timeZone: string,
  cadence: NonNullable<Goal["cadence"]>,
  at: string,
  goal: string,
  until?: string,
) {
  const { hour, minute } = localParts(new Date(at), timeZone);
  return createHash("sha256")
    .update(JSON.stringify([timeZone, cadence, hour, minute, goal, until]))
    .digest("hex");
}

async function prepareSchedule(
  identity: Identity,
  input: Goal & { cityAlert?: CityAlert },
  review = false,
  fromCityWatch?: { id: string; version: number },
) {
  const { userId } = identity;
  zone.parse(identity.timeZone);
  const spec = goalInput.parse(input);
  const { kind, goal, threadId, company, jobId, cents } = spec;
  // Only the explicit chat command supplies this condition. Keep it out of
  // the model tool schema and require the usual activation before polling.
  const cityAlert = cityAlertInput.optional().parse(input.cityAlert);
  if (fromCityWatch && (!cityAlert || identity.workspace))
    throw Error("Invalid city choice.");
  if (
    cityAlert &&
    (!review ||
      kind !== "opening" ||
      (spec.board !== "lever" && spec.board !== "lever-eu"))
  )
    throw Error("Activate a location alert for one Lever opening.");
  const now = Date.now();
  const expiresAt = new Date(spec.until ?? now + maxAge);
  if (expiresAt.getTime() <= now || expiresAt.getTime() > now + maxAge)
    throw Error("Choose an end date within a year.");
  let wakeAt: Date | null = new Date(spec.at ?? 0);
  let account: string | undefined;
  let source = "clock";
  if (spec.cadence) {
    if (kind !== "reminder" || spec.everyHours || !spec.at)
      throw Error("Select one reminder schedule and a start time.");
    const first = nextReminder(
      spec.cadence,
      spec.at,
      identity.timeZone,
      new Date(wakeAt.getTime() - 1),
    );
    if (first.getTime() !== wakeAt.getTime())
      throw Error("The first reminder must match the selected day and minute.");
  }
  if (kind === "briefing") {
    source = "personal activity";
    wakeAt = nextLocalRun("daily", 9, 0, identity.timeZone, new Date(now));
    if (wakeAt >= expiresAt)
      throw Error("Choose an end date after the next 9 AM brief.");
  } else if (kind === "release") {
    if (!spec.repository) throw Error("Select a public GitHub repository");
    source = "GitHub releases";
    spec.everyHours = 24;
    wakeAt = new Date(now);
  } else if (kind === "document") {
    if (!spec.documentId) throw Error("Choose a Google Doc.");
    source = "googledocs";
    account = await accountKey(userId, source);
    spec.everyHours = 24;
    wakeAt = new Date(now);
  } else if (kind === "reply") {
    if (!threadId) throw Error("Select an email thread.");
    source = "gmail";
    account = await accountKey(userId, source);
    wakeAt = null;
  } else if (kind === "opening") {
    if (!jobLink(spec.board, company, jobId))
      throw Error(
        "Provide a Greenhouse, Lever, Ashby or SmartRecruiters job URL.",
      );
    source = spec.board ?? "greenhouse";
    spec.everyHours = 24;
    wakeAt = new Date(now);
  } else {
    if (
      wakeAt.getTime() <= now ||
      wakeAt >= expiresAt ||
      (kind === "subscription" && !cents)
    )
      throw Error(
        "Choose a future date and include the renewal amount for subscriptions.",
      );
  }
  if (kind === "subscription" && wakeAt)
    wakeAt = new Date(Math.max(now, wakeAt.getTime() - day));
  const recurring =
    kind === "briefing" ||
    kind === "subscription" ||
    kind === "opening" ||
    Boolean(spec.everyHours ?? spec.cadence);
  const watchKey =
    spec.cadence && spec.at
      ? routineKey(identity.timeZone, spec.cadence, spec.at, goal, spec.until)
      : kind === "reply"
        ? createHash("sha256")
            .update(
              JSON.stringify([account, threadId, spec.sender?.toLowerCase()]),
            )
            .digest("hex")
        : kind === "opening"
          ? openingKey(jobLink(spec.board, company, jobId)!, cityAlert)
          : kind === "release"
            ? "release:" + spec.repository
            : kind === "document"
              ? createHash("sha256")
                  .update(
                    JSON.stringify([
                      account,
                      spec.documentId,
                      spec.phrase?.toLowerCase(),
                    ]),
                  )
                  .digest("hex")
              : undefined;
  const scope = {
    watchKey,
    ...spec,
    cityAlert,
    source,
    account,
    stop: cityAlert
      ? (cityAlert.mode === "listed"
          ? "first listing in "
          : "verified removal from ") +
        cityAlert.label +
        ", closure or expiry"
      : kind === "document" && spec.phrase
        ? "first phrase match or expiry"
        : kind === "opening"
          ? "closed or expired"
          : kind === "reply"
            ? "first inbound reply"
            : recurring
              ? "expiry or check limit"
              : "first delivery",
  };
  const data = {
    ...identity,
    goal,
    kind,
    scope,
    expiresAt,
    wakeAt,
    budget: recurring ? 366 : 3,
    state: review
      ? ("waiting_for_approval" as const)
      : ("waiting_for_event" as const),
  };
  return data;
}

// The atomic chat writer must use the same validation, scope, expiry and
// activity budget as ordinary reminder creation. Never accepts a tool spec.
export function prepareReminder(identity: Identity, goal: string, at: Date) {
  return prepareSchedule(identity, {
    kind: "reminder",
    goal,
    at: at.toISOString(),
  });
}

export async function schedule(
  identity: Identity,
  input: Goal & { cityAlert?: CityAlert },
  review = false,
  fromCityWatch?: { id: string; version: number },
) {
  const { userId } = identity;
  const data = await prepareSchedule(identity, input, review, fromCityWatch);
  const {
    kind,
    scope: { watchKey },
  } = data;
  if (kind !== "briefing" && !watchKey)
    return db.assistantTask.create({ data });
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${userId} FOR UPDATE`;
    if (fromCityWatch) {
      // Hold the originating version until the inactive proposal is saved.
      const at = new Date();
      const [watch] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM assistant_tasks WHERE user_id=${userId}
          AND id=${fromCityWatch.id} AND version=${fromCityWatch.version}
          AND workspace IS NULL AND kind='opening' AND NOT paused
          AND state='waiting_for_event' AND "expiresAt" > ${at} AND "wakeAt" > ${at}
        FOR SHARE`;
      if (!watch) throw Error("The source watch changed.");
    }
    const existing = await tx.assistantTask.findFirst({
      where: {
        userId,
        kind,
        workspace: identity.workspace ?? null,
        ...(watchKey && { scope: { path: ["watchKey"], equals: watchKey } }),
        expiresAt: { gt: new Date() },
        state: { notIn: ["completed", "failed", "canceled"] },
      },
    });
    if (existing) return existing;
    return tx.assistantTask.create({ data });
  });
}
// Only the originating request can expand a report's read scope.
export const restrictsAccess = (text: string) =>
  /\b(?:do not|don['’]?t|without|except|excluding|exclude|avoid|never|skip|no access|not (?:my|the|using)|mat (?:dekh\w*|kar\w*|padh\w*)|nahi(?:n)? (?:dekh\w*|kar\w*|padh\w*))\b/i.test(
    text,
  );

export function requestedSources(text: string) {
  const patterns: Record<string, RegExp> = {
    mail: /\b(?:google contacts|my contacts|address book)\b/i.test(text)
      ? /\b(gmail|inbox|outlook)\b/i
      : /\b(mail|emails?|gmail|inbox|outlook)\b/i,
    googlecalendar: /\b(calendar|schedule|agenda)\b/i,
    googlecontacts: /\b(?:google contacts|my contacts|address book)\b/i,
    googleslides: /\b(?:google slides|docs\.google\.com\/presentation)\b/i,
    googledrive: /\b(?:google drive|my drive|drive\.google\.com)\b/i,
    googledocs: /\b(?:google docs?|docs\.google\.com\/document)\b/i,
    googlesheets: /\b(?:google sheets?|docs\.google\.com\/spreadsheets)\b/i,
    notion: /\bnotion\b/i,
    fireflies: /\bfireflies\b/i,
    tasks: /\b(todoist|asana)\b/i,
    hubspot: /\bhubspot\b/i,
  };
  return Object.keys(patterns).filter((key) => patterns[key]!.test(text));
}
// These questions have no wake time or account access. An explicit fresh
// user choice can only narrow a pair of apps in the original request.
export async function askSource(identity: Identity, goal: string) {
  const choice = choiceFor(goal);
  if (!identity.conversationId || !choice) throw Error("No provider choice");
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${identity.userId} FOR UPDATE`;
    await tx.assistantTask.updateMany({
      where: {
        userId: identity.userId,
        conversationId: identity.conversationId,
        kind: "work",
        state: "waiting_for_event",
        wakeAt: null,
      },
      data: { state: "canceled", version: { increment: 1 } },
    });
    await tx.assistantTask.create({
      data: {
        ...identity,
        goal,
        kind: "work",
        state: "waiting_for_event",
        expiresAt: new Date(Date.now() + 900000),
        scope: {
          source: "Awaiting " + choice + " selection",
          choice,
          stop: "reply or 15 minutes",
        },
      },
    });
  });
  const names = choice === "mailbox" ? "Gmail or Outlook" : "Todoist or Asana";
  return (
    "Select one " +
    choice +
    " for this report. Reply with " +
    names +
    " in this chat within 15 minutes, or say “cancel report”."
  );
}

export async function chooseSource(identity: Identity, text: string) {
  if (!identity.conversationId) return;
  const response =
    /^(?:use |only )?(gmail|outlook|todoist|asana|cancel report)(?: only)?[.!]?$/i.exec(
      text,
    );
  if (!response) return;
  const answer = response[1]!.toLowerCase();
  const where = {
    userId: identity.userId,
    workspace: identity.workspace ?? null,
    conversationId: identity.conversationId,
    kind: "work",
    state: "waiting_for_event" as const,
    wakeAt: null,
    paused: false,
    expiresAt: { gt: new Date() },
  };
  const task = await db.assistantTask.findFirst({
    where,
    orderBy: { createdAt: "desc" },
  });
  if (!task)
    return "There’s no open report question here. Send the full request to start a new report.";
  if (answer === "cancel report") {
    const { count } = await db.assistantTask.updateMany({
      where: { ...where, id: task.id, version: task.version },
      data: { state: "canceled", version: { increment: 1 } },
    });
    return count
      ? "I canceled this report."
      : "The report changed. Check Activity.";
  }
  if (/\bonly\b/i.test(text) && requestedSources(task.goal).length > 1)
    return "This report includes other apps. Send a fresh report request naming just the one app you want me to use.";
  const selected = reportChoice.parse(answer);
  const required = choiceFor(task.goal);
  if (
    required !==
      (selected === "gmail" || selected === "outlook"
        ? "mailbox"
        : "task app") ||
    required !== (task.scope as Record<string, string>).choice
  )
    return "Please choose one of the two apps I asked about.";
  try {
    await enqueue(identity, task.goal, { task, selected });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Reconnect "))
      return (
        error.message + " You can answer the same question until it expires."
      );
    if (error instanceof Error && error.message.startsWith("Select "))
      return "Please send a new request naming one mailbox and one task app.";
    throw error;
  }
  return (
    "I’ve queued the report with " +
    selected +
    " selected. You can follow it in Activity."
  );
}

export async function enqueue(
  identity: Identity,
  goal: string,
  choice?: { task: AssistantTask; selected: ReportChoice },
) {
  const sources = requestedSources(goal);
  if (restrictsAccess(goal)) throw Error("Clarify scope first");
  const accounts = await reportBindings(
    identity,
    goal,
    sources,
    choice?.selected,
  );
  const stages = reportGroups(sources).length;
  const graph = wantsGraph(goal);
  const steps = !graph && stages > 1 ? stages + 1 : 1;
  const data = {
    ...identity,
    kind: "work",
    state: "queued" as const,
    budget: graph ? graphBudget : steps + 2,
    goal,
    scope: {
      source: sources.join(", ") || "conversation only",
      sources,
      accounts,
      stop: "one report",
      plan: graph
        ? makePlan({ ...identity, goal }, sources, accounts, choice?.selected)
        : compilePlan(sources, choice ? choice.task.version + 2 : 1),
      steps,
      progress: 0,
      selected: choice?.selected,
    },
    wakeAt: new Date(),
    expiresAt: new Date(Date.now() + 3600000),
  };
  const task = choice
    ? await db.assistantTask.update({
        where: {
          id: choice.task.id,
          userId: identity.userId,
          conversationId: identity.conversationId,
          workspace: identity.workspace ?? null,
          version: choice.task.version,
          state: "waiting_for_event",
          wakeAt: null,
          paused: false,
          expiresAt: { gt: new Date() },
        },
        data: { ...data, version: { increment: 1 } },
      })
    : await db.assistantTask.create({ data });
  await wakeReport(task);
  return task;
}
export async function wakeReport(task: Pick<AssistantTask, "id" | "userId">) {
  // The indexed due row is the outbox. The minute sweep retries a lost dispatch.
  await inngest
    .send({
      name: "assistant/wake",
      data: { id: task.id, userId: task.userId },
    })
    .catch(() => undefined);
}

type ReplyEvidence = {
  source?: {
    id: string;
    revision: string;
    claim?: { id: string; attempt: number };
  };
  cursor?: { version: number; binding: string };
};
export async function onReply(
  input: ReplyEvidence & {
    accountId: string;
    userId: string;
    threadId: string;
    sender: string;
    messageId: string;
    at: Date;
    labels: string[];
  },
) {
  if (
    !input.accountId ||
    !input.messageId ||
    !input.threadId ||
    !isIncomingGmail(input.sender, input.at, input.labels)
  )
    return 0;
  const tasks = await db.assistantTask.findMany({
    where: {
      userId: input.userId,
      kind: "reply",
      state: "waiting_for_event",
      paused: false,
      scope: { path: ["threadId"], equals: input.threadId },
      createdAt: { lt: input.at },
      expiresAt: { gt: new Date() },
    },
  });
  if (!tasks.length) return 0;
  // A replay can refer to an entity loaded before a disconnect/relink.
  const account = await db.corsairAccount.findFirst({
    where: {
      id: input.accountId,
      tenantId: input.userId,
      integration: { name: "gmail" },
    },
    select: { updatedAt: true },
  });
  if (!account) return 0;
  const key = await accountKey(input.userId, "gmail").catch(() => null);
  let matched = 0;
  for (const task of tasks) {
    const scope = task.scope as Record<string, string>;
    if (Number(scope.activeSince ?? 0) >= input.at.getTime()) continue;
    if (
      task.workspace &&
      !(await db.membership.findFirst({
        where: { userId: task.userId, orgId: task.workspace },
        select: { userId: true },
      }))
    ) {
      await settle(task, "failed", null, "membership");
      continue;
    }
    if (
      scope.sender &&
      scope.sender.toLowerCase() !== input.sender.toLowerCase()
    )
      continue;
    if (input.cursor && key !== input.cursor.binding) continue;
    if (!key || key !== scope.account) {
      await settle(task, "failed", null, "connection");
      continue;
    }
    matched += await settle(
      task,
      "completed",
      "New reply from " +
        input.sender +
        " · https://mail.google.com/mail/u/0/#inbox/" +
        encodeURIComponent(input.threadId),
      "gmail:" + input.messageId,
      null,
      undefined,
      undefined,
      {
        id: input.accountId,
        receivedAt: input.at,
        updatedAt: account.updatedAt,
        source: input.source,
        cursor: input.cursor,
      },
    );
  }
  return matched;
}

export function settle(
  task: AssistantTask,
  state: "failed" | "completed" | "waiting_for_event",
  message: string | null,
  key: string,
  wakeAt: Date | null = null,
  baseline?: string,
  failures?: number,
  origin?: ReplyEvidence & {
    id: string;
    updatedAt: Date;
    receivedAt: Date;
    // Atomic in-app projection. This receipt cannot initiate linked delivery
    // or fulfill the separate after-reply report contract.
    privateReceipt?: (tx: Tx) => Promise<void>;
  },
) {
  return db.$transaction(async (tx) => {
    if (origin) {
      const match = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM corsair_accounts WHERE id=${origin.id} AND tenant_id=${task.userId} AND date_trunc('milliseconds',updated_at)=${origin.updatedAt} FOR SHARE`;
      if (!match.length) return 0;
      if (origin.source) {
        const source = origin.source;
        const [current] = await tx.$queryRaw<
          unknown[]
        >`SELECT 1 FROM corsair_entities e JOIN corsair_accounts a ON e.account_id=a.id
        WHERE e.account_id=${origin.id} AND e.id=${source.id} AND feed_revision(e,a)=${source.revision} FOR SHARE OF e`;
        if (!current) return 0;
        if (source.claim) {
          const [live] = await tx.$queryRaw<
            unknown[]
          >`SELECT 1 FROM assistant_sync_outbox
            WHERE id=${source.claim.id} AND repairs=${source.claim.attempt} AND applied_at IS NULL AND repair_at>clock_timestamp() FOR SHARE`;
          if (!live) return 0;
        }
      }
      if (origin.cursor) {
        const [held] = await tx.$queryRaw<
          unknown[]
        >`SELECT 1 FROM assistant_mail_cursor
         WHERE account_id=${origin.id} AND version=${origin.cursor.version} AND binding=${origin.cursor.binding}
         AND outcome='checking' AND ready_at>clock_timestamp() FOR SHARE`;
        if (!held) return 0;
      }
      const [visible] = await tx.$queryRaw<
        unknown[]
      >`SELECT 1 WHERE privacy_valid(${task.userId},${task.workspace},${task.createdAt})`;
      if (!visible) return 0;
      if (task.conversationId) {
        const conv = await tx.chatConversation.findFirst({
          where: {
            id: task.conversationId,
            userId: task.userId,
            workspace: task.workspace,
          },
          select: { id: true },
        });
        if (!conv || conv.id.startsWith("bot-")) return 0;
      }
      // Sender-specific and whole-thread watches may share a destination.
      // Serialize this one occurrence, never distinct audiences or messages.
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${JSON.stringify([task.userId, task.workspace, task.conversationId, key])},618))`;
      if (
        await tx.assistantEvent.findFirst({
          where: {
            key,
            task: {
              userId: task.userId,
              workspace: task.workspace,
              conversationId: task.conversationId,
              kind: "reply",
              scope: {
                path: ["account"],
                equals: (task.scope as { account: string }).account,
              },
            },
          },
          select: { id: true },
        })
      )
        message = null;
    }
    if (task.kind === "reply" && !origin?.privateReceipt) {
      // Serialize legacy cache/poll completion against enrollment. Once a
      // revision is privately bound it must not fall back to linked delivery.
      await tx.$queryRaw`SELECT 1 FROM assistant_tasks WHERE id=${task.id} FOR UPDATE`;
      const [owned] = await tx.$queryRaw<unknown[]>`SELECT 1 FROM gmail_subscriptions WHERE task_id=${task.id} AND task_version=${task.version} LIMIT 1`;
      if (owned) return 0;
    }
    await origin?.privateReceipt?.(tx);
    const { count } = await tx.assistantTask.updateMany({
      where: {
        id: task.id,
        userId: task.userId,
        version: task.version,
        paused: false,
        state: task.state,
        ...(task.kind === "work" && { leaseUntil: { gt: new Date() } }),
        ...(state !== "failed" && { expiresAt: { gt: new Date() } }),
      },
      data: {
        state,
        result: message ?? task.result,
        ...(origin && !origin.privateReceipt && message && task.kind === "reply" && {
          scope: {
            ...(task.scope as Record<string, string>),
            reportReceived: +origin.receivedAt,
          },
        }),
        version: { increment: 1 },
        leaseUntil: null,
        wakeAt,
        ...(task.kind === "work" &&
          state !== "waiting_for_event" && {
            scope: {
              ...clearReportNotes(task.scope),
              ...(state === "completed" && {
                progress: (task.scope as Record<string, number>).steps ?? 1,
              }),
            },
          }),
        ...((baseline !== undefined || failures !== undefined) && {
          scope: {
            ...(task.scope as Record<string, string>),
            ...(baseline && { baseline }),
            failures: failures ?? 0,
          },
        }),
      },
    });
    if (!count && origin?.privateReceipt) throw Error("Watch changed");
    if (!count) return 0;
    const privateReminder = task.id.startsWith(summaryReminderPrefix);
    const scope = task.scope as { stop?: string; cadence?: string } | null;
    if (message) {
      // Pin the delivery mode at creation. Serialize with preference changes
      // so an opt-out can retire every held item in its transaction.
      const createdAt = new Date();
      const [pref] = origin?.privateReceipt ? [] : await tx.$queryRaw<
        { link: string | null; grouped: boolean }[]
      >`
        SELECT delivery_link_id AS link,
          quiet_summary IS NOT NULL AND public.hedwigs_quiet_at(
            ${createdAt}::timestamptz, quiet_zone, quiet_start, quiet_end
          ) IS TRUE AS grouped
        FROM user_preferences WHERE user_id = ${task.userId} AND NOT ${privateReminder} FOR SHARE`;
      await tx.assistantEvent.create({
        data: {
          taskId: task.id,
          key,
          message,
          createdAt,
          deliveryLinkId: pref?.link,
          delivery: !pref?.link
            ? "in_app"
            : pref.grouped
              ? "summary_queued"
              : "queued",
        },
      });
      if (origin && !origin.privateReceipt && task.kind === "reply")
        await signalReport(tx, task, origin.receivedAt, createdAt);
    }
    if (task.attempts)
      await tx.assistantRun.updateMany({
        where: { taskId: task.id, attempt: task.attempts, endedAt: null },
        data: { state, endedAt: new Date() },
      });
    if (task.conversationId && message) {
      const conv = await tx.chatConversation.findFirst({
        where: { id: task.conversationId, userId: task.userId },
      });
      if (conv)
        await tx.chatConversation.update({
          where: { id: conv.id },
          data: {
            updatedAt: new Date(),
            messages: {
              create: {
                role: "assistant",
                // A fired reminder may be the latest chat turn. This receipt
                // can only answer a status question, never authorize a write.
                summaryAfterId:
                  (state === "completed" || state === "waiting_for_event") &&
                  task.kind === "reminder" &&
                  !task.workspace &&
                  !conv.workspace &&
                  !conv.title.startsWith("channel:") &&
                  key === "wake:" + task.attempts &&
                  message.startsWith("Reminder · ") &&
                  (scope?.stop === "first delivery" || scope?.cadence)
                    ? reminderCursor(
                        { id: task.id, version: task.version + 1 },
                        "status",
                      )
                    : undefined,
                content: privateReminder
                  ? quietPrefix + activityLabel(message)
                  : message,
              },
            },
          },
        });
    }
    return 1;
  });
}
