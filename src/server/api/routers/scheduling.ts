import { accountKey } from "@/server/agent/binding";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { Prisma } from "../../../../generated/prisma";

import { createTRPCRouter, protectedProcedure } from "@/server/api/trpc";
import { inngest } from "@/inngest/client";
import { audit } from "@/server/audit";
import { sendEmailSchema } from "@/server/agent/execute";

/**
 * Send Later + Undo Send. Every outbound message becomes a ScheduledEmail row
 * with a `sendAt`. For Undo Send that's `now + undoSendSeconds`; for Send Later
 * it's the user-picked time. An Inngest function (`email/scheduled.send`) sleeps
 * until `sendAt` and re-reads status before sending, so cancelling is race-safe.
 */

const MIN_GRACE_MS = 60_000;
const reviewSize = 8;
const reviewInput = z
  .object({
    before: z.string().min(1).max(128).optional(),
    filter: z.enum(["all", "needsReview"]).optional(),
  })
  .strict();

// Keep the anchor valid when another device marks it reviewed. Ownership
// and uncertainty must still match. Compare at PostgreSQL timestamp precision.
function reviewWindow(userId: string, input: z.infer<typeof reviewInput>) {
  const before = input.before
    ? Prisma.sql`AND (send_at, id) < (
        SELECT send_at, id FROM scheduled_emails
        WHERE user_id = ${userId} AND status = 'uncertain' AND id = ${input.before}
      )`
    : Prisma.empty;
  const pending =
    input.filter === "needsReview"
      ? Prisma.sql`AND reviewed_at IS NULL`
      : Prisma.empty;
  return Prisma.sql`FROM scheduled_emails
      WHERE user_id = ${userId} AND status = 'uncertain' ${pending} ${before}
      ORDER BY send_at DESC, id DESC
      LIMIT ${reviewSize + 1}`;
}

function reviewPage<T extends { id: string }>(rows: T[]) {
  return {
    items: rows.slice(0, reviewSize),
    nextCursor: rows.length > reviewSize ? rows[reviewSize - 1]!.id : null,
  };
}

const reviewState = z.object({
  reviewedAt: z.date().nullable(),
  reviewVersion: z.number().int().nonnegative(),
});
const reviewItem = reviewState.extend({
  id: z.string(),
  sendAt: z.date(),
  subject: z.string().nullable(),
  recipient: z.string().nullable(),
  recipientCount: z.number().int().nonnegative(),
});

export const schedulingRouter = createTRPCRouter({
  /**
   * Queue an email to send at `sendAt` (Send Later). Omit `sendAt` to use the
   * Undo-Send delay (now + undoSendSeconds) — this is how the inbox sends every
   * message so it can be undone.
   */
  schedule: protectedProcedure
    .input(
      z.object({
        draft: sendEmailSchema,
        sendAt: z.string().datetime().optional(),
        useUndoDelay: z.boolean().default(false),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.db.user.upsert({
        where: { id: ctx.userId },
        create: { id: ctx.userId },
        update: {},
      });

      let sendAt: Date;
      if (input.useUndoDelay || !input.sendAt) {
        const pref = await ctx.db.userPreference.findUnique({
          where: { userId: ctx.userId },
          select: { undoSendSeconds: true },
        });
        const seconds = pref?.undoSendSeconds ?? 10;
        sendAt = new Date(Date.now() + seconds * 1000);
      } else {
        sendAt = new Date(input.sendAt);
        if (sendAt.getTime() < Date.now() - MIN_GRACE_MS) {
          throw new Error("Scheduled time must be in the future");
        }
      }

      const row = await ctx.db.scheduledEmail.create({
        data: {
          userId: ctx.userId,
          binding: await accountKey(ctx.userId, "gmail"),
          draftPayload: input.draft,
          sendAt,
          status: "scheduled",
        },
      });

      // The minute sweep recovers a lost dispatch from the scheduled row.
      await inngest
        .send({
          name: "email/scheduled.send",
          data: { scheduledId: row.id, userId: ctx.userId },
        })
        .catch(() => undefined);

      // Send-Later (not the undo-send window) is an auditable scheduling action.
      if (!input.useUndoDelay && input.sendAt) {
        audit(ctx, "email.scheduled", {
          targetType: "scheduled_email",
          targetId: row.id,
          meta: { sendAt: sendAt.toISOString() },
        });
      }

      return {
        id: row.id,
        sendAt: sendAt.toISOString(),
        status: row.status,
      };
    }),

  /** Cancel a still-scheduled email (Undo Send or a future Send Later). */
  cancel: protectedProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const row = await ctx.db.scheduledEmail.findUnique({
        where: { id: input.id },
        select: { userId: true, status: true },
      });
      if (!row) throw new Error("Scheduled email not found");
      if (row.userId !== ctx.userId) {
        throw new Error("Scheduled email not found");
      }
      if (row.status !== "scheduled") {
        throw new Error(`Cannot cancel a ${row.status} email`);
      }
      await ctx.db.scheduledEmail.update({
        where: { id: input.id, userId: ctx.userId, status: "scheduled" },
        data: { status: "canceled" },
      });
      audit(ctx, "email.canceled", {
        targetType: "scheduled_email",
        targetId: input.id,
        meta: {},
      });
      return { ok: true };
    }),

  /** Retry a failed send by re-queueing it for immediate delivery. */
  retry: protectedProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const row = await ctx.db.scheduledEmail.findUnique({
        where: { id: input.id },
        select: { userId: true, status: true },
      });
      if (!row) throw new Error("Scheduled email not found");
      if (row.userId !== ctx.userId) {
        throw new Error("Scheduled email not found");
      }
      if (row.status !== "failed") {
        throw new Error("Only failed emails can be retried");
      }
      const updated = await ctx.db.scheduledEmail.update({
        where: { id: input.id, userId: ctx.userId, status: "failed" },
        data: {
          status: "scheduled",
          sendAt: new Date(),
          error: null,
        },
      });
      // The minute sweep recovers a lost dispatch from the scheduled row.
      await inngest
        .send({
          name: "email/scheduled.send",
          data: { scheduledId: updated.id, userId: ctx.userId },
        })
        .catch(() => undefined);
      return { ok: true };
    }),

  /** List scheduled / sent / failed emails for the Scheduled view. */
  list: protectedProcedure
    .input(
      z
        .object({
          status: z
            .enum([
              "scheduled",
              "sending",
              "verifying",
              "uncertain",
              "sent",
              "canceled",
              "failed",
            ])
            .optional(),
        })
        .optional(),
    )
    .query(async ({ ctx, input }) => {
      const rows = await ctx.db.scheduledEmail.findMany({
        where: {
          userId: ctx.userId,
          ...(input?.status ? { status: input.status } : {}),
        },
        orderBy: { sendAt: input?.status === "uncertain" ? "desc" : "asc" },
        take: 100,
      });
      return rows.map((r) => {
        const payload = r.draftPayload;
        const draft: Prisma.JsonObject =
          payload && typeof payload === "object" && !Array.isArray(payload)
            ? payload
            : {};
        const subject = typeof draft.subject === "string" ? draft.subject : "";
        const previewText =
          subject ||
          (r.status !== "uncertain" && typeof draft.body === "string"
            ? draft.body
            : "");
        return {
          id: r.id,
          to: Array.isArray(draft.to)
            ? draft.to.filter(
                (address): address is string => typeof address === "string",
              )
            : [],
          subject,
          preview: previewText.slice(0, 80),
          sendAt: r.sendAt.toISOString(),
          status: r.status,
          error: r.error,
          sentAt: r.sentAt?.toISOString() ?? null,
          reviewedAt: r.reviewedAt,
          reviewVersion: r.reviewVersion,
        };
      });
    }),

  // The web outbox already shows the full subject and To list. Keep these
  // separate from the smaller mobile projection and never fetch a body.
  webReviewPage: protectedProcedure
    .input(reviewInput)
    .query(async ({ ctx, input }) => {
      const rows = await ctx.db.$queryRaw<
        {
          id: string;
          sendAt: Date;
          reviewedAt: Date | null;
          reviewVersion: number;
          error: string | null;
          subject: unknown;
          to: unknown;
        }[]
      >`
        SELECT id, send_at AS "sendAt", error,
          reviewed_at AS "reviewedAt", review_version AS "reviewVersion",
          draft_payload->'subject' AS subject, draft_payload->'to' AS "to"
        ${reviewWindow(ctx.userId, input)}`;
      return reviewPage(
        rows.map((row) => ({
          ...row,
          status: "uncertain" as const,
          sentAt: null,
          subject: typeof row.subject === "string" ? row.subject : "",
          to: Array.isArray(row.to)
            ? row.to.filter(
                (address): address is string => typeof address === "string",
              )
            : [],
        })),
      );
    }),

  // Explicit mobile review. Project only the metadata required for the list.
  reviewPage: protectedProcedure
    .input(reviewInput)
    .output(
      z.object({
        items: reviewItem.array(),
        nextCursor: z.string().nullable(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const rows = await ctx.db.$queryRaw<z.infer<typeof reviewItem>[]>`
        SELECT id, send_at AS "sendAt",
          reviewed_at AS "reviewedAt", review_version AS "reviewVersion",
          CASE WHEN jsonb_typeof(draft_payload->'subject') = 'string'
            THEN left(draft_payload->>'subject', 161) END AS subject,
          CASE WHEN jsonb_typeof(draft_payload->'to') = 'array'
            AND jsonb_typeof(draft_payload->'to'->0) = 'string'
            THEN left(draft_payload->'to'->>0, 255) END AS recipient,
          CASE WHEN jsonb_typeof(draft_payload->'to') = 'array'
            THEN jsonb_array_length(draft_payload->'to') ELSE 0 END AS "recipientCount"
        ${reviewWindow(ctx.userId, input)}`;
      return reviewPage(rows);
    }),

  // An owner's personal marker. Never change send state or enqueue a job.
  setReviewed: protectedProcedure
    .input(
      z
        .object({
          id: z.string().min(1).max(128),
          version: z.number().int().min(0).max(2147483646),
          reviewed: z.boolean(),
        })
        .strict(),
    )
    .output(reviewState)
    .mutation(async ({ ctx, input }) => {
      const target = { id: input.id, userId: ctx.userId, status: "uncertain" };
      const select = { reviewedAt: true, reviewVersion: true } as const;
      const [changed] = await ctx.db.scheduledEmail.updateManyAndReturn({
        where: {
          ...target,
          reviewVersion: input.version,
          reviewedAt: input.reviewed ? null : { not: null },
        },
        data: {
          reviewedAt: input.reviewed ? new Date() : null,
          reviewVersion: { increment: 1 },
        },
        select,
      });
      if (changed) return changed;

      // A duplicate tap or a lost response can read back exactly its own
      // transition. A later undo or re-review invalidates that request.
      const replay = await ctx.db.scheduledEmail.findFirst({
        where: {
          ...target,
          reviewVersion: input.version + 1,
          reviewedAt: input.reviewed ? { not: null } : null,
        },
        select,
      });
      if (replay) return replay;
      throw new TRPCError({
        code: "CONFLICT",
        message: "Refresh scheduled mail to see the latest review.",
      });
    }),

  /** Count of currently-scheduled emails (for the Scheduled nav badge). */
  pendingCount: protectedProcedure.query(async ({ ctx }) => {
    return ctx.db.scheduledEmail.count({
      where: { userId: ctx.userId, status: "scheduled" },
    });
  }),
});
