import "server-only";
import { db } from "@/server/db";
import { currentTurn, type Fence } from "./intent";

// Compact only transcript writes. The reply proof, effect preparation,
// read-back and the authorized status read stay on their normal paths.
export async function enterReview(
  fence: Fence,
  userId: string,
  room: string,
  text: string,
) {
  const id = "in-" + fence.id;
  const n = await db.$executeRaw`
 WITH entered AS (
  UPDATE assistant_intents SET phase='executing'
  WHERE ${currentTurn(fence, 0)} AND phase='accepted' AND channel='web' AND workspace IS NULL
    AND owner_id=${userId} AND conversation=${room} AND input->>'text'=${text}
    AND EXISTS (SELECT FROM chat_conversations c WHERE c.id=${room} AND c.user_id=${userId}
      AND c.workspace IS NULL AND c.title NOT LIKE 'channel:%')
  RETURNING conversation
 )
 INSERT INTO chat_messages(id,conversation_id,role,content)
 SELECT ${id},conversation,'user',${text} FROM entered`;
  if (n !== 1) throw Error("Review no longer current");
  return { id, content: text };
}

export async function finishReview(
  fence: Fence,
  userId: string,
  room: string,
  text: string,
  cursor?: string,
  summary?: string,
) {
  // Select the locked room from the same statement. Missing room means
  // no completion, missing message rolls the entire statement back.
  const n = await db.$executeRaw`
 WITH owned AS MATERIALIZED (
   SELECT id FROM chat_conversations WHERE id=${room} AND user_id=${userId}
    AND workspace IS NULL AND title NOT LIKE 'channel:%' FOR UPDATE
 ), done AS (
   UPDATE assistant_intents SET state='completed',ended_at=clock_timestamp(),input=NULL,version=version+1
   WHERE ${currentTurn(fence, 0)} AND phase='executing' AND channel='web' AND workspace IS NULL
     AND owner_id=${userId} AND conversation IN (SELECT id FROM owned)
   RETURNING conversation,ended_at
 ), message AS (
   INSERT INTO chat_messages(id,conversation_id,role,content,summary_after_id,created_at)
   SELECT ${"out-" + fence.id},conversation,'assistant',${text},${cursor ?? null},ended_at FROM done
 )
 UPDATE chat_conversations c SET updated_at=d.ended_at,summary=coalesce(${summary ?? null}::text,c.summary)
 FROM done d WHERE c.id=d.conversation`;
  if (n !== 1) throw Error("Review no longer current");
  return true;
}
