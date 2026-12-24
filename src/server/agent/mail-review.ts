import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../../generated/prisma";
import { db } from "@/server/db";

const message =
  "A scheduled email needs review. Check Gmail Sent before sending again.";

// Call only with a current send or verification claim. A retry that loses
// the conditional update cannot generate an alert or revive a read one.
export function markMailUncertain(where: Prisma.ScheduledEmailWhereInput) {
  return db.$transaction(async (tx) => {
    const rows = await tx.scheduledEmail.updateManyAndReturn({
      where,
      data: {
        status: "uncertain",
        error:
          "Check Gmail Sent and the connected account before rescheduling.",
        leaseUntil: null,
      },
      select: { userId: true },
    });
    if (!rows.length) return 0;

    // Serialize both opt-out and concurrent updates for a given owner.
    // The lock order is stable across batches. No draft data is selected.
    const owners = [...new Set(rows.map((r) => r.userId))];
    const prefs = await tx.$queryRaw<{ id: string; userId: string }[]>`
      SELECT id, user_id AS "userId" FROM user_preferences
      WHERE user_id IN (${Prisma.join(owners)}) AND scheduled_mail_alerts
      ORDER BY user_id FOR UPDATE`;
    for (const pref of prefs) {
      const id = "mail-review-" + pref.id;
      const now = new Date();
      // One inert Activity item. A new event ID prevents a stale Mark read
      // from dismissing an update that arrived after the user's last refresh.
      const event = {
        key: randomUUID(),
        message,
        delivery: "in_app",
        createdAt: now,
      };
      await tx.assistantTask.upsert({
        where: { id, userId: pref.userId },
        create: {
          id,
          userId: pref.userId,
          kind: "mail_review",
          state: "failed",
          goal: "Review scheduled email",
          result: "Check Gmail Sent before sending again.",
          expiresAt: now,
          budget: 0,
          events: { create: event },
        },
        update: {
          version: { increment: 1 },
          updatedAt: now,
          expiresAt: now,
          events: {
            updateMany: {
              where: { seen: false, key: { not: event.key } },
              data: { seen: true },
            },
            create: event,
          },
        },
        select: { id: true },
      });
    }
    return rows.length;
  });
}
