import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { createTRPCRouter, accountProcedure } from "@/server/api/trpc";
import { inngest } from "@/inngest/client";
import { audit } from "@/server/audit";
import {
  cancelDeletion,
  deletionStatus,
  deletionVersion,
  scheduleDeletion,
} from "@/server/privacy/erasure";
import { requestExport, exportState } from "@/server/privacy/export";
export const accountRouter = createTRPCRouter({
  deletionStatus: accountProcedure.query(async ({ ctx }) => {
    const status = await deletionStatus(ctx.userId);
    return {
      version: status ? null : await deletionVersion(ctx.userId),
      deletionScheduledAt: status?.deletionScheduledAt ?? null,
      stage: status?.stage,
      reason: status?.reason,
      ticket: status?.ticket,
      cancelable: status?.cancelable ?? false,
    };
  }),
  exportStatus: accountProcedure.query(({ ctx }) => exportState(ctx.userId)),
  exportData: accountProcedure.mutation(async ({ ctx }) => {
    await ctx.db.user.upsert({
      where: { id: ctx.userId },
      create: { id: ctx.userId },
      update: {},
    });
    const ticket = await requestExport(ctx.userId);
    await inngest
      .send({ name: "account/export.requested", data: { ticket } })
      .catch(() => undefined);
    audit(ctx, "export.requested", { orgId: null, targetType: "account" });
    return { ok: true, ticket };
  }),
  requestDeletion: accountProcedure
    .input(
      z.strictObject({
        confirmEmail: z.email(),
        version: z.union([z.literal("initial"), z.uuid()]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { clerkClient } = await import("@clerk/nextjs/server");
      const account = await (await clerkClient()).users.getUser(ctx.userId);
      const primary = account.emailAddresses.find(
        (e) => e.id === account.primaryEmailAddressId,
      );
      if (
        account.id !== ctx.userId ||
        primary?.verification?.status !== "verified" ||
        primary.emailAddress.toLowerCase() !== input.confirmEmail.toLowerCase()
      )
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Enter your verified primary account email.",
        });
      const record = await scheduleDeletion(ctx.userId, input.version);
      audit(ctx, "settings.security_changed", {
        orgId: null,
        targetType: "account",
        meta: { action: "deletion_scheduled" },
      });
      return record;
    }),
  cancelDeletion: accountProcedure
    .input(z.strictObject({ ticket: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const result = await cancelDeletion(ctx.userId, input.ticket);
      audit(ctx, "settings.security_changed", {
        orgId: null,
        targetType: "account",
        meta: { action: "deletion_canceled" },
      });
      return result;
    }),
});
