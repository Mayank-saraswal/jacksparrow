import { adapter } from "@/server/scale/scope";
import { available } from "@/server/privacy/access";
import { inngest } from "../client";
import { markMailUncertain } from "@/server/agent/mail-review";
import { mailEvent, mailLeaseMs } from "./scheduled-receipt";
import { db } from "@/server/db";
import { env } from "@/env";
import { wakeSnooze, snoozeHint } from "@/server/agent/snooze";
import { accountKey } from "@/server/agent/binding";
import { sendEmail } from "@/server/agent/execute";
import { sendChannelText } from "@/server/channels/dispatch";

/**
 * Superhuman Core (Phase 1) — snooze wake, scheduled/undo send, follow-up
 * reminders. All retry-safe via status re-checks inside steps.
 */

// The hint carries only the server-issued revision, owner and due time.
// Never trust a pre-sleep account or a memoized status for dispatch.
export const snoozeWake = inngest.createFunction(
  {
    id: "thread-snooze-wake",
    retries: 3,
    triggers: { event: "thread/snooze.created" },
  },
  async ({ event, step }) => {
    const due = await step.run("authorized-timer", async () =>
      (await snoozeHint(event.data))?.due.toISOString() ?? null);
    if (!due) return { skipped: "stale" };
    await step.sleepUntil("until-wake", new Date(due));
    return step.run("claim-and-verify", () => wakeSnooze(event.data));
  },
);

// The sleeping step carries no draft. Claim the still-scheduled row and
// return the exact payload in one conditional update before dispatch.
export const scheduledSend = inngest.createFunction(
  {
    id: "email-scheduled-send",
    retries: 3,
    concurrency: { limit: 2, key: "event.data.userId" },
    triggers: { event: "email/scheduled.send" },
  },
  async ({ event, step }) => {
    const { scheduledId: id, userId } = mailEvent.parse(event.data);
    if(!(await available(userId))) return {skipped:"unavailable"};
    const row = await step.run("load-scheduled", async () => {
      const pending = await db.scheduledEmail.findUnique({
        where: { id, userId },
        select: { sendAt: true, status: true },
      });
      return (
        pending && {
          status: pending.status,
          sendAt: pending.sendAt.toISOString(),
        }
      );
    });
    if (row?.status !== "scheduled") return { skipped: true };
    await step.sleepUntil("until-send", new Date(row.sendAt));

    const result = await step.run("send", async () => {
      const now = new Date();
      const leaseUntil = new Date(now.getTime() + mailLeaseMs);
      const [fresh] = await db.scheduledEmail.updateManyAndReturn({
        where: { id, userId, status: "scheduled", sendAt: { lte: now } },
        data: { status: "sending", leaseUntil },
        select: { draftPayload: true, binding: true },
      });
      if (!fresh) return { sent: false, reason: "unavailable" };
      const claim = { id, userId, status: "sending", leaseUntil };
      try {
        if (
          !fresh.binding ||
          !(await available(userId)) || fresh.binding !== (await accountKey(userId, "gmail")) ||
          leaseUntil <= new Date()
        )
          throw Error("Send unavailable");
        const binding = fresh.binding;
        const current = async () =>
          (await available(userId)) &&
          binding === (await accountKey(userId, "gmail")) &&
          !!(await db.scheduledEmail.findFirst({
            where: { ...claim, binding }, select: { id: true },
          })) && leaseUntil > new Date();
        await adapter({ userId, workspace: null }, "scheduled:" + id, () =>
          sendEmail(userId, fresh.draftPayload, id, binding, leaseUntil, undefined,
            current, async () => {
              if (!(await current())) throw Error("Send unavailable");
            }),
        );
      } catch {
        await markMailUncertain(claim);
        return { sent: false, reason: "uncertain" };
      }
      // A lost commit after provider acceptance leaves the lease recoverable.
      // A late response cannot replace a newer verification.
      const { count } = await db.scheduledEmail.updateMany({
        where: claim,
        data: {
          status: "sent",
          sentAt: new Date(),
          error: null,
          leaseUntil: null,
        },
      });
      return { sent: count === 1 };
    });

    return result;
  },
);

/**
 * Follow-up reminder cron. Every 15 minutes, flips overdue "watching" rows to
 * "reminded" and pushes a nudge to the user's linked channel (if any).
 */
export const followUpReminders = inngest.createFunction(
  { id: "follow-up-reminders", triggers: { cron: "*/15 * * * *" } },
  async ({ step }) => {
    const due = await step.run("find-due", async () => {
      const rows = await db.followUp.findMany({
        where: { status: "watching", remindAt: { lte: new Date() } },
        take: 100,
        select: { id: true, userId: true, threadId: true },
      });
      return rows;
    });

    let reminded = 0;
    for (const f of due) {
      await step.run(`remind-${f.id}`, async () => {
        await db.followUp.update({
          where: { id: f.id },
          data: { status: "reminded" },
        });
        const link = await db.channelLink.findFirst({
          where: { userId: f.userId },
        });
        if (link) {
          await sendChannelText(
            link.channel,
            link.externalChatId,
            ` No reply yet on a thread you're watching. Open Hedwigs to follow up: ${env.APP_URL}/inbox`,
          );
        }
      });
      reminded += 1;
    }
    return { due: due.length, reminded };
  },
);
