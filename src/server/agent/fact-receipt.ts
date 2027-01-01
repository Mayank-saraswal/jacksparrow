import "server-only";
import type { Prisma } from "../../../generated/prisma";
import {
  content,
  currentTurn,
  directDigestMatches,
  type Fence,
} from "@/server/scale/intent";
import { grounded, type FactReceipt } from "./grounded";
import type { Identity } from "./goals";

export type ReadProof = {
  receipt: FactReceipt;
  text: string;
  attachment?: string;
};
// Publish only from the same immutable admission and input message. The
// enclosing transaction also checks the lease, grants and final answer.
// Keep source coordinates, not a second copy of the attachment or facts.
export async function assertReading(
  tx: Prisma.TransactionClient,
  f: Fence,
  identity: Identity,
  proof: ReadProof,
  answer: string,
) {
  const { userId, workspace, conversationId } = identity;
  if (!conversationId) throw Error("Missing conversation");
  const [turn] = await tx.$queryRaw<{ input: unknown; digest: string }[]>`
 SELECT input,digest FROM assistant_intents
 WHERE ${currentTurn(f, 0)} AND owner_id=${userId} AND workspace IS NOT DISTINCT FROM ${workspace ?? null}
 AND conversation=${conversationId} AND NOT coalesce(progress ? 'delivery',false)
 AND EXISTS (SELECT FROM chat_messages WHERE id=${"in-" + f.id} AND role='user'
   AND conversation_id=${conversationId} AND content=${proof.text} FOR SHARE)
 FOR UPDATE`;
  const input = content.safeParse(turn?.input).data;
  const expected = input && grounded(input.text, input.attachment);
  if (
    !input ||
    expected?.reply !== answer ||
    JSON.stringify(expected.receipt) !== JSON.stringify(proof.receipt) ||
    !turn ||
    input.draftRef ||
    input.redirect ||
    input.text !== proof.text ||
    input.attachment !== proof.attachment ||
    !directDigestMatches(
      { userId, workspace: workspace ?? null },
      conversationId,
      input,
      turn.digest,
    )
  )
    throw Error("Evidence changed before publication");
}
