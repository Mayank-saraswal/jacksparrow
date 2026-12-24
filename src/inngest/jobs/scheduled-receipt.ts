import { z } from "zod";
import { db } from "@/server/db";
import { readSent } from "@/server/agent/gmail-receipt";
import { inngest } from "../client";

export const mailEvent = z.object({
  scheduledId: z.string().min(1),
  userId: z.string().min(1),
});
export const mailLeaseMs = 5 * 60_000;
const windowMs = 24 * 60 * 60_000;
export const uncertainMail = {
  status: "uncertain",
  error: "Check Gmail Sent and the connected account before rescheduling.",
  leaseUntil: null,
};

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
  await db.scheduledEmail.updateMany({
    where: {
      leaseUntil: { lte: now },
      OR: [
        { status: "verifying" },
        {
          status: "sending",
          sendAt: { lte: new Date(now.getTime() - windowMs) },
        },
      ],
    },
    data: uncertainMail,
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
      const verified =
        row.binding &&
        (await readSent(
          userId,
          id,
          row.binding,
          row.draftPayload,
          deadline,
        ).catch(() => null));
      // A receipt confirms a Sent copy, not a delivery timestamp. Leave
      // sentAt unknown rather than recording the time of this later check.
      const { count } = await db.scheduledEmail.updateMany({
        where: { id, userId, status: "verifying", leaseUntil },
        data: verified
          ? { status: "sent", leaseUntil: null, error: null }
          : uncertainMail,
      });
      return { verified: count === 1 && !!verified };
    });
  },
);
