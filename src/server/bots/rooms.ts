import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma } from "../../../generated/prisma";
import { db } from "@/server/db";
import { accountKey } from "@/server/agent/binding";
import {
  routeBots,
  type BotProfile,
  type Room,
  type Roster,
  type Timeline,
} from "@/lib/bot-contract";
import type { Owner } from "@/server/scale/intent";

export type Tx = Prisma.TransactionClient;
export class RoomError extends Error {
  constructor(readonly status = 409) {
    super("Chat unavailable");
  }
}
const id = z.string().uuid(),
  version = z.number().int().positive();
export const roomId = z.string().regex(/^bot-[a-f0-9-]{36}$/);
const profile = {
  name: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_-]{0,23}$/i)
    .refine((s) => s.toLowerCase() !== "hedwigs"),
  role: z.enum(["analyst", "writer", "planner"]),
  gmail: z.boolean(),
  reminders: z.boolean(),
};
const members = z
  .array(id)
  .min(1)
  .max(5)
  .refine((a) => new Set(a).size === a.length);
export const changes = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("create"), ...profile }),
  z.strictObject({
    action: z.literal("edit"),
    id,
    revision: version,
    enabled: z.boolean(),
    ...profile,
  }),
  z.strictObject({
    action: z.literal("group"),
    name: z
      .string()
      .trim()
      .min(1)
      .max(48)
      .regex(/^[\p{L}\p{M}\p{N} ._-]+$/u),
    members,
  }),
  z.strictObject({
    action: z.literal("members"),
    id: roomId,
    revision: version,
    members,
  }),
  z.strictObject({
    action: z.literal("seen"),
    id: roomId,
    revision: version,
    seq: z.string().regex(/^\d{1,18}$/),
  }),
]);
const scope = (o: Owner) => o.workspace ?? "";
const roomFields = Prisma.sql`r.id,r.name,r.kind,r.lead,r.members,r.revision,bot_room_open(r) AS open,
 EXISTS(SELECT 1 FROM bot_turns t WHERE t.room=r.id AND t.audience=r.revision AND t.seq>r.seen AND t.completed_at IS NOT NULL) AS unread,
 EXISTS(SELECT 1 FROM assistant_intents a WHERE a.conversation=r.id AND a.state IN ('queued','running')) AS busy`;
export async function lockOwner(tx: Tx, o: Owner) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${o.userId},513))`;
  if (
    o.workspace &&
    !(await tx.membership.findFirst({
      where: { userId: o.userId, orgId: o.workspace },
    }))
  )
    throw new RoomError(403);
}
export async function ensurePrimary(tx: Tx, o: Owner) {
  const u = o.userId,
    s = scope(o);
  await lockOwner(tx, o);
  await tx.$executeRaw`WITH u AS (INSERT INTO users(id,updated_at) VALUES(${u},now()) ON CONFLICT DO NOTHING)
 INSERT INTO bot_profiles(id,owner_id,scope,name,role)
 VALUES(hedwigs_primary(${u},${s}),${u},${s},'Hedwigs','primary') ON CONFLICT DO NOTHING`;
}
function profiles(tx: Tx, o: Owner) {
  return tx.$queryRaw<
    BotProfile[]
  >`SELECT id,name,role,enabled,revision,reminders,gmail_key IS NOT NULL gmail
 FROM bot_profiles WHERE owner_id=${o.userId} AND scope=${scope(o)} AND privacy_open(owner_id) AND (role='primary' OR created_at>=privacy_since(owner_id,nullif(scope,'')))
 ORDER BY (role='primary') DESC,created_at,id LIMIT 25`;
}
export async function roster(o: Owner): Promise<Roster> {
  return db.$transaction(
    async (tx) => {
      await lockOwner(tx, o);
      let bots = await profiles(tx, o);
      if (!bots.some((b) => b.role === "primary")) {
        await ensurePrimary(tx, o);
        bots = await profiles(tx, o);
      }
      const rooms = await tx.$queryRaw<
        Room[]
      >`SELECT ${roomFields} FROM bot_rooms r
    WHERE r.owner_id=${o.userId} AND r.scope=${scope(o)} AND EXISTS(SELECT FROM chat_conversations c WHERE c.id=r.id AND privacy_valid(c.user_id,c.workspace,c.created_at)) ORDER BY updated_at DESC,r.id LIMIT 75`;
      return { bots, rooms, workspace: Boolean(o.workspace) };
    },
    { isolationLevel: "ReadCommitted" },
  );
}
export async function roomFor(tx: Tx, o: Owner, key: string) {
  const [room] = await tx.$queryRaw<
    Room[]
  >`SELECT ${roomFields} FROM bot_rooms r
  JOIN chat_conversations c ON c.id=r.id AND c.user_id=r.owner_id AND c.workspace IS NOT DISTINCT FROM nullif(r.scope,'')
  WHERE r.id=${key} AND r.owner_id=${o.userId} AND r.scope=${scope(o)}`;
  if (!room?.open) throw new RoomError(404);
  return room;
}

export async function history(
  o: Owner,
  key: string,
  before?: string,
  result?: string,
): Promise<Timeline> {
  return db.$transaction(async (tx) => {
    const room = await roomFor(tx, o, key);
    const turns = await tx.$queryRaw<
      Timeline["turns"]
    >`SELECT t.id,t.seq::text AS seq,i.content AS text,b.name AS actor,a.version,
   CASE WHEN t.completed_at IS NOT NULL THEN m.content END AS result,
   CASE WHEN a.reason='budget' THEN 'limit' ELSE coalesce(a.state,CASE WHEN t.completed_at IS NULL THEN 'failed' ELSE 'completed' END) END AS state
   FROM bot_turns t JOIN bot_rooms r ON t.room=r.id
   JOIN bot_profiles b ON b.id=t.speaker AND b.owner_id=r.owner_id AND b.scope=r.scope
   JOIN chat_messages i ON i.id='in-'||t.id AND i.conversation_id=r.id
   LEFT JOIN chat_messages m ON m.id='out-'||t.id AND m.conversation_id=r.id
   LEFT JOIN assistant_intents a ON a.id=t.id AND a.owner_id=r.owner_id
   WHERE r.id=${key} AND r.owner_id=${o.userId} AND r.scope=${scope(o)}
    AND (${result ?? null}::text IS NULL OR (t.id=${result ?? null} AND t.audience=r.revision AND t.completed_at IS NOT NULL))
    AND (t.receipt->>'kind' IS DISTINCT FROM 'priority' OR bot_current(t.id))
    AND bot_room_open(r) AND r.revision=${room.revision} AND (t.audience=r.revision OR r.kind='direct')
    AND t.seq<coalesce(${before ?? null}::bigint,9223372036854775807)
   ORDER BY t.seq DESC LIMIT 40`;
    if (result && turns.length !== 1) throw new RoomError(404);
    return { room, turns: turns.reverse() };
  });
}
export async function change(
  o: Owner,
  c: z.infer<typeof changes>,
  epoch?: string,
) {
  const u = o.userId,
    s = scope(o);
  let binding: string | null = null;
  if (c.action === "create" || c.action === "edit") {
    if (s && (c.reminders || c.gmail)) throw new RoomError(403);
    if (c.gmail)
      binding = await accountKey(u, "gmail").catch(() => {
        throw new RoomError(403);
      });
  }
  return db.$transaction(async (tx) => {
    if (s) {
      const [member] = await tx.$queryRaw<
        { key: string }[]
      >`SELECT access_key::text AS key FROM memberships WHERE user_id=${u} AND org_id=${s} FOR SHARE`;
      if (!member || (epoch && member.key !== epoch)) throw new RoomError(403);
    }
    await ensurePrimary(tx, o);
    if (c.action === "seen") {
      await tx.$executeRaw`UPDATE bot_rooms r SET seen=greatest(seen,${BigInt(c.seq)}) WHERE id=${c.id} AND owner_id=${u}
    AND scope=${s} AND revision=${c.revision} AND bot_room_open(r)
    AND EXISTS (SELECT 1 FROM bot_turns t WHERE t.room=r.id AND t.seq=${BigInt(c.seq)} AND t.audience=r.revision AND completed_at IS NOT NULL)`;
      return c.id;
    }
    const list = await profiles(tx, o);
    const primary = list.find((p) => p.role === "primary")!;
    let lead = primary.id,
      audience: string[] = [];
    if (c.action === "group" || c.action === "members") {
      if (
        !c.members.every((id) =>
          list.some((b) => b.enabled && b.role !== "primary" && b.id === id),
        )
      )
        throw new RoomError();
      audience = [lead, ...c.members];
    }
    if (c.action === "edit" || c.action === "members") {
      let affected: { id: string }[];
      if (c.action === "edit") {
        if (!list.some((item) => item.id === c.id)) throw new RoomError(404);
        const changed =
          await tx.$executeRaw`UPDATE bot_profiles SET name=${c.name},role=${c.role},revision=revision+1,
       gmail_key=${binding},reminders=${c.reminders},enabled=${c.enabled}
       WHERE id=${c.id} AND owner_id=${u} AND scope=${s} AND role<>'primary' AND revision=${c.revision}
       AND (gmail_key IS NULL OR ${binding}::text IS NULL OR gmail_key=${binding})`;
        if (changed !== 1) throw new RoomError();
        affected =
          await tx.$queryRaw`UPDATE bot_rooms SET revision=revision+1,updated_at=clock_timestamp(),
       name=CASE WHEN kind='direct' THEN ${c.name} ELSE name END
       WHERE owner_id=${u} AND scope=${s} AND ${c.id}=ANY(members) RETURNING id`;
      } else {
        affected =
          await tx.$queryRaw`UPDATE bot_rooms SET members=${audience}::text[],revision=revision+1,updated_at=clock_timestamp()
       WHERE id=${c.id} AND owner_id=${u} AND scope=${s} AND kind='group' AND revision=${c.revision}
       AND EXISTS(SELECT FROM chat_conversations v WHERE v.id=bot_rooms.id AND privacy_valid(v.user_id,v.workspace,v.created_at)) RETURNING id`;
      }
      if (!affected.length) throw new RoomError();
      await tx.$executeRaw`UPDATE assistant_intents SET state='canceled',reason='audience_changed',version=version+1,ended_at=clock_timestamp(),input=NULL
     WHERE owner_id=${u} AND conversation=ANY(${affected.map((r) => r.id)}::text[]) AND state IN ('running','queued')`;
      return c.id;
    }
    if (c.action === "create") {
      if (list.length >= 25) throw new RoomError(429);
      lead = randomUUID();
      audience = [lead];
      await tx.$executeRaw`INSERT INTO bot_profiles(id,owner_id,scope,name,role,gmail_key,reminders)
   VALUES(${lead},${u},${s},${c.name},${c.role},${binding},${c.reminders})`;
    } else if (
      await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM bot_rooms WHERE owner_id=${u} AND scope=${s} AND kind='group' OFFSET 49 LIMIT 1`.then(
        (rows) => rows.length,
      )
    )
      throw new RoomError(429);
    const key = "bot-" + randomUUID();
    await tx.chatConversation.create({
      data: {
        id: key,
        userId: u,
        workspace: o.workspace,
        title: "channel:bot",
      },
    });
    await tx.$executeRaw`INSERT INTO bot_rooms(id,owner_id,scope,name,kind,lead,members)
   VALUES(${key},${u},${s},${c.name},${c.action === "create" ? "direct" : "group"},${lead},${audience}::text[])`;
    return key;
  });
}

// Called under the existing short admission lock, before the outbox commits.
export async function appendRoom(
  tx: Tx,
  o: Owner,
  key: string,
  revision: number,
  id: string,
  text: string,
) {
  const room = await roomFor(tx, o, key);
  if (room.revision !== revision) throw new RoomError();
  const people = (await profiles(tx, o)).filter((b) =>
    room.members.includes(b.id),
  );
  const route = routeBots(people, room.lead, room.kind === "group", text);
  if (!route) throw new RoomError(400);
  await tx.$executeRaw`WITH admitted AS (
    UPDATE assistant_intents SET expires_at=least(expires_at,clock_timestamp()+interval '5 minutes')
    WHERE id=${id} AND owner_id=${o.userId} AND conversation=${key}
    RETURNING id,conversation,seq,expires_at)
    INSERT INTO bot_turns(id,room,seq,audience,speaker,recipients,deadline)
 SELECT id,conversation,seq,${revision},${route.speaker},${route.recipients}::text[],expires_at FROM admitted`;
  await tx.chatMessage.create({
    data: { id: "in-" + id, role: "user", content: text, conversationId: key },
  });
  await tx.$executeRaw`UPDATE bot_rooms SET updated_at=clock_timestamp() WHERE id=${key}`;
}
