import "server-only";
import { cancelReminderRequest } from "@/lib/cancel-reminder";
import type { Prisma } from "../../../generated/prisma";

export const reminderTag = "reminder:v1:";
export const cityChoiceTag = "city-choice:v1:";
export const rangeTag = "calendar-range:v1:";
export const deploymentTag = "vercel-deployment:v1:";
export const repositoryTag = "github-repositories:v1:";
export const repositoryPullTag = "github-repository-pr:v1:";
export const pullTag = "github-pull:v1:";
// A private worker delivery has no user turn and grants no follow-up action.
export const ciDeliveryMarker = "github-ci-delivery:v1";
export const retryTags = {
  job: "job-retries:v1:",
  jobChoice: "job-retry-choice:v1:",
  release: "release-retries:v1:",
} as const;

// Serialize private worker deliveries and conditional replies in one chat.
// The chat may have disappeared or changed scope during a provider read.
export async function lockPersonalChat(
  tx: Prisma.TransactionClient,
  userId: string,
  conversationId: string,
) {
  const [chat] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM chat_conversations WHERE id=${conversationId}
      AND user_id=${userId} AND workspace IS NULL AND title NOT LIKE 'channel:%'
    FOR UPDATE`;
  return chat;
}

// The existing assistant-only cursor distinguishes a reminder confirmation
// from a summary page. Never infer identity from the reply text.
export function confirmedReminder(
  text: string,
  task: { id: string; version: number },
) {
  return { text, cursor: reminderCursor(task) };
}

export function reminderCursor(
  task: { id: string; version: number },
  phase?: "status",
) {
  return (
    reminderTag +
    JSON.stringify({
      id: task.id,
      version: task.version,
      phase,
      until: Date.now() + 15 * 60_000,
    })
  );
}

export async function previousReply(
  client: Pick<Prisma.TransactionClient, "$queryRaw">,
  userId: string,
  conversationId: string,
  incomingId: string,
  mode: "direct" | "status" | "cancel" | "move" = "direct",
) {
  const cancel = mode === "cancel";
  // Only scoped, read-only status questions may look past a worker notice.
  // Keep it as a boundary for actions and ambiguous requests like “Check again”.
  // Read the predecessor of this request. A later retry must not hide it.
  // Tied turns are ambiguous except for one simultaneous copy of the
  // same explicit cancellation. Both still need to win the same version.
  const rows = await client.$queryRaw<
    {
      cursor: string | null;
      id: string;
      content: string;
      expired: boolean;
      earlier: boolean;
      stamp: string;
      role: string;
    }[]
  >`
      SELECT CASE WHEN m.role = 'assistant' THEN m.summary_after_id END AS cursor, m.content,
        m.id, m.role, m.created_at::text AS stamp,
        m.created_at <= CURRENT_TIMESTAMP - interval '15 minutes' AS expired,
        m.created_at < incoming.created_at AS earlier
      FROM chat_conversations c
      JOIN chat_messages incoming ON incoming.conversation_id=c.id
      JOIN chat_messages m ON m.conversation_id=c.id AND m.id <> incoming.id
      WHERE c.id=${conversationId} AND c.user_id=${userId} AND c.workspace IS NULL
        AND incoming.id=${incomingId} AND incoming.role='user'
        AND m.created_at <= incoming.created_at
        AND (${mode !== "status"} OR m.role <> 'assistant'
          OR m.summary_after_id IS DISTINCT FROM ${ciDeliveryMarker})
      ORDER BY m.created_at DESC, m.id DESC LIMIT ${cancel ? 3 : 2}`;
  const [first] = rows;
  const duplicate =
    cancel &&
    first &&
    !first.earlier &&
    first.role === "user" &&
    cancelReminderRequest(first.content);
  const index = duplicate ? 1 : 0;
  const previous = rows[index];
  if (!previous?.earlier || previous.stamp === rows[index + 1]?.stamp) return;
  const request = rows[index + 1];
  return {
    ...previous,
    requestId: request?.role === "user" ? request.id : undefined,
    requestContent: request?.role === "user" ? request.content : undefined,
  };
}
