import { interrupt, target, Changed } from "./control";
import { reservePage } from "./recovery";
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
    redirect: target.optional(),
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
  reason?: string | null;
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
  redirected?: boolean;
  reader?: "cloud" | "replacement";
  signal: AbortSignal;
  closeModel?: (error?: unknown) => Promise<void>;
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
export async function dispatchIntent(
  id: string,
  userId: string,
  predecessor?: string,
) {
  // Losing the hint is safe. The indexed row is the outbox.
  await Promise.race([
    inngest
      .send({
        // A predecessor finishing makes a previously blocked head eligible.
        // Its earlier ingress hint may already have been consumed and skipped.
        id: "turn-" + hash(id, userId, predecessor ?? null),
        name: "assistant/turn",
        data: { id, userId },
      })
      .catch(() => undefined),
    new Promise<void>((resolve) => {
      setTimeout(resolve, 350).unref();
    }),
  ]);
}
// Direct private chat uses the same admission locks in a single database
// call. Never trust a replay as a result: status() still checks live access.
async function admitDirect(
  userId: string,
  id: string,
  input: Content,
  digest: string,
  room?: string,
) {
  const [row] = await db.$queryRaw<
    { code: number; room: string | null }[]
  >`SELECT * FROM admit_direct(
    ${id},${userId},${room ?? null}::text,${randomUUID()},${input.text.slice(0, 60)},${digest},${JSON.stringify(input)}::jsonb)`;
  if (!row?.room || ![200, 201].includes(row.code))
    throw new AdmissionError(row?.code ?? 503);
  return { fresh: row.code === 201, id, conversation: row.room };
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
    original?: { id: number; date: number; digest: string; key: string };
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
  if (
    input.redirect &&
    (!conversationId ||
      linked ||
      input.attachment !== undefined ||
      input.draftRef ||
      input.redirect.id === id ||
      /^(?:yes|haan|approve|send it|bhej do|no,? cancel|review draft)\b/i.test(
        input.text,
      ))
  )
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
    !input.redirect &&
    !scoped &&
    !linked &&
    (conversationId !== undefined || morningLabel(input))
  )
    return admitDirect(userId, id, input, digest, conversationId);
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
  // New plain private chats already have an atomic admission path. The
  // function pins the same wildcard grant, actor, digest and queue limits.
  if (
    workspace === null &&
    !linked &&
    !scoped &&
    conversationId === undefined &&
    !input.redirect &&
    input.attachment === undefined &&
    input.draftRef === undefined &&
    !request
  )
    return admitDirect(userId, id, input, digest);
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
    if (input.redirect) {
      await interrupt(tx, owner, conversationId, input.redirect, true);
      // Never jump ahead of another live message or guess its intended target.
      if (
        (
          await tx.$queryRaw<
            unknown[]
          >`SELECT 1 FROM assistant_intents WHERE conversation=${conversationId} AND state IN ('queued','running') LIMIT 1`
        ).length
      )
        throw new Changed();
    }
    let redirected = false;
    if (
      linked?.channel === "telegram" &&
      linked.original &&
      !workspace &&
      conversationId
    ) {
      const q = linked.original;
      const [found] = await tx.$queryRaw<
        { text: string }[]
      >`SELECT a.input->>'text' AS text FROM assistant_intents a
        JOIN channel_links l ON l.id=a.link_id AND l.user_id=a.owner_id AND l.channel=a.channel
        JOIN chat_conversations c ON c.id=a.conversation AND c.user_id=a.owner_id AND c.title='channel:telegram' AND c.workspace IS NULL
        WHERE a.id=${q.key} AND a.owner_id=${userId} AND a.channel='telegram' AND a.link_id=${link} AND a.workspace IS NULL
        AND a.conversation=${conversationId} AND a.state IN ('queued','running') AND a.expires_at>clock_timestamp()
        AND a.progress IS NULL AND (a.phase='accepted' OR (a.phase='executing' AND a.reason='composing'))
        AND privacy_valid(a.owner_id,NULL,a.created_at) AND privacy_valid(c.user_id,NULL,c.created_at)
        AND a.grants=intent_grant(a.owner_id,NULL,a.capability)
        AND a.input->'telegram'->'claims' @> ${JSON.stringify({ messageId: q.id, date: q.date, unsafe: false, linkId: link, receipt: null, ref: null })}::jsonb
        AND NOT EXISTS(SELECT FROM assistant_intents b WHERE b.conversation=a.conversation AND b.seq>a.seq)
        FOR UPDATE OF a`;
      if (found && hash(found.text) === q.digest) {
        await tx.$executeRaw`UPDATE assistant_intents SET state='canceled',reason='redirect',version=version+1,
        input=null,lease_until=null,ended_at=clock_timestamp() WHERE id=${q.key}`;
        redirected = true;
      }
    }
    const [count] = await tx.$queryRaw<
      { mine: number; shared: number; congested: boolean }[]
    >`SELECT
 count(*) FILTER(WHERE owner_id=${userId})::int mine,count(*)::int shared,turn_congested() congested
 FROM assistant_intents WHERE state IN ('queued','running') AND (owner_id=${userId} OR workspace=${workspace})`;
    if (count!.mine >= ownerLimit || count!.shared >= 80 || count!.congested)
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
    await tx.$executeRaw`INSERT INTO assistant_intents(id,owner_id,workspace,channel,conversation,link_id,digest,input,grants,capability,reason)
 VALUES (${id},${userId},${workspace},${channel},${conversation},${link},${digest},${JSON.stringify(stored)}::jsonb,intent_grant(${userId},${workspace},${capability}),${capability},${redirected ? "redirected" : null})`;
    if (audience !== undefined)
      await appendRoom(tx, owner, conversation, audience, id, input.text);
    return { fresh: true, id, conversation };
  });
}

export async function claimIntent(
  id: string,
  userId: string,
  wake?: string,
  immediate = false,
) {
  if (draining()) return;
  if (immediate && !wake) {
    const [claimed] = await db.$queryRaw<
      Intent[]
    >`SELECT * FROM claim_direct(${id},${userId})`;
    if (claimed) return claimed;
  }
  return db.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<
      Intent[]
    >`SELECT *, privacy_valid(owner_id,workspace,created_at) AND grants=intent_grant(owner_id,workspace,capability) AS unchanged FROM assistant_intents
 WHERE id=${id} AND owner_id=${userId} AND state IN ('queued','running') AND available_at<=now()
 AND (state='queued' OR lease_until<=now())
 AND (${wake ?? null}::uuid IS NULL OR (wake_token=${wake ?? null}::uuid AND wake_version=version AND wake_until>clock_timestamp()))
 FOR UPDATE SKIP LOCKED`;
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
 AND (${wake ?? null}::uuid IS NULL OR (wake_token=${wake ?? null}::uuid AND wake_version=version AND wake_until>clock_timestamp()))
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
    | "composing"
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
 reason=case when ${phase}='composing' then 'composing' else reason end,
 phase=case when ${phase}='composing' then phase when ${done || phase === "active" || phase === "read"} then phase else ${phase} end,
 tools=CASE WHEN ${toolName ?? null}::text IS NULL THEN tools ELSE array_append(tools,${toolName ?? null}::text) END,
 calls=calls+${increment}, tokens=COALESCE(${tokens ?? null}::int,tokens),
 ended_at=case when ${done} then clock_timestamp() else ended_at end,
 input=case when ${done} then null else input end,version=version+${done ? 1 : 0}
 WHERE ${currentTurn(f, increment)}
 AND (${phase} <> 'composing' OR (phase='executing' AND progress IS NULL AND channel='telegram'))
 AND (${phase} <> 'generation' OR phase IN ('accepted','generation','executing'))
 AND (${phase} <> 'executing' OR phase='accepted')
 AND (${phase} NOT IN ('read','tool') OR (phase<>'delivery' AND NOT COALESCE(progress ? 'delivery',false)))
 AND (${phase} <> 'delivery' OR (phase='executing' AND progress ? 'delivery'))`;
  if (!changed) throw Error("Turn no longer current");
}

export async function maintainTurns() {
  if (draining()) return;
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
}
export async function dueIntents() {
  if (draining()) return [];
  await maintainTurns();
  return (await reservePage("turn")).map(({ id, userId }) => ({ id, userId }));
}

export async function status(owner: Owner, id: string) {
  const [row] = await db.$queryRaw<
    {
      conversation: string;
      state: string;
      version: number;
      content: string | null;
      canStop: boolean;
      notice: "busy" | "budget" | null;
    }[]
  >`
 SELECT a.conversation,a.state,a.version,
 coalesce(a.state IN ('queued','running') AND (a.phase IN ('accepted','generation') OR (a.phase='executing' AND a.progress ? 'reader')),false) "canStop",
 CASE WHEN a.state IN ('queued','failed') AND a.reason IN ('busy','budget') THEN a.reason END notice,
 CASE WHEN a.reason='superseded_hi'
    THEN 'Is beech naya message aaya. Latest reply dekho. Kuch book nahi kiya.'
    WHEN a.reason='superseded' THEN 'A newer message arrived. Check the latest reply. Nothing booked.'
    WHEN a.reason='busy' AND a.state='queued' THEN 'The service is busy. I’ll retry while this request is active.'
    WHEN a.reason='busy' AND a.state='failed' THEN 'The service is busy. I couldn’t complete this request.'
    WHEN a.reason='budget' AND a.state='failed' THEN 'This request reached its usage limit. Try a narrower request.'
    ELSE m.content END AS content FROM assistant_intents a
 JOIN chat_conversations c ON c.id=a.conversation AND c.user_id=a.owner_id AND c.workspace IS NOT DISTINCT FROM a.workspace
 LEFT JOIN chat_messages m ON m.id='out-'||a.id AND m.conversation_id=c.id AND m.role='assistant' AND a.state='completed'
 WHERE a.id=${id} AND a.owner_id=${owner.userId} AND a.workspace IS NOT DISTINCT FROM ${owner.workspace}::text AND a.channel='web'
 AND privacy_valid(a.owner_id,a.workspace,a.created_at)
 AND privacy_valid(c.user_id,c.workspace,c.created_at)
 AND (a.state IN ('failed','review','expired','canceled') OR a.grants=intent_grant(a.owner_id,a.workspace,a.capability))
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
 AND (conversation NOT LIKE 'bot-%' OR bot_current(assistant_intents.id))
 AND EXISTS(SELECT FROM chat_conversations c WHERE c.id=assistant_intents.conversation AND c.user_id=assistant_intents.owner_id AND c.workspace IS NOT DISTINCT FROM assistant_intents.workspace AND privacy_valid(c.user_id,c.workspace,c.created_at))
 AND grants=intent_grant(owner_id,workspace,capability)
 AND state IN ('queued','running') AND (phase IN ('accepted','generation') OR (phase='executing' AND progress ? 'reader'))
 AND (workspace IS NULL OR EXISTS(SELECT 1 FROM memberships m WHERE m.user_id=owner_id AND m.org_id=workspace))`;
}
