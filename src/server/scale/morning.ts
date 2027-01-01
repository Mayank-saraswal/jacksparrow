import "server-only";
import { randomUUID } from "node:crypto";
import { tomorrow } from "@/lib/goal";
import { db } from "@/server/db";
import { prepareReminder } from "@/server/agent/goals";
import { confirmedReminder } from "@/server/agent/follow-up";
import { confirmation } from "@/server/agent/time-choice";
import {
  currentTurn,
  hash,
  morningLabel,
  type Content,
  type Fence,
  type Intent,
} from "./intent";

// Only an explicit one-shot command that opened a private web chat. The
// admission digest includes the original (absent) client conversation ID.
// A retry after a lost claim can therefore take the same path without hints.
export async function finishMorning(
  task: Intent,
  input: Content,
  fence: Fence,
) {
  const { id, owner_id: userId, conversation } = task;
  const { text, timeZone } = input;
  const label = morningLabel(input);
  if (
    !label ||
    !timeZone ||
    !conversation ||
    task.channel !== "web" ||
    task.workspace !== null ||
    task.link_id !== null ||
    task.phase !== "accepted" ||
    task.digest !== hash(userId, null, "web", null, null, input)
  )
    return false;

  const at = tomorrow(timeZone);
  const data = await prepareReminder(
    { userId, conversationId: conversation, timeZone },
    label,
    at,
  );
  const reminder = { id: randomUUID(), version: 0 };
  const answer = confirmedReminder(confirmation(at, timeZone), reminder);

  // Admission and claim have already committed. The result, follow-up cursor,
  // local task and terminal transition now commit together or all roll back.
  // The claim's start precedes this statement, unlike two DEFAULT now() values
  // in one transaction. No history can be omitted from a nonempty thread.
  const written = await db.$executeRaw`
    WITH empty_chat AS (
      SELECT id FROM chat_conversations c
      WHERE id=${conversation} AND user_id=${userId} AND workspace IS NULL
        AND title=${text.slice(0, 60)}
        AND NOT EXISTS (SELECT 1 FROM chat_messages WHERE conversation_id=c.id)
      FOR UPDATE NOWAIT
    ), done AS (
      UPDATE assistant_intents SET state='completed',phase='executing',
        version=version+1,input=NULL,ended_at=clock_timestamp()
      WHERE ${currentTurn(fence, 0)}
        AND id=${id} AND owner_id=${userId} AND channel='web' AND workspace IS NULL
        AND link_id IS NULL AND phase='accepted' AND digest=${task.digest}
        AND input=${JSON.stringify(input)}::jsonb AND conversation IN (SELECT id FROM empty_chat)
        AND started_at < clock_timestamp() AND ${at} > clock_timestamp()
      RETURNING id,owner_id,conversation,started_at,ended_at
    ), scheduled AS (
      INSERT INTO assistant_tasks(id,user_id,conversation_id,goal,kind,scope,"timeZone",
        "wakeAt","expiresAt",budget,state,version,"updatedAt")
      SELECT ${reminder.id},owner_id,conversation,${data.goal},${data.kind},${JSON.stringify(data.scope)}::jsonb,
        ${timeZone},${data.wakeAt},${data.expiresAt},${data.budget},${data.state}::"TaskState",
        ${reminder.version},ended_at FROM done
    ), messages AS (
      INSERT INTO chat_messages(id,conversation_id,role,content,created_at,summary_after_id)
      SELECT 'in-'||id,conversation,'user',${text},started_at,NULL::text FROM done
      UNION ALL
      SELECT 'out-'||id,conversation,'assistant',${answer.text},ended_at,${answer.cursor} FROM done
    )
    UPDATE chat_conversations c SET updated_at=done.ended_at FROM done WHERE c.id=done.conversation`;
  if (written !== 1) throw Error("Reminder no longer current");
  return true;
}
