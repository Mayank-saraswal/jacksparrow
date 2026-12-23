import { db } from "@/server/db";
import { sendChannelText } from "@/server/channels/dispatch";
import { inngest } from "../client";

// Deliberately at-most-once for providers without a reliable idempotency key.
// The full notification stays available in Activity even on a delivery timeout.
export async function deliver(id: string, userId: string) {
  const notice = await db.assistantEvent.findFirst({
    where: { id, task: { userId }, delivery: "queued" },
    include: { task: { select: { kind: true, paused: true, state: true } } },
  });
  if (!notice?.deliveryLinkId) return "skipped";
  const { deliveryLinkId } = notice;
  const [link, prefs] = await Promise.all([
    db.channelLink.findFirst({ where: { userId, id: deliveryLinkId } }),
    db.userPreference.findUnique({ where: { userId } }),
  ]);
  const active =
    link &&
    prefs?.deliveryLinkId === link.id &&
    !notice.task.paused &&
    notice.task.state !== "canceled" &&
    !notice.seen;
  const claim = await db.assistantEvent.updateMany({
    where: { id, delivery: "queued", deliveryLinkId },
    data: { delivery: active ? "uncertain" : "skipped" },
  });
  if (!active || !claim.count || !link) return "skipped";
  // Only explicit reminder text may leave the app. No email bodies or reports.
  const message =
    notice.task.kind === "reminder"
      ? notice.message
      : "A new update is ready in Hedwigs Activity.";
  try {
    await sendChannelText(link.channel, link.externalChatId, message);
  } catch {
    return "uncertain";
  }
  await db.assistantEvent.update({ where: { id }, data: { delivery: "sent" } });
  return "sent";
}

export const assistantDelivery = inngest.createFunction(
  {
    id: "assistant-delivery",
    triggers: { event: "assistant/notify" },
    concurrency: { limit: 1, key: "event.data.userId" },
    retries: 2,
  },
  async ({ event, step }) => {
    const { id, userId } = event.data as { id: string; userId: string };
    return step.run("deliver", () => deliver(id, userId));
  },
);
