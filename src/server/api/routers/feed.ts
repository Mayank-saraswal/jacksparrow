import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { createTRPCRouter, protectedProcedure } from "@/server/api/trpc";
import { inboxInsights } from "@/inngest/jobs/insight";

export const feedRouter = createTRPCRouter({
  getInsights: protectedProcedure
    .input(z.object({ limit: z.number().int().min(1).max(50).default(6) }))
    .query(({ ctx, input }) => inboxInsights(ctx.userId, input)),
  getInsightByEntityId: protectedProcedure
    .input(
      z.object({
        plugin: z.literal("gmail"),
        pluginEntityId: z.string().min(1).max(512),
      }),
    )
    .query(
      async ({ ctx, input }) =>
        (
          await inboxInsights(ctx.userId, {
            thread: input.pluginEntityId,
            limit: 1,
          })
        )[0] ?? null,
    ),
  // Only the display hint changes. Provider writes still require approval.
  dismissInsight: protectedProcedure
    .input(z.object({ id: z.string().min(1).max(128) }))
    .mutation(async ({ ctx, input }) => {
      const [visible] = await inboxInsights(ctx.userId, {
        item: input.id,
        limit: 1,
      });
      if (!visible)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "This update is no longer available.",
        });
      await ctx.db.auditLog.createMany({
        data: [
          {
            id: "insight-dismiss-" + visible.id,
            actorUserId: ctx.userId,
            action: "insight.dismissed",
            targetType: "sync_item",
            targetId: visible.id,
          },
        ],
        skipDuplicates: true,
      });
      return { ok: true };
    }),
});
