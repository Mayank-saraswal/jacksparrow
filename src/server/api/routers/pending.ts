import { z } from "zod";
import { createTRPCRouter, protectedProcedure } from "@/server/api/trpc";
import { decide, replaceEmail } from "@/server/agent/approval";
import { accountLabel } from "@/server/agent/binding";
import { summarizePendingAction } from "@/server/agent/pending";
const target = protectedProcedure.input(z.object({ id: z.string() }));
export const pendingRouter = createTRPCRouter({
  list: protectedProcedure.query(async ({ ctx }) => {
    const rows = await ctx.db.pendingAction.findMany({
      where: { userId: ctx.userId, status: "pending" },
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
      where: { userId: ctx.userId, status: "pending" },
    });
  }),

  approve: target.mutation(async ({ ctx, input }) => {
    const row = await ctx.db.pendingAction.findFirstOrThrow({
      where: { userId: ctx.userId, id: input.id, channel: "web" },
      select: { taskId: true },
    });
    if (row.taskId)
      await ctx.db.assistantTask.findFirstOrThrow({
        where: {
          id: row.taskId,
          userId: ctx.userId,
          workspace: ctx.orgId ?? null,
        },
        select: { id: true },
      });
    return decide(ctx.userId, input.id, "approve", "web");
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
