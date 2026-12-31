import type { db } from "@/server/db";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { createTRPCRouter, protectedProcedure } from "@/server/api/trpc";
import { decide, replaceEmail } from "@/server/agent/approval";
import { accountLabel } from "@/server/agent/binding";
import { summarizePendingAction } from "@/server/agent/pending";
async function visible(ctx: {
  db: typeof db;
  userId: string;
  orgId: string | null;
}) {
  if (
    ctx.orgId &&
    !(await ctx.db.membership.findFirst({
      where: { orgId: ctx.orgId, userId: ctx.userId },
      select: { userId: true },
    }))
  )
    return [];
  const tasks = await ctx.db.assistantTask.findMany({
    where: {
      userId: ctx.userId,
      workspace: ctx.orgId,
      kind: "approval",
      state: "waiting_for_approval",
    },
    select: { id: true },
  });
  return tasks.map((row) => row.id);
}
const target = protectedProcedure
  .input(z.object({ id: z.string() }))
  .use(async ({ ctx, input, next }) => {
    const row = await ctx.db.pendingAction.findFirst({
      where: {
        userId: ctx.userId,
        id: input.id,
        status: "pending",
        taskId: { in: await visible(ctx) },
      },
      select: { id: true },
    });
    if (!row) throw Error("Action no longer available");
    return next();
  });
export const pendingRouter = createTRPCRouter({
  list: protectedProcedure.query(async ({ ctx }) => {
    const rows = await ctx.db.pendingAction.findMany({
      where: {
        userId: ctx.userId,
        status: "pending",
        taskId: { in: await visible(ctx) },
      },
      orderBy: { createdAt: "desc" },
    });
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      channel: r.channel,
      draftPayload: r.draftPayload,
      summary: summarizePendingAction(r.kind, r.draftPayload),
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      conversationId: r.conversationId,
      account: accountLabel(r.binding),
    }));
  }),

  count: protectedProcedure.query(async ({ ctx }) => {
    return ctx.db.pendingAction.count({
      where: {
        userId: ctx.userId,
        status: "pending",
        taskId: { in: await visible(ctx) },
      },
    });
  }),

  // Old clients can locate and discard a draft, but only a new, bound
  // conversational response can authorize execution.
  approve: target.mutation(() => {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message:
        "Ask “review draft” in the original chat and reply to that preview.",
    });
  }),
  reject: target.mutation(({ ctx, input }) =>
    decide(ctx.userId, input.id, "reject"),
  ),
  updateDraft: target
    .input(z.object({ draftPayload: z.record(z.string(), z.unknown()) }))
    .mutation(({ ctx, input }) =>
      replaceEmail(ctx.userId, input.id, input.draftPayload),
    ),
});
