import { mailStatus, retryWatch } from "@/server/scale/mail-status";
import { liveSession, ownerScope } from "@/server/privacy/access";
import { editMemory, memories, forget } from "@/server/memory/records";
import { z } from "zod";
import {
  createTRPCRouter,
  protectedProcedure as user,
  accountProcedure,
} from "@/server/api/trpc";
import {
  availableReceipt,
  requestReceiptCheck,
} from "@/server/agent/receipt-check";
import { configureRoutine, routineAction, routineView } from "@/server/agent/report-routines";
import { nextReminder, nextLocalRun } from "@/lib/routine";
import { ciRecheckKind } from "@/lib/developer-request";
import { goalInput, zone } from "@/lib/goal";
import { isGraph } from "@/server/agent/workflow";
import { compilePlan, clearReportNotes } from "@/server/agent/report-plan";
import { day, routineKey, schedule } from "@/server/agent/goals";
import {
  daysOffLabel,
  daysOffScope,
  parseDaysOff,
} from "@/server/agent/days-off";
import {
  calendarScopes,
  hoursScope,
  parseHours,
  withSavedDays,
} from "@/server/agent/working-hours";

const text = z.string().trim().min(1).max(500);
// A private CI check can only be viewed or canceled in its original chat.
const activityKind = { not: ciRecheckKind };
export const assistantRouter = createTRPCRouter({
  routine: user.input(routineAction).mutation(({ ctx, input }) =>
    configureRoutine({ userId: ctx.userId, workspace: ctx.orgId }, input),
  ),
  list: user.query(async ({ ctx }) => {
    const userId = ctx.userId;
    const tenant = {
      userId,
      kind: activityKind,
      ...(await ownerScope(userId, ctx.orgId)),
    };
    const [tasks, prefs, events] = await Promise.all([
      ctx.db.assistantTask.findMany({
        where: {
          ...tenant,
          NOT: { kind: "mail_review", events: { none: { seen: false } } },
        },
        orderBy: { updatedAt: "desc" },
        take: 150,
      }),
      ctx.db.userPreference.findUnique({
        where: { userId },
        select: {
          deliveryLinkId: true,
          notify: true,
          scheduledMailAlerts: true,
          recall: true,
          timeZone: true,
        },
      }),
      ctx.db.assistantEvent.findMany({
        where: { task: tenant, seen: false },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { id: true, message: true, taskId: true, delivery: true },
      }),
    ]);
    // Never push the controls for a live routine off the activity page.
    // A space has at most 16 open reports, including drafts.
    if (tasks.length === 150) {
      const controls = await ctx.db.assistantTask.findMany({
        where: {
          ...tenant,
          kind: "routine",
          id: { notIn: tasks.map((task) => task.id) },
          state: { in: ["waiting_for_approval", "waiting_for_event", "running"] },
          expiresAt: { gt: new Date() },
        },
        orderBy: { updatedAt: "desc" },
        take: 16,
      });
      tasks.unshift(...controls);
    }
    const status = await mailStatus(
      userId,
      ctx.orgId,
      tasks
        .filter(
          (t) =>
            t.kind === "reply" && !t.paused && t.state === "waiting_for_event",
        )
        .map((t) => t.id),
    );
    return {
      tasks: tasks.map(({ scope, ...task }) => {
        const safe: Record<string, string | number> =
          task.kind === "routine"
            ? { source: "Hedwigs" }
            : { ...(scope as Record<string, string | number>) };
        delete safe.reportReceived;
        delete safe.account;
        delete safe.accounts;
        delete safe.notes;
        delete safe.plan;
        delete safe.revision;
        delete safe.linkId;
        delete safe.watchKey;
        delete safe.baseline;
        delete safe.lastReleaseCheck;
        delete safe.jobFields;
        delete safe.cityChoices;
        delete safe.failures;
        delete safe.activeSince;
        delete safe.options;
        delete safe.sources;
        delete safe.receipt;
        delete safe.sentReceipt;
        const check = availableReceipt({ ...task, scope });
        return {
          ...task,
          scope: safe,
          routine: routineView({ ...task, scope }),
          watchStatus: status.get(task.id)?.note,
          canRetryWatch: status.get(task.id)?.retry === true,
          canCheckBooking: check?.kind === "create_event",
          canCheckSent: check?.kind === "send_email",
        };
      }),
      prefs,
      events,
    };
  }),
  seen: user
    .input(z.array(z.string()).max(10))
    .mutation(async ({ ctx, input }) =>
      ctx.db.assistantEvent.updateMany({
        where: {
          id: { in: input },
          task: {
            userId: ctx.userId,
            kind: activityKind,
            ...(await ownerScope(ctx.userId, ctx.orgId)),
          },
        },
        data: { seen: true },
      }),
    ),
  add: user
    .input(z.object({ timeZone: zone, spec: goalInput }))
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.userId;
      await ctx.db.user.upsert({
        where: { id: userId },
        create: { id: userId },
        update: {},
      });
      const { id } = await schedule(
        { userId, workspace: ctx.orgId ?? null, timeZone: input.timeZone },
        input.spec,
      );
      return { id };
    }),
  change: user
    .input(
      z.object({
        id: z.string(),
        version: z.number().int(),
        action: z.enum([
          "cancel",
          "activate",
          "pause",
          "resume",
          "edit",
          "recheck",
        ]),
        goal: text.optional(),
        at: z.string().datetime().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { action, id, version } = input;
      const userId = ctx.userId;
      const where = {
        id,
        userId,
        kind: activityKind,
        ...(await ownerScope(userId, ctx.orgId)),
        version,
        expiresAt: { gt: new Date() },
      };
      const current = await ctx.db.assistantTask.findFirstOrThrow({ where });
      if (current.kind === "routine") throw Error("Use the tested routine controls.");
      if (action === "recheck") {
        if (current.kind === "reply") {
          if (!(await retryWatch(current)))
            throw Error("This watch cannot be retried. Refresh Activity.");
          return { id };
        }
        if (!(await requestReceiptCheck(current)))
          throw Error("This check is no longer available. Refresh Activity.");
        return { id };
      }
      if (
        current.kind === "approval" &&
        (action !== "cancel" || current.state !== "queued")
      )
        throw Error("Review the exact draft instead.");
      if (current.kind === "reminder" && !current.wakeAt && action !== "cancel")
        throw Error("Answer the time question in chat.");
      if (
        current.kind === "work" &&
        (action === "pause" || action === "resume") &&
        current.wakeAt &&
        ["running", "waiting_for_event", "queued"].includes(current.state)
      ) {
        return ctx.db.$transaction(async (tx) => {
          const scope = current.scope as Record<string, string>;
          const sources = z.array(z.string()).parse(scope.sources ?? []);
          const row = await tx.assistantTask.update({
            where: {
              ...where,
              state: current.state,
              paused: action === "resume",
            },
            data: {
              ...(action === "resume" &&
                !isGraph(scope) && {
                  scope: {
                    ...scope,
                    plan: compilePlan(sources, current.version + 1),
                  },
                }),
              state: "waiting_for_event",
              paused: action === "pause",
              leaseUntil: null,
              wakeAt:
                action === "resume"
                  ? new Date(Math.max(Date.now(), current.wakeAt!.getTime()))
                  : current.wakeAt,
              version: { increment: 1 },
            },
            select: { id: true },
          });
          await tx.assistantRun.updateMany({
            where: { taskId: id, endedAt: null },
            data: { endedAt: new Date(), state: "canceled" },
          });
          return row;
        });
      }
      if (current.kind === "work" && action !== "cancel")
        throw Error("Only cancellation is available for reports.");
      if (action === "cancel") {
        return ctx.db.$transaction(async (tx) => {
          await tx.assistantTask.update({
            where: {
              ...where,
              state: {
                in: [
                  "queued",
                  "running",
                  "waiting_for_event",
                  "waiting_for_approval",
                  "verifying",
                ],
              },
            },
            data: {
              state: "canceled",
              ...(current.kind === "work" && {
                scope: clearReportNotes(current.scope),
              }),
              version: { increment: 1 },
              paused: false,
            },
          });
          if (current.kind === "approval")
            await tx.pendingAction.updateMany({
              where: { taskId: id, userId, status: "approved" },
              data: { status: "canceled", resolvedAt: new Date() },
            });
          await tx.assistantRun.updateMany({
            where: { taskId: id, endedAt: null },
            data: { state: "canceled", endedAt: new Date() },
          });
          return { id };
        });
      }
      const wakeAt = input.at ? new Date(input.at) : undefined;
      if (
        wakeAt &&
        (!["reminder", "subscription"].includes(current.kind) ||
          wakeAt <= new Date() ||
          wakeAt >= current.expiresAt)
      )
        throw Error("Choose a future date before expiry.");
      const scope = current.scope as Record<string, string>;
      const cadence = goalInput.shape.cadence.parse(scope.cadence);
      let nextWake: Date | undefined;
      if (current.kind === "briefing" && (action === "resume" || action === "activate")) {
        nextWake = nextLocalRun("daily", 9, 0, current.timeZone);
        if (nextWake >= current.expiresAt) throw Error("That brief has ended.");
      }
      if (cadence && scope.at && current.kind === "reminder") {
        if (input.at) {
          if (
            nextReminder(
              cadence,
              input.at,
              current.timeZone,
              new Date(+new Date(input.at) - 1),
            ).toISOString() !== new Date(input.at).toISOString()
          )
            throw Error("Choose a time on a matching weekday.");
        } else if (action === "resume" || action === "activate") {
          nextWake =
            new Date(scope.at) > new Date()
              ? new Date(scope.at)
              : nextReminder(cadence, scope.at, current.timeZone);
          if (nextWake >= current.expiresAt)
            throw Error("That schedule has ended.");
        }
      }
      return ctx.db.assistantTask.update({
        where: {
          ...where,
          state:
            action === "activate"
              ? "waiting_for_approval"
              : "waiting_for_event",
        },
        data: {
          version: { increment: 1 },
          ...(action === "edit"
            ? {
                goal: input.goal,
                wakeAt:
                  current.kind === "subscription" && wakeAt
                    ? new Date(Math.max(Date.now(), wakeAt.getTime() - day))
                    : wakeAt,
                scope: {
                  ...scope,
                  ...(cadence &&
                    scope.at && {
                      watchKey: routineKey(
                        current.timeZone,
                        cadence,
                        input.at ?? scope.at,
                        input.goal ?? current.goal,
                        scope.until,
                      ),
                    }),
                  goal: input.goal ?? current.goal,
                  at: input.at ?? scope.at,
                },
              }
            : {
                ...(nextWake && { wakeAt: nextWake }),
                paused: action === "pause",
                state: "waiting_for_event",
                ...(current.kind === "reply" &&
                  (action === "activate" ||
                    (action === "resume" && current.paused)) && {
                    scope: { ...scope, activeSince: Date.now() },
                  }),
              }),
        },
        select: { id: true },
      });
    }),
  preferences: user
    .input(
      z.object({
        deliveryLinkId: z.string().nullable().optional(),
        notify: z.boolean().optional(),
        scheduledMailAlerts: z.boolean().optional(),
        recall: z.boolean().optional(),
        timeZone: zone.optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.userId;
      await ctx.db.user.upsert({
        where: { id: userId },
        create: { id: userId },
        update: {},
      });
      if (input.deliveryLinkId)
        await ctx.db.channelLink.findFirstOrThrow({
          where: { userId, id: input.deliveryLinkId },
        });
      return ctx.db.$transaction(async (tx) => {
        const prefs = await tx.userPreference.upsert({
          where: { userId },
          create: { userId, ...input },
          update: input,
        });
        // Revoking a destination must also retire notifications held overnight.
        // Re-selecting the same chat later never replays those events.
        if (input.deliveryLinkId !== undefined)
          await tx.assistantEvent.updateMany({
            where: {
              task: { userId },
              delivery: { in: ["queued", "summary_queued"] },
              ...(input.deliveryLinkId && {
                deliveryLinkId: { not: input.deliveryLinkId },
              }),
            },
            data: { delivery: "skipped" },
          });
        if (input.scheduledMailAlerts === false)
          await tx.assistantEvent.updateMany({
            where: { task: { userId, kind: "mail_review" }, seen: false },
            data: { seen: true },
          });
        return prefs;
      });
    }),
  // Preserve the empty/zero privacy response for unavailable memory scopes.
  memories: accountProcedure.query(async ({ ctx }) => {
    const current = () => liveSession(ctx.userId, ctx.orgId);
    const epoch = await current();
    if (!epoch) return [];
    const rows = await memories({
      userId: ctx.userId,
      workspace: ctx.orgId ?? null,
    });
    return epoch === (await current()) ? rows : [];
  }),
  memoryScope: user.query(({ ctx }) => ({ workspace: Boolean(ctx.orgId) })),
  remember: user
    .input(
      z.object({
        id: z.string().optional(),
        kind: z.enum([
          "fact",
          "preference",
          "project",
          "interest",
          "decision",
          "episode",
          "procedure",
        ]),
        version: z.number().int().nonnegative().optional(),
        audience: z.enum(["personal", "shared", "workspace"]).optional(),
        days: z.number().int().min(0).max(365).optional(),
        candidate: z.boolean().optional(),
        semantic: z.boolean().optional(),
        text,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.userId;
      const data = { text: input.text, kind: input.kind, source: "settings" };
      if (input.id) {
        const current = await ctx.db.assistantMemory.findUniqueOrThrow({
          where: {
            id: input.id,
            userId,
            ...(ctx.orgId && { scope: { notIn: calendarScopes } }),
          },
          select: { scope: true, text: true },
        });
        const { scope } = current;
        if (!calendarScopes.includes(scope))
          return editMemory({ userId, workspace: ctx.orgId ?? null }, input);
        if (scope === daysOffScope) {
          const dates = parseDaysOff(input.text);
          if (!dates)
            throw Error(
              "Use up to 32 dates in YYYY-MM-DD format, separated by commas.",
            );
          data.kind = "preference";
          data.text = daysOffLabel(dates);
        }
        if (scope === hoursScope) {
          const hours = parseHours(input.text);
          if (!hours)
            throw Error(
              "Use hours like 09:00–17:00 Mon–Fri or 09:00–17:00 daily.",
            );
          const updated = withSavedDays(hours, current.text);
          if (!updated)
            throw Error(
              "Include each day's hours, like Mon–Thu 09:00–17:00 and Fri 09:00–13:00.",
            );
          data.kind = "preference";
          data.text = "Working hours " + updated.label;
        }
        return ctx.db.assistantMemory.update({
          where: {
            id: input.id,
            userId,
            scope,
            ...(calendarScopes.includes(scope) && { text: current.text }),
          },
          data,
        });
      }
      return editMemory({ userId, workspace: ctx.orgId ?? null }, input);
    }),
  forget: accountProcedure
    .input(
      z.union([
        z.string(),
        z.object({ id: z.string(), version: z.number().int().nonnegative() }),
      ]),
    )
    .mutation(async ({ ctx, input }) =>
      !(await liveSession(ctx.userId, ctx.orgId))
        ? { count: 0 }
        : forget(
            { userId: ctx.userId, workspace: ctx.orgId ?? null },
            typeof input === "string" ? input : input.id,
            typeof input === "string" ? undefined : input.version,
          ),
    ),
});
