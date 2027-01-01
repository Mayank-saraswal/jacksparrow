import { createHash } from "node:crypto";
import type { PendingAction } from "../../../generated/prisma";
export function fingerprint(a: PendingAction, workspace: string | null) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        workspace,
        a.id,
        a.taskId,
        a.userId,
        a.conversationId,
        a.kind,
        a.channel,
        a.binding,
        a.draftPayload,
        a.expiresAt,
        a.corsairOperationPath,
      ]),
    )
    .digest("hex");
}
