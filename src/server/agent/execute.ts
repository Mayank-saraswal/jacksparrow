import { connector, DispatchBlocked } from "@/server/scale/scope";
import "server-only";

import { getTenant } from "@/server/scale/tenant";
import { readSent, sentMessageId } from "./gmail-receipt";
import { buildRawMessage } from "@/server/gmail";
import { sendEmailSchema, type SendEmailInput } from "@/lib/pending-kinds";

/**
 * Shared, low-level send execution. The agent's PendingAction executor, the
 * Send-Later scheduler, and Undo-Send all funnel through `sendEmail` so the
 * exact Gmail call (raw MIME build + threadId handling) lives in one place.
 */

export { sendEmailSchema, type SendEmailInput };

export interface SendEmailResult {
  id: string | null;
  threadId: string | null;
  summary: string;
}

/** Sends one email for `userId` via their Corsair Gmail tenant. */
export async function sendEmail(
  userId: string,
  payload: unknown,
  actionId?: string,
  binding?: string,
  expiresAt?: Date,
  calls?: { writes: number; reads: number },
  current?: () => Promise<boolean>,
  before?: () => Promise<void>,
): Promise<SendEmailResult> {
  const p = sendEmailSchema.parse(payload);
  const tenant = getTenant(userId);
  const messageId = actionId ? sentMessageId(actionId) : undefined;
  const raw = buildRawMessage({
    messageId,
    to: p.to,
    cc: p.cc,
    bcc: p.bcc,
    subject: p.subject,
    body: p.body,
    html: p.html,
    inReplyTo: p.inReplyTo,
    references: p.references,
  });
  try {
    const result = await connector(
      "gmail",
      "write",
      () => {
        if (calls) calls.writes++;
        return tenant.gmail.api.messages.send({
          raw,
          threadId: p.threadId,
        });
      },
      before,
    );
    if (!result.id) throw new Error("Missing send receipt");
    return {
      id: result.id ?? null,
      threadId: result.threadId ?? null,
      summary: `Sent email to ${p.to.join(", ")}`,
    };
  } catch (error) {
    if (error instanceof DispatchBlocked || !actionId || !binding) throw error;
    return readSent(userId, actionId, binding, p, expiresAt, calls, current);
  }
}
