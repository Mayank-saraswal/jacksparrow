import { visibleSince } from "@/server/privacy/access";
import { sensitive } from "@/server/privacy/content";
import { cloudTurn } from "@/lib/cloud-request";
import "server-only";
import { appendRoom } from "@/server/bots/rooms";
import { createHash, randomUUID } from "node:crypto";
import { db } from "@/server/db";
import { Prisma } from "../../../generated/prisma";
import { inngest } from "@/inngest/client";
import { z } from "zod";
import { zone } from "@/lib/goal";

export const content = z
  .object({
    text: z.string().min(1).max(16000),
    attachment: z.string().max(24000).optional(),
    timeZone: zone.optional(),
    draftRef: z.string().uuid().optional(),
  })
  .strict();
export type Content = z.infer<typeof content>;
// Narrow subset of the explicit one-shot grammar. No references, attachments,
// relative replies, links, multiple lines or inferred time zones.
export function morningLabel(input: Content) {
  if (
    !input.timeZone ||
    input.draftRef !== undefined ||
    input.attachment !== undefined
  )
    return;
  return /^remind me tomorrow morning to ([a-z0-9][a-z0-9 '.-]{0,179})$/i.exec(
    input.text,
  )?.[1];
}
const ownerLimit = 16;
export type Owner = { userId: string; workspace: string | null };
export type Intent = {
  id: string;
  owner_id: string;
  workspace: string | null;
  conversation: string | null;
  channel: string;
  link_id: string | null;
  version: number;
  phase: string;
  state: string;
  attempts: number;
  input: unknown;
  digest: string;
  seq: bigint;
  unchanged: boolean;
  progress: unknown;
};
export type Fence = {
  id: string;
  version: number;
  resume: boolean;
  reader?: "cloud" | "replacement";
  signal: AbortSignal;
  startModel?: () => Promise<void>;
  modelError?: (error: unknown) => void;
};
type Tx = Prisma.TransactionClient;
export const hash = (...fields: unknown[]) =>
  createHash("sha256").update(JSON.stringify(fields)).digest("hex");
export class AdmissionError extends Error {
  constructor(readonly status: number) {
    super("Request unavailable");
  }
}
export const draining = () => process.env.HEDWIGS_DRAIN === "1";
export async function dispatchIntent(id: string, userId: string) {
  // Losing the hint is safe. The indexed row is the outbox.
  await Promise.race([
    inngest
      .send({ name: "assistant/turn", data: { id, userId } })
      .catch(() => undefined),
    new Promise<void>((resolve) => {
      setTimeout(resolve, 350).unref();
    }),
  ]);
}
// Batch only the new personal one-shot path. Preserve lock order and take
// a NEW snapshot after both locks. A replay or full queue writes nothing.
async function admitMorning(
  userId: string,
  id: string,
  input: Content,
  digest: string,
) {
  const conversation = randomUUID();
  const [, , rows] = await db.$transaction([
    db.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtextextended(${id},511))`,
    db.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtextextended(${userId},513))`,
    db.$queryRaw<
      { fresh: boolean; conversation: string | null; expired: boolean }[]
    >`
      WITH prior AS (
        SELECT CASE WHEN owner_id=${userId} AND workspace IS NULL AND channel='web'
          AND digest=${digest} THEN conversation END AS conversation,false AS expired
        FROM assistant_intents WHERE id=${id}
        UNION ALL SELECT null,actor_hash=replay_actor(${userId},NULL,'web') AND digest=${digest}
        FROM assistant_replays WHERE key_hash=sha256(convert_to(${id}::text,'UTF8'))
      ), allowed AS (
        SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM prior)
          AND (SELECT count(*) FROM assistant_intents
            WHERE owner_id=${userId} AND state IN ('queued','running')) < ${ownerLimit}
      ), ensure_owner AS (
        INSERT INTO users(id,updated_at) SELECT ${userId},clock_timestamp() FROM allowed
        ON CONFLICT (id) DO NOTHING
      ), chat AS (
        INSERT INTO chat_conversations(id,user_id,title,updated_at)
        SELECT ${conversation},${userId},${input.text.slice(0, 60)},clock_timestamp() FROM allowed
        RETURNING id,user_id
      ), accepted AS (
        INSERT INTO assistant_intents(id,owner_id,channel,conversation,digest,input,grants)
        SELECT ${id},user_id,'web',id,${digest},${JSON.stringify(input)}::jsonb,
          assistant_grants(user_id,NULL) FROM chat
        RETURNING conversation
      )
      SELECT true AS fresh,conversation,false AS expired FROM accepted
      UNION ALL SELECT false,conversation,expired FROM prior`,
  ]);
  const [row] = rows;
  if (!row) throw new AdmissionError(429);
  if (row.expired) throw new AdmissionError(410);
  if (!row.conversation) throw new AdmissionError(409);
  return { fresh: row.fresh, id, conversation: row.conversation };
}

export async function admit(
  owner: Owner,
  id: string,
  input: Content,
  conversationId?: string,
  linked?: {
    channel: "telegram" | "whatsapp";
    linkId: string;
    envelope: unknown;
  },
  audience?: number,
) {
  const { userId, workspace } = owner;
  const channel = linked?.channel ?? "web",
    link = linked?.linkId ?? null;
  const scoped = conversationId?.startsWith("bot-") ?? false;
  if (
    scoped !== (audience !== undefined) ||
    (scoped &&
      (linked ||
        input.draftRef !== undefined ||
        input.attachment !== undefined))
  )
    throw new AdmissionError(400);
  if (sensitive(input.text) || sensitive(input.attachment ?? ""))
    throw new AdmissionError(400);
  const stored = linked?.envelope ?? input;
  const digest = hash(
    userId,
    workspace,
    channel,
    conversationId ?? null,
    link,
    stored,
    ...(scoped ? [audience] : []),
  );
  if (
    workspace === null &&
    conversationId === undefined &&
    !linked &&
    morningLabel(input)
  )
    return admitMorning(userId, id, input, digest);
  const request =
    !linked &&
    !scoped &&
    !workspace &&
    !conversationId &&
    !input.attachment &&
    !input.draftRef
      ? cloudTurn(input.text)
      : undefined;
  const capability = request && "plugin" in request ? request.plugin : "*";
  return db.$transaction(async (tx) => {
    // Transaction locks work on a pooled Neon connection. Always use this order.
    await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtextextended(${id},511))`;
    const [prior] = await tx.$queryRaw<
      (Pick<Intent, "owner_id" | "workspace" | "conversation" | "digest"> & {
        expired: boolean;
      })[]
    >`SELECT owner_id,workspace,conversation,digest,false AS expired FROM assistant_intents WHERE id=${id}
     UNION ALL SELECT null,null,null,digest,actor_hash=replay_actor(${userId},${workspace}::text,${channel}) AND digest=${digest}
     FROM assistant_replays WHERE key_hash=sha256(convert_to(${id}::text,'UTF8'))`;
    if (prior) {
      if (prior.expired) throw new AdmissionError(410);
      if (
        prior.owner_id !== userId ||
        prior.workspace !== workspace ||
        prior.digest !== digest ||
        !prior.conversation
      )
        throw new AdmissionError(409);
      return { fresh: false, id, conversation: prior.conversation };
    }
    if (workspace) {
      await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtextextended(${workspace},512))`;
      await tx.membership.findFirstOrThrow({
        where: { userId, orgId: workspace },
      });
    }
    await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtextextended(${userId},513))`;
    const [count] = await tx.$queryRaw<
      { mine: number; shared: number }[]
    >`SELECT
 count(*) FILTER(WHERE owner_id=${userId})::int mine,count(*)::int shared
 FROM assistant_intents WHERE state IN ('queued','running') AND (owner_id=${userId} OR workspace=${workspace})`;
    if (count!.mine >= ownerLimit || count!.shared >= 80)
      throw new AdmissionError(429);
    if (link)
      await tx.channelLink.findFirstOrThrow({
        where: { id: link, userId, channel },
      });
    if (!conversationId || linked)
      await tx.user.upsert({
        where: { id: userId },
        update: {},
        create: { id: userId },
      });
    let conversation = conversationId;
    if (linked) {
      conversation = conversationId!;
      await tx.chatConversation.upsert({
        where: {
          id: conversation,
          userId,
          workspace,
          ...(await visibleSince(userId, workspace, tx)),
        },
        create: {
          id: conversation,
          userId,
          workspace,
          title: "channel:" + channel,
        },
        update: {},
      });
    } else if (conversation) {
      const c = await tx.chatConversation.findFirst({
        where: {
          id: conversation,
          userId,
          workspace,
          ...(await visibleSince(userId, workspace, tx)),
        },
      });
      if (
        !c ||
        (scoped ? c.title !== "channel:bot" : c.title.startsWith("channel:")) ||
        c.id.startsWith("tg-") ||
        c.id.startsWith("wa-")
      )
        throw new AdmissionError(404);
    } else
      conversation = (
        await tx.chatConversation.create({
          data: { userId, workspace, title: input.text.slice(0, 60) },
        })
      ).id;
    // Supersede only recoverable personal reads. A data-changing CTE
    // sees the pre-insert snapshot and commits with the replacement turn.
    // Keep the no-reader case to a single round trip.
    const previous =
      conversationId && !workspace && !linked && !scoped
        ? Prisma.sql`WITH superseded AS (
        UPDATE assistant_intents SET state='completed',version=version+1,
        reason=CASE WHEN progress->>'language'='hi' THEN 'superseded_hi' ELSE 'superseded' END,
        ended_at=now(),input=null,lease_until=null WHERE conversation=${conversationId}
        AND owner_id=${userId} AND workspace IS NULL AND channel='web' AND state IN ('running','queued')
        AND phase='executing' AND progress->>'reader' IN ('cloud','replacement'))`
        : Prisma.empty;
    await tx.$executeRaw`${previous} INSERT INTO assistant_intents(id,owner_id,workspace,channel,conversation,link_id,digest,input,grants,capability)
 VALUES (${id},${userId},${workspace},${channel},${conversation},${link},${digest},${JSON.stringify(stored)}::jsonb,intent_grant(${userId},${workspace},${capability}),${capability})`;
    if (audience !== undefined)
      await appendRoom(tx, owner, conversation, audience, id, input.text);
    return { fresh: true, id, conversation };
  });
}

export async function claimIntent(id: string, userId: string) {
  if (draining()) return;
  return db.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<
      Intent[]
    >`SELECT *, privacy_valid(owner_id,workspace,created_at) AND grants=intent_grant(owner_id,workspace,capability) AS unchanged FROM assistant_intents
 WHERE id=${id} AND owner_id=${userId} AND state IN ('queued','running') AND available_at<=now()
 AND (state='queued' OR lease_until<=now()) FOR UPDATE SKIP LOCKED`;
    if (!row) return;
    const revoked =
      !row.unchanged ||
      !row.conversation ||
      (row.workspace !== null &&
        !(await tx.membership.findFirst({
          where: { orgId: row.workspace, userId },
        }))) ||
      (row.link_id !== null &&
        !(await tx.channelLink.findFirst({
          where: { id: row.link_id, userId, channel: row.channel },
        })));
    const interrupted =
      !["accepted", "generation"].includes(row.phase) &&
      !(row.phase === "executing" && resumable(row));
    if (revoked || interrupted || row.attempts >= 3) {
      await tx.$executeRaw`UPDATE assistant_intents SET state=${interrupted ? "review" : "failed"},reason=${revoked ? "revoked" : interrupted ? "uncertain" : "attempt_limit"},input=null,ended_at=now(),version=version+1 WHERE id=${id}`;
      return;
    }
    if (row.workspace)
      await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtextextended(${row.workspace},516))`;
    await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtextextended(${userId},514))`;
    const [task] = await tx.$queryRaw<
      Intent[]
    >`UPDATE assistant_intents a SET state='running',attempts=attempts+1,
 lease_until=clock_timestamp()+interval '75 seconds',started_at=clock_timestamp(),version=version+1
 WHERE id=${id} AND expires_at>clock_timestamp()
 AND NOT EXISTS(SELECT 1 FROM assistant_intents b WHERE b.conversation=a.conversation AND b.seq<a.seq AND b.state IN ('queued','running'))
 AND (SELECT count(*) FROM assistant_intents b WHERE b.owner_id=a.owner_id AND b.state='running' AND b.lease_until>now())<3
 AND (a.workspace IS NULL OR (SELECT count(*) FROM assistant_intents b WHERE b.workspace=a.workspace AND b.state='running' AND b.lease_until>now())<8)
 RETURNING *`;
    return task;
  });
}

const readStep = z.object({ reader: z.enum(["cloud", "replacement"]) });
export function readerOf(row: Intent) {
  return row.channel === "web" && !row.workspace && row.phase === "executing"
    ? readStep.safeParse(row.progress).data?.reader
    : undefined;
}
function resumable(row: Intent) {
  return (
    Boolean(readerOf(row)) ||
    (row.channel !== "web" &&
      z
        .object({ delivery: z.object({ answer: z.string() }) })
        .safeParse(row.progress).success)
  );
}
export async function markReader(
  f: Fence,
  reader: Fence["reader"],
  hi = false,
) {
  const value = reader
    ? JSON.stringify({ reader, language: hi ? "hi" : "en" })
    : null;
  const n =
    await db.$executeRaw`UPDATE assistant_intents SET progress=${value}::jsonb
    WHERE ${currentTurn(f, 0)} AND phase='executing' AND channel='web' AND workspace IS NULL`;
  if (!n) throw Error("Read no longer current");
}
export async function staleRead(f: Fence, hi: boolean) {
  await db.$executeRaw`UPDATE assistant_intents SET state='completed',version=version+1,
    reason=${hi ? "superseded_hi" : "superseded"},ended_at=now(),input=null,lease_until=null
    WHERE ${currentTurn(f, 0)} AND phase='executing'`;
}
// Both streamed and single-statement completions must satisfy this fence.
export function currentTurn(f: Fence, increment: number) {
  f.signal.throwIfAborted();
  return Prisma.sql`id=${f.id} AND version=${f.version} AND state='running' AND lease_until>clock_timestamp() AND expires_at>clock_timestamp()
 AND conversation IS NOT NULL AND (workspace IS NULL OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id=owner_id AND m.org_id=workspace))
 AND (link_id IS NULL OR EXISTS (SELECT 1 FROM channel_links l WHERE l.user_id=owner_id AND l.id=link_id AND l.channel=assistant_intents.channel))
 AND privacy_valid(owner_id,workspace,created_at) AND grants=intent_grant(owner_id,workspace,capability) AND calls+${increment}<=10`;
}

export async function checkpoint(
  f: Fence,
  phase:
    | "executing"
    | "generation"
    | "read"
    | "tool"
    | "delivery"
    | "complete"
    | "active",
  tx: Tx = db,
  tokens?: number,
  toolName?: string,
) {
  f.signal.throwIfAborted();
  const done = phase === "complete";
  const increment = phase === "tool" || phase === "read" ? 1 : 0;
  if (toolName && !/^[A-Za-z0-9_]{1,80}$/.test(toolName))
    throw Error("Unregistered operation");
  const changed = await tx.$executeRaw`UPDATE assistant_intents SET
 state=case when ${done} then 'completed' else state end,
 phase=case when ${done || phase === "active" || phase === "read"} then phase else ${phase} end,
 tools=CASE WHEN ${toolName ?? null}::text IS NULL THEN tools ELSE array_append(tools,${toolName ?? null}::text) END,
 calls=calls+${increment}, tokens=COALESCE(${tokens ?? null}::int,tokens),
 ended_at=case when ${done} then clock_timestamp() else ended_at end,
 input=case when ${done} then null else input end,version=version+${done ? 1 : 0}
 WHERE ${currentTurn(f, increment)}
 AND (${phase} <> 'generation' OR phase IN ('accepted','generation','executing'))
 AND (${phase} <> 'executing' OR phase='accepted')
 AND (${phase} NOT IN ('read','tool') OR (phase<>'delivery' AND NOT COALESCE(progress ? 'delivery',false)))
 AND (${phase} <> 'delivery' OR (phase='executing' AND progress ? 'delivery'))`;
  if (!changed) throw Error("Turn no longer current");
}

export async function dueIntents() {
  if (draining()) return [];
  await db.$executeRaw`UPDATE assistant_intents SET state=CASE WHEN phase IN ('accepted','generation') THEN 'expired' ELSE 'review' END,
 version=version+1,reason='expiry',ended_at=now(),input=null WHERE id IN (SELECT id FROM assistant_intents
 WHERE state IN ('queued','running') AND (expires_at<=now() OR conversation IS NULL) LIMIT 200 FOR UPDATE SKIP LOCKED)`;
  await db.$executeRaw`UPDATE bot_work SET result=NULL WHERE id IN (SELECT id FROM bot_work
 WHERE result IS NOT NULL AND ended_at<now()-interval '24 hours' ORDER BY ended_at LIMIT 200 FOR UPDATE SKIP LOCKED)`;
  // Keep a compact replay tombstone after erasing sensitive inputs.
  await db.$executeRaw`WITH compacted AS (
    DELETE FROM assistant_intents WHERE id IN (
      SELECT id FROM assistant_intents WHERE ended_at<now()-interval '30 days'
      ORDER BY ended_at LIMIT 200 FOR UPDATE SKIP LOCKED)
    RETURNING id,owner_id,workspace,channel,digest,ended_at
  ), retained AS (
    INSERT INTO assistant_replays(key_hash,actor_hash,digest,forget_at)
    SELECT sha256(convert_to(id,'UTF8')), replay_actor(owner_id,workspace,channel),digest,
      ended_at+interval '90 days' FROM compacted
  ) DELETE FROM assistant_replays WHERE key_hash IN (
     SELECT key_hash FROM assistant_replays WHERE forget_at<=now()
     ORDER BY forget_at LIMIT 200 FOR UPDATE SKIP LOCKED)`;
  return db.$queryRaw<{ id: string; userId: string }[]>`WITH due AS (
 SELECT a.id,owner_id AS "userId",seq,row_number() over(partition by coalesce(workspace,owner_id) order by seq) AS n
 FROM assistant_intents a WHERE state IN ('queued','running') AND (state='queued' OR lease_until<=now())
 AND available_at<=now() AND expires_at>now() AND NOT EXISTS(
 SELECT 1 FROM assistant_intents b WHERE b.conversation=a.conversation AND b.seq<a.seq AND b.state IN ('queued','running')))
 SELECT id,"userId" FROM due ORDER BY n,seq LIMIT 100`;
}

export async function status(owner: Owner, id: string) {
  const [row] = await db.$queryRaw<
    {
      conversation: string;
      state: string;
      version: number;
      content: string | null;
    }[]
  >`
 SELECT a.conversation,a.state,a.version,CASE WHEN a.reason='superseded_hi'
    THEN 'Is beech naya message aaya. Latest reply dekho. Kuch book nahi kiya.'
    WHEN a.reason='superseded' THEN 'A newer message arrived. Check the latest reply. Nothing booked.'
    ELSE m.content END AS content FROM assistant_intents a
 JOIN chat_conversations c ON c.id=a.conversation AND c.user_id=a.owner_id AND c.workspace IS NOT DISTINCT FROM a.workspace
 LEFT JOIN chat_messages m ON m.id='out-'||a.id AND m.conversation_id=c.id AND m.role='assistant' AND a.state='completed'
 WHERE a.id=${id} AND a.owner_id=${owner.userId} AND a.workspace IS NOT DISTINCT FROM ${owner.workspace}::text AND a.channel='web'
 AND privacy_valid(a.owner_id,a.workspace,a.created_at)
 AND privacy_valid(c.user_id,c.workspace,c.created_at)
 AND (a.state<>'completed' OR a.capability='*' OR a.grants=intent_grant(a.owner_id,a.workspace,a.capability))
 AND (a.conversation NOT LIKE 'bot-%' OR bot_current(a.id))
 AND (a.workspace IS NULL OR EXISTS(SELECT 1 FROM memberships b WHERE b.user_id=a.owner_id AND b.org_id=a.workspace))`;
  if (row) return row;
  const [expired] = await db.$queryRaw<
    { ok: boolean }[]
  >`SELECT true AS ok FROM assistant_replays
  WHERE key_hash=sha256(convert_to(${id}::text,'UTF8'))
  AND actor_hash=replay_actor(${owner.userId},${owner.workspace}::text,'web')`;
  if (expired) throw new AdmissionError(410);
}
export async function cancelIntent({ userId, workspace }: Owner, id: string) {
  return db.$executeRaw`UPDATE assistant_intents SET state='canceled',reason='user',ended_at=now(),version=version+1,input=null
 WHERE id=${id} AND owner_id=${userId} AND workspace IS NOT DISTINCT FROM ${workspace}::text AND channel='web'
 AND privacy_valid(owner_id,workspace,created_at)
 AND (state='queued' OR (state='running' AND (phase IN ('accepted','generation') OR (phase='executing' AND progress ? 'reader'))))
 AND (workspace IS NULL OR EXISTS(SELECT 1 FROM memberships m WHERE m.user_id=owner_id AND m.org_id=workspace))`;
}
