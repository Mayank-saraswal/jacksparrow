import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/server/db";
import { assertMember } from "@/server/authz";
import {
  ensurePrimary,
  lockOwner,
  roomFor,
  type Tx,
} from "@/server/bots/rooms";
import { offlineOnly } from "./guard";

// Issued by the trusted fixture after liveSession. Never parsed from the
// template request. An epoch cannot act as the principal on its own.
const identity = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const uuid = z.uuid().toLowerCase();
const principal = z.strictObject({
  userId: identity,
  workspace: identity,
  epoch: uuid,
});
type Actor = z.infer<typeof principal>;
const ref = z.strictObject({ id: uuid, version: z.int().min(1).max(32) });
type Ref = z.infer<typeof ref>;
const style = z.enum(["brief", "steps"]);
const role = z.enum(["analyst", "writer", "planner"]);
// Closed, inert projection. Never ingest connection exports, credentials,
// free-form expressions, targets, executable steps or existing receipts.
const recipe = z.strictObject({
  kind: z.literal("merchant-review-notify/v1"),
  read: z.strictObject({
    connector: z.literal("merchant-reviews"),
    operation: z.literal("review.read"),
    connection: z.null(),
  }),
  notify: z.strictObject({
    connector: z.literal("team-notice"),
    operation: z.literal("notice.preview"),
    connection: z.null(),
    destination: z.null(),
  }),
  enabled: z.literal(false),
  trigger: z.null(),
});
const destination = z.strictObject({
  source: uuid,
  sourceRevision: z.int().positive(),
  publisher: identity,
  recipient: identity,
});
const proposal = z.strictObject({
  request: uuid,
  ...destination.shape,
  style,
  recipe: recipe.optional(),
  previous: ref.optional(),
  confirm: z.literal(true),
});
const preview = z.strictObject({
  ...ref.shape,
  sourceRevision: z.int().positive(),
  purpose: z.enum(["publish", "clone"]),
  workspace: identity,
  recipient: identity,
  name: z.string().regex(/^[a-zA-Z]{1,13}_[a-f0-9]{8}$/),
  role,
  style,
  recipe: recipe.optional(),
  access: z.literal("none"),
  history: z.literal("empty"),
  challenge: uuid,
  expires: z.int().positive(),
});
type View = z.infer<typeof preview>;
type Parties = { author: string; publisher: string; recipient: string };
type Template = Parties &
  Ref & {
    workspace: string;
    source: string;
    source_revision: number;
    room: string;
    audience: number;
    role: View["role"];
    style: View["style"];
    recipe: View["recipe"] | null;
    authority: string;
    published: Date | null;
    cutoff: Date;
  };
function deny(): never {
  throw Error("Template unavailable");
}
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const p = schema.safeParse(value);
  return p.success ? p.data : deny();
}
const digest = (...v: unknown[]) =>
  createHash("sha256")
    .update(JSON.stringify(["offline-role/v1", ...v]))
    .digest("hex");
async function run<T>(actor: Actor, fn: (tx: Tx, o: Actor) => Promise<T>) {
  try {
    const o = parse(principal, actor);
    await assertMember(o.workspace, o.userId);
    return await db.$transaction(async (tx) => {
      offlineOnly();
      const result = await fn(tx, o);
      offlineOnly();
      return result;
    });
  } catch {
    return deny();
  }
}

// Lock erasure fences in deterministic order, before the participant rows
// and the definition. A webhook already retracting a grant wins on NOWAIT.
async function authority(tx: Tx, o: Actor, parties: Parties) {
  const ids = [parties.author, parties.publisher, parties.recipient].sort();
  if (new Set(ids).size !== 3 || !ids.includes(o.userId)) return deny();
  for (const id of ids)
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock_shared(hashtextextended(${id},529))`;
  await lockOwner(tx, o);
  const rows = await tx.$queryRaw<
    { id: string; access: string; role: string; deletion: string }[]
  >`
 SELECT u.id,m.access_key AS access,m.role,u.deletion_version AS deletion
 FROM memberships m JOIN users u ON u.id=m.user_id
 WHERE m.org_id=${o.workspace} AND m.user_id=ANY(${ids}::text[])
 AND m.role IN ('admin','member') AND u.deletion_scheduled_at IS NULL AND privacy_open(u.id)
 ORDER BY u.id FOR SHARE OF m,u NOWAIT`;
  if (
    rows.length !== 3 ||
    !rows.some((r) => r.id === o.userId && r.access === o.epoch) ||
    !rows.some((r) => r.id === parties.publisher && r.role === "admin")
  )
    return deny();
  return digest(
    o.workspace,
    rows.map((r) => [r.id, r.role, r.access, r.deletion]),
  );
}
async function original(
  tx: Tx,
  o: Actor,
  author: string,
  bot: string,
  revision: number,
) {
  const [src] = await tx.$queryRaw<
    { role: View["role"]; room: string; audience: number }[]
  >`
 SELECT b.role,r.id AS room,r.revision AS audience
 FROM bot_profiles b JOIN bot_rooms r ON r.owner_id=b.owner_id AND r.scope=b.scope
   AND r.lead=b.id AND r.kind='direct'
 JOIN chat_conversations c ON c.id=r.id AND c.workspace=r.scope AND c.user_id=b.owner_id
 WHERE b.id=${bot} AND b.owner_id=${author} AND b.scope=${o.workspace}
 AND b.revision=${revision} AND b.enabled AND b.role IN ('analyst','writer','planner')
 AND NOT b.reminders AND b.gmail_key IS NULL AND bot_room_open(r)
 AND privacy_valid(b.owner_id,b.scope,b.created_at)
 FOR SHARE OF b,r,c NOWAIT`;
  return src ?? deny();
}
async function load(
  tx: Tx,
  o: Actor,
  r: Ref,
  requireSource = true,
  erasing = false,
) {
  const [actors] = await tx.$queryRaw<
    Parties[]
  >`SELECT author,publisher,recipient FROM lab_bot_templates
 WHERE id=${r.id}::uuid AND version=${r.version} AND workspace=${o.workspace}
 AND ${o.userId} IN (author,publisher,recipient) AND (${erasing} OR retired IS NULL)`;
  if (!actors) return deny();
  const stamp = await authority(tx, o, actors);
  const [t] = await tx.$queryRaw<
    Template[]
  >`SELECT id,version,author,publisher,recipient,workspace,source,
 source_revision,room,audience,role,style,recipe,authority,published,date_trunc('milliseconds',issued+interval '168 hours') AS cutoff FROM lab_bot_templates
 WHERE id=${r.id}::uuid AND version=${r.version} AND workspace=${o.workspace}
 AND (${erasing} OR (retired IS NULL AND issued>clock_timestamp()-interval '168 hours')) AND authority=${stamp}
 AND (NOT ${requireSource} OR published IS NULL OR EXISTS (
  SELECT FROM lab_bot_preview p WHERE p.id=lab_bot_templates.id AND p.version=lab_bot_templates.version
   AND p.purpose='publish' AND p.accepted>=lab_bot_templates.published))
 FOR UPDATE`;
  if (!t) return deny();
  if (requireSource) {
    const src = await original(tx, o, t.author, t.source, t.source_revision);
    if (
      src.role !== t.role ||
      src.room !== t.room ||
      src.audience !== t.audience
    )
      return deny();
  }
  return t;
}

type Destination = z.infer<typeof destination>;
const enrollment = (
  who: Actor,
  p: Destination,
  room: string,
  audience: number,
  stamp: string,
) =>
  digest(
    "template-permit/v1",
    who,
    p.source,
    p.sourceRevision,
    p.publisher,
    p.recipient,
    room,
    audience,
    stamp,
  );

// The actor never chooses a request ID. Once a permit is consumed or expires,
// deleting its invitation cannot turn an old proposal into a new invitation.
export async function reserveTemplate(actor: Actor, value: unknown) {
  offlineOnly();
  const p = parse(destination, value);
  return run(actor, async (tx, o) => {
    const stamp = await authority(tx, o, { author: o.userId, ...p });
    const src = await original(tx, o, o.userId, p.source, p.sourceRevision);
    const [row] = await tx.$queryRaw<{ request: string }[]>`
    INSERT INTO lab_template_permits(workspace,author,publisher,recipient,source,room,stamp)
    SELECT ${o.workspace},${o.userId},${p.publisher},${p.recipient},${p.source},${src.room},
           ${enrollment(o, p, src.room, src.audience, stamp)}
    WHERE (SELECT count(*) FROM lab_template_permits WHERE author=${o.userId} AND expires>clock_timestamp())<8
    RETURNING request`;
    return row?.request ?? deny();
  });
}

// One explicit recipient. A new version never updates an installed copy.
export async function proposeTemplate(
  actor: Actor,
  value: unknown,
): Promise<Ref> {
  offlineOnly();
  const p = parse(proposal, value);
  return run(actor, async (tx, o) => {
    const stamp = await authority(tx, o, { author: o.userId, ...p });
    const src = await original(tx, o, o.userId, p.source, p.sourceRevision);
    const definition = digest(
      o.userId,
      o.workspace,
      p,
      src.room,
      src.audience,
      src.role,
      stamp,
    );
    const [prior] = await tx.$queryRaw<
      (Ref & { definition: string; retired: Date | null })[]
    >`
    SELECT id,version,definition,retired FROM lab_bot_templates WHERE author=${o.userId} AND request=${p.request}::uuid
    AND issued>clock_timestamp()-interval '168 hours' FOR UPDATE`;
    if (prior) {
      if (prior.definition !== definition || prior.retired) return deny();
      return { id: prior.id, version: prior.version };
    }
    if (
      (await tx.$executeRaw`DELETE FROM lab_template_permits WHERE request=${p.request}::uuid
      AND stamp=${enrollment(o, p, src.room, src.audience, stamp)} AND expires>clock_timestamp()`) !==
      1
    )
      return deny();
    // Release this exact expired slot. Other users' old records are swept separately.
    await tx.$executeRaw`DELETE FROM lab_bot_templates WHERE author=${o.userId} AND workspace=${o.workspace}
      AND source=${p.source} AND recipient=${p.recipient} AND retired IS NULL
      AND issued<=clock_timestamp()-interval '168 hours'`;
    const id = p.previous?.id ?? randomUUID(),
      version = (p.previous?.version ?? 0) + 1;
    if (version > 32) return deny();
    if (p.previous) {
      const changed =
        await tx.$executeRaw`UPDATE lab_bot_templates SET retired=clock_timestamp()
       WHERE id=${id}::uuid AND version=${p.previous.version} AND author=${o.userId}
       AND workspace=${o.workspace} AND authority=${stamp} AND recipient=${p.recipient}
       AND publisher=${p.publisher} AND source=${p.source} AND retired IS NULL`;
      if (changed !== 1) return deny();
    }
    const saved =
      await tx.$executeRaw`INSERT INTO lab_bot_templates(id,version,workspace,author,publisher,
     recipient,source,source_revision,room,audience,role,style,recipe,authority,request,definition)
     VALUES(${id}::uuid,${version},${o.workspace},${o.userId},${p.publisher},${p.recipient},
     ${p.source},${p.sourceRevision},${src.room},${src.audience},${src.role},${p.style},${p.recipe ? JSON.stringify(p.recipe) : null}::jsonb,
     ${stamp},${p.request}::uuid,${definition}) ON CONFLICT DO NOTHING`;
    if (saved !== 1) return deny();
    return { id, version };
  });
}
function view(
  t: Template,
  purpose: View["purpose"],
  challenge: string,
  expires: Date,
): View {
  return parse(preview, {
    id: t.id,
    version: t.version,
    sourceRevision: t.source_revision,
    purpose,
    workspace: t.workspace,
    recipient: t.recipient,
    name: t.style + t.role + "_" + digest(t.id, t.version).slice(0, 8),
    role: t.role,
    style: t.style,
    ...(t.recipe === null ? {} : { recipe: t.recipe }),
    access: "none",
    history: "empty",
    challenge,
    expires: expires.getTime(),
  });
}
export async function previewTemplate(actor: Actor, value: unknown) {
  offlineOnly();
  const r = parse(ref, value);
  return run(actor, async (tx, o) => {
    const t = await load(tx, o, r);
    const purpose = t.published ? "clone" : "publish";
    if (o.userId !== (t.published ? t.recipient : t.publisher)) return deny();
    const [v] = await tx.$queryRaw<{ challenge: string; expires: Date }[]>`
   INSERT INTO lab_bot_preview(id,version,purpose,challenge,expires)
    VALUES(${r.id}::uuid,${r.version},${purpose},gen_random_uuid(),least(${t.cutoff}::timestamptz,date_trunc('milliseconds',clock_timestamp())+interval '5 minutes'))
    ON CONFLICT(id,version,purpose) DO UPDATE SET challenge=excluded.challenge,expires=excluded.expires
    WHERE lab_bot_preview.accepted IS NULL RETURNING challenge,expires`;
    if (!v) return deny();
    return view(t, purpose, v.challenge, v.expires);
  });
}
async function create(tx: Tx, o: Actor, v: View) {
  await ensurePrimary(tx, o);
  const [capacity] = await tx.$queryRaw<{ full: boolean }[]>`
 SELECT EXISTS(SELECT FROM bot_profiles b WHERE b.owner_id=${o.userId} AND b.scope=${o.workspace}
  AND (b.role='primary' OR privacy_valid(b.owner_id,b.scope,b.created_at)) OFFSET 24) AS full`;
  if (!capacity || capacity.full) return deny();
  const bot = randomUUID(),
    direct = "bot-" + randomUUID();
  const ok =
    await tx.$executeRaw`INSERT INTO bot_profiles(id,owner_id,scope,name,role,gmail_key,reminders,enabled)
 VALUES(${bot},${o.userId},${o.workspace},${v.name},${v.role},NULL,false,${!v.recipe}) ON CONFLICT DO NOTHING`;
  if (ok !== 1) return deny();
  await tx.$executeRaw`INSERT INTO lab_bot_styles(bot,style,source_revision,definition_version,recipe) VALUES(${bot},${v.style},${v.sourceRevision},${v.version},${v.recipe ? JSON.stringify(v.recipe) : null}::jsonb)`;
  await tx.chatConversation.create({
    data: {
      id: direct,
      userId: o.userId,
      workspace: o.workspace,
      title: "channel:bot",
    },
  });
  await tx.$executeRaw`INSERT INTO bot_rooms(id,owner_id,scope,name,kind,lead,members)
 VALUES(${direct},${o.userId},${o.workspace},${v.name},'direct',${bot},ARRAY[${bot}]::text[])`;
  return { bot, direct };
}

export async function confirmTemplate(actor: Actor, value: unknown) {
  offlineOnly();
  const { review: v } = parse(
    z.strictObject({ confirm: z.literal(true), review: preview }),
    value,
  );
  return run(actor, async (tx, o) => {
    const t = await load(tx, o, v);
    const cloning = v.purpose === "clone";
    if (
      cloning
        ? o.userId !== t.recipient || !t.published
        : o.userId !== t.publisher
    )
      return deny();
    const [check] = await tx.$queryRaw<
      {
        expires: Date;
        accepted: Date | null;
        bot: string | null;
        direct: string | null;
      }[]
    >`
     SELECT expires,accepted,bot,direct FROM lab_bot_preview
     WHERE id=${v.id}::uuid AND version=${v.version} AND purpose=${v.purpose} AND challenge=${v.challenge}::uuid
     AND expires>clock_timestamp() FOR UPDATE`;
    if (
      !check ||
      digest(v) !== digest(view(t, v.purpose, v.challenge, check.expires))
    )
      return deny();
    let { bot, direct } = check;
    if (!check.accepted) {
      if (cloning) ({ bot, direct } = await create(tx, o, v));
      else {
        const n =
          await tx.$executeRaw`UPDATE lab_bot_templates SET published=clock_timestamp()
        WHERE id=${t.id}::uuid AND version=${t.version} AND published IS NULL AND retired IS NULL`;
        if (n !== 1) return deny();
      }
    }
    if (cloning) {
      if (!bot || !direct) return deny();
      const [copy] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT b.id FROM bot_profiles b
      JOIN lab_bot_styles s ON s.bot=b.id AND s.style=${v.style}
      JOIN bot_rooms r ON r.lead=b.id AND r.id=${direct}
       AND r.owner_id=b.owner_id AND r.scope=b.scope AND r.revision=1 AND r.kind='direct'
       AND r.members=ARRAY[b.id]::text[]
      JOIN chat_conversations c ON c.id=r.id AND c.user_id=b.owner_id AND c.workspace=b.scope
      WHERE b.id=${bot} AND b.owner_id=${o.userId} AND b.scope=${o.workspace}
       AND s.source_revision=${v.sourceRevision} AND s.definition_version=${v.version}
       AND s.recipe IS NOT DISTINCT FROM ${v.recipe ? JSON.stringify(v.recipe) : null}::jsonb
       AND b.enabled=${!v.recipe} AND bot_room_open(r)=b.enabled
       AND privacy_valid(b.owner_id,b.scope,b.created_at)
       AND b.role=${v.role} AND b.name=${v.name} AND b.revision=1
       AND b.gmail_key IS NULL AND NOT b.reminders FOR SHARE OF b,s,r,c NOWAIT`;
      if (!copy) return deny();
      // A disabled placeholder cannot enter the open-room API.
      if (!v.recipe) {
        const room = await roomFor(tx, o, direct);
        if (room.kind !== "direct" || room.lead !== bot || room.revision !== 1)
          return deny();
      }
    }
    // Claim after all work, so expiry during a wait rolls back every insert.
    if (
      !check.accepted &&
      (await tx.$executeRaw`UPDATE lab_bot_preview SET accepted=clock_timestamp(),
      bot=${bot},direct=${direct} WHERE challenge=${v.challenge}::uuid AND accepted IS NULL
      AND expires>clock_timestamp()`) !== 1
    )
      return deny();
    return { id: t.id, version: t.version, purpose: v.purpose, bot, direct };
  });
}

export async function revokeTemplate(actor: Actor, value: unknown) {
  offlineOnly();
  const r = parse(
    z.strictObject({ ...ref.shape, confirm: z.literal(true) }),
    value,
  );
  return run(actor, async (tx, o) => {
    const t = await load(tx, o, r, false);
    if (
      (await tx.$executeRaw`UPDATE lab_bot_templates SET retired=clock_timestamp()
     WHERE id=${t.id}::uuid AND version=${t.version} AND retired IS NULL`) !== 1
    )
      return deny();
    return { revoked: true };
  });
}

// An invitation and an installed copy have different owners. Deletion of a
// version cascades only to its previews. No one can recall another user's Bot.
export async function eraseInvitation(actor: Actor, value: unknown) {
  offlineOnly();
  const r = parse(
    z.strictObject({
      ...ref.shape,
      sourceRevision: z.int().positive(),
      confirm: z.literal(true),
    }),
    value,
  );
  return run(actor, async (tx, o) => {
    const t = await load(tx, o, r, false, true);
    if (t.source_revision !== r.sourceRevision) return deny();
    if (
      (await tx.$executeRaw`DELETE FROM lab_bot_templates WHERE id=${r.id}::uuid AND version=${r.version}
    AND workspace=${o.workspace} AND source_revision=${r.sourceRevision}`) !== 1
    )
      return deny();
    return { erased: true };
  });
}

// Remove only the recipient's independently held snapshot, never their chat.
export async function forgetSnapshot(actor: Actor, value: unknown) {
  offlineOnly();
  const x = parse(
    z.strictObject({
      bot: uuid,
      botRevision: z.int().positive(),
      sourceRevision: z.int().positive(),
      version: ref.shape.version,
      confirm: z.literal(true),
    }),
    value,
  );
  return run(actor, async (tx, o) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock_shared(hashtextextended(${o.userId},529))`;
    await lockOwner(tx, o);
    const [b] = await tx.$queryRaw<
      { id: string }[]
    >`SELECT b.id FROM bot_profiles b JOIN memberships m ON m.user_id=b.owner_id AND m.org_id=b.scope
    JOIN users u ON u.id=m.user_id WHERE b.owner_id=${o.userId} AND b.scope=${o.workspace} AND b.id=${x.bot} AND b.revision=${x.botRevision}
    AND m.access_key=${o.epoch}::uuid AND m.role IN ('member','admin') AND u.deletion_scheduled_at IS NULL
    AND privacy_open(b.owner_id) AND privacy_valid(b.owner_id,b.scope,b.created_at) FOR SHARE OF b,m,u NOWAIT`;
    if (
      !b ||
      (await tx.$executeRaw`DELETE FROM lab_bot_styles WHERE bot=${b.id} AND source_revision=${x.sourceRevision}
    AND definition_version=${x.version}`) !== 1
    )
      return deny();
    // The spent install receipt also links this copy to its one invitation.
    // Erase that exact version while preserving later offers and the Bot.
    await tx.$executeRaw`DELETE FROM lab_bot_templates t USING lab_bot_preview p
      WHERE p.id=t.id AND p.version=t.version AND p.purpose='clone' AND p.bot=${b.id}
       AND p.accepted IS NOT NULL AND t.workspace=${o.workspace} AND t.recipient=${o.userId}
       AND t.version=${x.version} AND t.source_revision=${x.sourceRevision}`;
    return { erased: true };
  });
}

// Fixture maintenance, not a requester API. No principals or inventory returned.
export async function purgeTemplateData() {
  offlineOnly();
  return db.$transaction(async (tx) => {
    const permits =
      await tx.$executeRaw`DELETE FROM lab_template_permits WHERE request IN
    (SELECT request FROM lab_template_permits WHERE expires<=statement_timestamp()
     ORDER BY expires,request LIMIT 32 FOR UPDATE SKIP LOCKED)`;
    const invitations =
      await tx.$executeRaw`DELETE FROM lab_bot_templates WHERE (id,version) IN
    (SELECT id,version FROM lab_bot_templates WHERE retired IS NOT NULL OR issued<=statement_timestamp()-interval '168 hours'
     ORDER BY issued,id,version LIMIT 32 FOR UPDATE SKIP LOCKED)`;
    return { permits, invitations };
  });
}
