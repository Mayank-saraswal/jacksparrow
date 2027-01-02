import "server-only";
import { z } from "zod";
import { Prisma } from "../../../generated/prisma";
import { db } from "@/server/db";
import { BotBudgetError, runRoom } from "@/server/bots/work";
import { RoomError } from "@/server/bots/rooms";
import { turn } from "@/server/agent/runtime";
import { inngest } from "@/inngest/client";
import {
  checkpoint,
  claimIntent,
  currentTurn,
  directDigestMatches,
  readerOf,
  content,
  dispatchIntent,
  type Intent,
  type Fence,
} from "./intent";
import { finishMorning } from "./morning";
import { AdmissionDenied, category } from "./capacity";
import { inScope } from "./scope";
import { TemporaryReadFailure, retryAfterFromError } from "@/server/rate-limit";

async function fail(task: Intent, reason: string, delay = 0) {
  const next = new Date(
    Date.now() +
      Math.min(
        86400000,
        Math.max(
          delay,
          1000 * 2 ** task.attempts + Math.floor(Math.random() * 500),
        ),
      ),
  );
  // A prepared delivery has not crossed its dispatch barrier. Only the
  // persisted pointer is resumed. An interrupted write never matches.
  const safe = Prisma.sql`(phase IN ('accepted','generation') OR
     (phase='executing' AND (progress ? 'reader' OR progress ? 'delivery')))`;
  const retry = Prisma.sql`${safe} AND attempts<3 AND expires_at>${next} AND ${reason} NOT IN ('revoked','budget')`;
  return db.$executeRaw`UPDATE assistant_intents SET
 state=case when ${retry} then 'queued' when ${safe} then 'failed' else 'review' end,
 reason=case when ${safe} then ${reason} else 'uncertain' end,
 ended_at=case when ${retry} then null else now() end,
 input=case when ${retry} then input else null end,
 version=version+1,available_at=${next},lease_until=null
 WHERE id=${task.id} AND version=${task.version} AND state='running' AND lease_until>now()`;
}

export async function runIntent(
  id: string,
  userId: string,
  wake?: string,
  immediate = false,
) {
  const task = await claimIntent(id, userId, wake, immediate);
  if (!task?.conversation || task.channel !== "web" || task.link_id !== null)
    return "skipped";
  const abort = new AbortController();
  const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(60000)]);
  const fence: Fence = {
    id,
    version: task.version,
    resume: task.phase === "generation",
    reader: readerOf(task),
    signal,
  };
  let modelError: unknown;
  fence.modelError = (error) => {
    modelError = error;
  };
  const retry = (error: unknown, otherwise: string) => {
    const busy =
      error instanceof TemporaryReadFailure || category(error) === "quota";
    return fail(
      task,
      error instanceof AdmissionDenied
        ? error.reason
        : busy
          ? "busy"
          : otherwise,
      error instanceof TemporaryReadFailure
        ? error.retryAfterMs
        : (retryAfterFromError(error) ?? 0),
    );
  };
  let checking = false;
  const alive = setInterval(() => {
    if (!checking) {
      checking = true;
      void checkpoint(fence, "active")
        .catch(() => abort.abort())
        .finally(() => {
          checking = false;
        });
    }
  }, 3000);
  let committed = false;
  try {
    const execute = async () => {
      if (task.conversation?.startsWith("bot-")) {
        await runRoom(task, fence);
        committed = true;
        return;
      }
      const input = content.parse(task.input);
      if (
        !directDigestMatches(
          { userId, workspace: task.workspace },
          task.conversation!,
          input,
          task.digest,
        )
      ) {
        await fail(task, "revoked");
        committed = true;
        return;
      }
      committed = await finishMorning(task, input, fence);
      if (committed) return;
      const { response } = await turn({
        ...input,
        userId,
        workspace: task.workspace,
        channel: "web",
        personalSession: !task.workspace,
        conversationId: task.conversation!,
        fence,
      });
      // Fully drain the SDK stream inside the worker, independent of the caller.
      await response.text();
    };
    await Promise.race([
      inScope(
        {
          userId,
          workspace: task.workspace,
          kind: "turn",
          root: id,
          version: task.version,
          signal,
          check: async () => {
            signal.throwIfAborted();
            const [live] = await db.$queryRaw<
              unknown[]
            >`SELECT 1 FROM assistant_intents
             WHERE ${currentTurn(fence, 0)} AND (conversation NOT LIKE 'bot-%' OR bot_current(id))`;
            if (!live) throw Error("Turn no longer current");
          },
        },
        execute,
      ),
      new Promise<never>((_, reject) =>
        signal.addEventListener("abort", () => reject(Error("Stopped")), {
          once: true,
        }),
      ),
    ]);
    // A response without a committed answer cannot be reported as success.
    if (!committed && (await retry(modelError, "incomplete")))
      modelError ??= Error("Incomplete");
  } catch (error) {
    modelError ??= signal.aborted ? signal.reason : error;
    await retry(
      modelError,
      error instanceof RoomError
        ? error instanceof BotBudgetError
          ? "budget"
          : "revoked"
        : signal.aborted
          ? "stopped"
          : "interrupted",
    );
  } finally {
    clearInterval(alive);
    abort.abort();
    await fence.closeModel?.(modelError);
  }
  const [next] = await db.$queryRaw<
    { id: string }[]
  >`SELECT id FROM assistant_intents WHERE conversation=${task.conversation} AND seq>${task.seq} AND state='queued' AND channel='web' AND link_id IS NULL ORDER BY seq LIMIT 1`;
  if (next) await dispatchIntent(next.id, userId, task.id);
  return "checked";
}
export const wakeTurn = inngest.createFunction(
  {
    id: "assistant-turn",
    retries: 2,
    concurrency: [{ limit: 32 }, { limit: 3, key: "event.data.userId" }],
    triggers: { event: "assistant/turn" },
  },
  async ({ event, step }) => {
    const { id, userId, token } = z
      .object({
        id: z.string(),
        userId: z.string(),
        token: z.string().uuid().optional(),
      })
      .parse(event.data);
    return step.run("consume-intent", () => runIntent(id, userId, token));
  },
);
