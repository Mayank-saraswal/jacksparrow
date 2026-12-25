import "server-only";
import type { Prisma } from "../../../generated/prisma";

export const reminderTag = "reminder:v1:";

// The existing assistant-only cursor distinguishes a reminder confirmation
// from a summary page. Never infer identity from the reply text.
export function confirmedReminder(
  text: string,
  task: { id: string; version: number },
) {
  return {
    text,
    cursor:
      reminderTag +
      JSON.stringify({
        id: task.id,
        version: task.version,
        until: Date.now() + 15 * 60_000,
      }),
  };
}

export async function previousReply(
  client: Pick<Prisma.TransactionClient, "$queryRaw">,
  userId: string,
  conversationId: string,
  incomingId: string,
) {
  // Read the predecessor of this request. A later retry must not hide it.
  // Never skip an intervening turn. Equal timestamps cannot prove order.
  const [previous] = await client.$queryRaw<
    {
      cursor: string | null;
      content: string;
      expired: boolean;
      earlier: boolean;
    }[]
  >`
      SELECT m.summary_after_id AS cursor, m.content,
        m.created_at <= CURRENT_TIMESTAMP - interval '15 minutes' AS expired,
        m.created_at < incoming.created_at AS earlier
      FROM chat_conversations c
      JOIN chat_messages incoming ON incoming.conversation_id=c.id
      JOIN chat_messages m ON m.conversation_id=c.id AND m.id <> incoming.id
      WHERE c.id=${conversationId} AND c.user_id=${userId} AND c.workspace IS NULL
        AND incoming.id=${incomingId} AND incoming.role='user'
        AND m.created_at <= incoming.created_at
      ORDER BY m.created_at DESC, m.id DESC LIMIT 1`;
  return previous?.earlier ? previous : undefined;
}
