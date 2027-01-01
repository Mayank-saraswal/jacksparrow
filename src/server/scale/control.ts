import "server-only";
import { clearReportNotes } from "@/server/agent/report-plan";
import { z } from "zod";
import { Prisma } from "../../../generated/prisma";
import { db } from "@/server/db";
import type { Owner } from "./intent";
import { liveSession } from "@/server/privacy/access";

const roomId = z.string().min(1).max(128);
const version = z.number().int().positive().max(2147483647);
export const target = z.union([
  z.strictObject({ id: z.string().uuid().toLowerCase(), version }),
  z.strictObject({
    id: roomId,
    version: z.number().int().nonnegative().max(2147483647),
    kind: z.literal("work"),
  }),
  z.strictObject({
    id: roomId,
    version: z.number().int().nonnegative().max(2147483647),
    kind: z.literal("approval"),
    action: roomId,
  }),
]);
export type Target = z.infer<typeof target>;
type Tx = Prisma.TransactionClient;
export class Changed extends Error {}
const visible = (
  o: Owner,
) => Prisma.sql`a.channel='web' AND a.owner_id=${o.userId} AND a.workspace IS NOT DISTINCT FROM ${o.workspace}::text
 AND c.id=a.conversation AND c.user_id=a.owner_id AND c.workspace IS NOT DISTINCT FROM a.workspace
 AND privacy_valid(c.user_id,c.workspace,c.created_at) AND privacy_valid(a.owner_id,a.workspace,a.created_at)
 AND a.grants=intent_grant(a.owner_id,a.workspace,a.capability)
 AND (a.workspace IS NULL OR EXISTS (SELECT FROM memberships m WHERE m.org_id=a.workspace AND m.user_id=a.owner_id))
 AND a.conversation !~ '^(tg|wa)-' AND (c.title NOT LIKE 'channel:%' OR a.conversation LIKE 'bot-%')
 AND (a.conversation NOT LIKE 'bot-%' OR bot_current(a.id))`;
const safe = Prisma.sql`(a.phase IN ('accepted','generation') OR (a.phase='executing' AND a.progress ? 'reader'))`;
const active = Prisma.sql`a.state IN ('queued','running') AND a.expires_at>clock_timestamp()`;

// One request cursor per logical turn. An id is a position, never authority.
// Never send raw sequences (global), inputs, provider data or generated text here.
export async function resume(o: Owner, p: URLSearchParams) {
  const args = z
    .strictObject({
      resume: z.literal("1"),
      conversationId: roomId.optional(),
      before: z.string().uuid().optional(),
      audience: z.coerce.number().int().positive().optional(),
      limit: z.coerce.number().int().min(1).max(32).default(16),
      active: z.literal("1").optional(),
    })
    .safeParse(Object.fromEntries(p)).data;
  if (
    !args ||
    Boolean(args.conversationId?.startsWith("bot-")) !==
      (args.audience !== undefined)
  )
    return new Response(null, { status: 400 });
  const { conversationId: room, audience, limit, before } = args;
  const epoch = await liveSession(o.userId, o.workspace);
  if (!epoch) return new Response(null, { status: 404 });
  const filter = Prisma.sql`${visible(o)}
 AND ${room ? Prisma.sql`a.conversation=${room}` : Prisma.sql`a.conversation NOT LIKE 'bot-%'`}
 ${audience ? Prisma.sql`AND EXISTS(SELECT FROM bot_turns t WHERE t.id=a.id AND t.audience=${audience})` : Prisma.empty}
 ${args.active ? Prisma.sql`AND ${active}` : Prisma.empty}`;
  const rows = await db.$transaction(
    async (tx) => {
      if (room) {
        const [valid] = await tx.$queryRaw<
          unknown[]
        >`SELECT 1 FROM chat_conversations c WHERE c.id=${room}
      AND c.user_id=${o.userId} AND c.workspace IS NOT DISTINCT FROM ${o.workspace}::text
      AND privacy_valid(c.user_id,c.workspace,c.created_at)
      AND ${audience ? Prisma.sql`EXISTS(SELECT FROM bot_rooms r WHERE r.id=c.id AND r.owner_id=c.user_id AND r.scope=coalesce(c.workspace,'') AND r.revision=${audience} AND bot_room_open(r))` : Prisma.sql`c.title NOT LIKE 'channel:%' AND c.id !~ '^(tg|wa)-'`}`;
        if (!valid) return null;
      }
      const edge = before
        ? (
            await tx.$queryRaw<
              { seq: bigint }[]
            >`SELECT a.seq FROM assistant_intents a JOIN chat_conversations c ON c.id=a.conversation WHERE a.id=${before} AND ${filter}`
          )[0]
        : undefined;
      if (before && !edge) throw new Changed();
      const items = await tx.$queryRaw<
        {
          id: string;
          conversation: string;
          version: number;
          state: string;
          canStop: boolean;
        }[]
      >`
     SELECT a.id,a.conversation,a.version,a.state,coalesce((${active}) AND ${safe},false) "canStop"
     FROM assistant_intents a JOIN chat_conversations c ON c.id=a.conversation
     WHERE ${filter} ${edge ? Prisma.sql`AND a.seq<${edge.seq}` : Prisma.empty}
     ORDER BY a.seq DESC LIMIT ${limit + 1}`;
      const tasks =
        room && !audience && !before
          ? await tx.$queryRaw<Target[]>`
    SELECT k.id,k.kind,k.version,p.id AS action FROM assistant_tasks k
    LEFT JOIN pending_actions p ON k.kind='approval' AND p.task_id=k.id AND p.user_id=k.user_id AND p.conversation_id=k.conversation_id AND p.channel='web' AND p.status IN ('pending','approved')
    WHERE k.user_id=${o.userId} AND k.workspace IS NOT DISTINCT FROM ${o.workspace}::text AND k.conversation_id=${room}
    AND (k.workspace IS NULL OR EXISTS (SELECT FROM memberships m WHERE m.org_id=k.workspace AND m.user_id=k.user_id))
    AND privacy_valid(k.user_id,k.workspace,k."createdAt") AND k."expiresAt">clock_timestamp()
    AND ((k.kind='work' AND k.state IN ('waiting_for_event','queued','running')) OR
    (p.id IS NOT NULL AND k.state IN ('waiting_for_approval','queued') AND k.attempts=0))
    ORDER BY k."createdAt" DESC,k.id DESC LIMIT 2`
          : [];
      const task = tasks.length === 1 ? tasks[0] : null;
      return {
        ...(tasks.length > 1 && { ambiguous: true }),
        task:
          task && "kind" in task && task.kind === "work"
            ? { kind: task.kind, id: task.id, version: task.version }
            : task,
        items: items.slice(0, limit),
        next: items.length > limit ? items[limit - 1]!.id : null,
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
  if (!rows || epoch !== (await liveSession(o.userId, o.workspace)))
    return new Response(null, { status: 404 });
  return Response.json(rows, {
    headers: { "cache-control": "private, no-store" },
  });
}

// The version and exact room come from the last authenticated observation.
// The competing worker also locks this row before completion or a new phase.
export async function interrupt(
  tx: Tx,
  o: Owner,
  room: string | undefined,
  t: Target,
  replace: boolean,
) {
  if ("kind" in t) {
    if (!room || /^(?:bot|tg|wa)-/.test(room)) throw new Changed();
    // Match approval proof order. Never hold these locks over a provider call.
    if (t.kind === "approval")
      await tx.$queryRaw`SELECT id FROM chat_conversations WHERE id=${room} AND user_id=${o.userId} AND workspace IS NOT DISTINCT FROM ${o.workspace}::text FOR UPDATE`;
    const [row] = await tx.$queryRaw<{ id: string; scope: unknown }[]>`
   SELECT k.id,k.scope FROM assistant_tasks k JOIN chat_conversations c ON c.id=k.conversation_id AND c.user_id=k.user_id
   WHERE k.user_id=${o.userId} AND k.id=${t.id} AND k.version=${t.version} AND k.kind=${t.kind}
   AND (k.workspace IS NULL OR EXISTS (SELECT FROM memberships m WHERE m.org_id=k.workspace AND m.user_id=k.user_id))
   AND k.conversation_id=${room} AND c.title NOT LIKE 'channel:%' AND c.workspace IS NOT DISTINCT FROM k.workspace
   AND k.workspace IS NOT DISTINCT FROM ${o.workspace}::text AND privacy_valid(k.user_id,k.workspace,k."createdAt")
   AND privacy_valid(c.user_id,c.workspace,c.created_at) AND k."expiresAt">clock_timestamp()
   AND ((k.kind='work' AND k.state IN ('waiting_for_event','queued','running')) OR
   (k.kind='approval' AND k.state IN ('waiting_for_approval','queued') AND k.attempts=0 AND k."leaseUntil" IS NULL
    AND NOT EXISTS(SELECT FROM assistant_effects e WHERE e.task_id=k.id)
    AND NOT EXISTS(SELECT FROM assistant_runs r WHERE r."taskId"=k.id)))
   FOR UPDATE OF k`;
    if (!row) throw new Changed();
    if (t.kind === "approval") {
      const n = await tx.pendingAction.updateMany({
        where: {
          id: t.action,
          taskId: t.id,
          userId: o.userId,
          conversationId: room,
          channel: "web",
          status: { in: ["approved", "pending"] },
        },
        data: { status: "canceled", resolvedAt: new Date() },
      });
      if (n.count !== 1) throw new Changed();
    }
    await tx.assistantTask.update({
      where: { id: t.id, version: t.version },
      data: {
        state: "canceled",
        ...(t.kind === "work" ? { scope: clearReportNotes(row.scope) } : {}),
        version: { increment: 1 },
        paused: false,
        leaseUntil: null,
        wakeAt: null,
      },
    });
    await tx.assistantRun.updateMany({
      where: { taskId: t.id, endedAt: null },
      data: { endedAt: new Date(), state: "canceled" },
    });
    return;
  }
  const [row] = await tx.$queryRaw<
    { state: string; version: number; canStop: boolean }[]
  >`
  SELECT a.state,a.version,coalesce((${active}) AND ${safe},false) "canStop"
  FROM assistant_intents a JOIN chat_conversations c ON c.id=a.conversation
  WHERE a.id=${t.id} AND ${visible(o)} AND (${room ?? null}::text IS NULL OR a.conversation=${room ?? null}) FOR UPDATE OF a`;
  if (!row) throw new Changed();
  if (!replace && row.state === "canceled" && row.version === t.version + 1)
    return;
  if (!row.canStop || row.version !== t.version) throw new Changed();
  await tx.$executeRaw`UPDATE assistant_intents SET state='canceled',reason=${replace ? "redirect" : "user"},ended_at=clock_timestamp(),
 version=version+1,input=NULL,lease_until=NULL WHERE id=${t.id} AND version=${t.version}`;
}
