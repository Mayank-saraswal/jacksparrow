import { adapter } from "@/server/scale/scope";
import { z } from "zod";
import { db } from "@/server/db";
import { markMailUncertain } from "@/server/agent/mail-review";
import type { Prisma } from "../../../generated/prisma";
import { readSent } from "@/server/agent/gmail-receipt";
import { inngest } from "../client";

export const mailEvent = z.object({
  scheduledId: z.string().min(1),
  userId: z.string().min(1),
});
export const mailLeaseMs = 5 * 60_000;
const windowMs = 24 * 60 * 60_000;
function interrupted(now: Date) {
  return {
    status: "sending",
    leaseUntil: { lte: now },
    sendAt: { gt: new Date(now.getTime() - windowMs), lte: now },
  };
}

// Null leases, including old sends, never grant a read. A crash during
// verification consumes the check and eventually becomes a manual review.
export async function dueScheduledReceipts() {
  const now = new Date();
  const stale: Prisma.ScheduledEmailWhereInput = {
    leaseUntil: { lte: now },
    OR: [
      { status: "verifying" },
      {
        status: "sending",
        sendAt: { lte: new Date(now.getTime() - windowMs) },
      },
    ],
  };
  const expired = await db.scheduledEmail.findMany({
    where: stale,
    select: { id: true },
    orderBy: [{ leaseUntil: "asc" }, { id: "asc" }],
    take: 100,
  });
  if (expired.length)
    await markMailUncertain({
      ...stale,
      id: { in: expired.map((row) => row.id) },
    });
  return db.scheduledEmail.findMany({
    where: interrupted(now),
    orderBy: [{ leaseUntil: "asc" }, { id: "asc" }],
    take: 100,
    select: { id: true, userId: true },
  });
}

// This handler has no send capability. Consume the lease before the provider
// read, including when two clocks or retried Inngest steps overlap.
export const scheduledReceipt = inngest.createFunction(
  {
    id: "email-scheduled-receipt",
    retries: 2,
    concurrency: { limit: 2, key: "event.data.userId" },
    triggers: { event: "email/scheduled.verify" },
  },
  async ({ event, step }) => {
    const { scheduledId: id, userId } = mailEvent.parse(event.data);
    return step.run("verify-sent", async () => {
      const now = new Date();
      const leaseUntil = new Date(now.getTime() + mailLeaseMs);
      const [row] = await db.scheduledEmail.updateManyAndReturn({
        where: { id, userId, ...interrupted(now) },
        data: { status: "verifying", leaseUntil },
        select: { binding: true, draftPayload: true, sendAt: true },
      });
      if (!row) return { skipped: true };
      const deadline = new Date(row.sendAt.getTime() + windowMs);
      const claim = { id, userId, status: "verifying", leaseUntil };
      const binding = row.binding;
      const verified = binding && (await adapter(
        { userId, workspace: null }, "scheduled:" + id, () =>
          readSent(userId, id, binding, row.draftPayload, deadline, undefined,
            async () => !!(await db.scheduledEmail.findFirst({
              where: { ...claim, binding }, select: { id: true },
            })) && leaseUntil > new Date()),
      ).catch(() => null));
      if (!verified) {
        await markMailUncertain(claim);
        return { verified: false };
      }
      // A receipt confirms a Sent copy. Its original timestamp is unknown.
      const { count } = await db.scheduledEmail.updateMany({
        where: claim,
        data: { status: "sent", leaseUntil: null, error: null },
      });
      return { verified: count === 1 };
    });
  },
);
