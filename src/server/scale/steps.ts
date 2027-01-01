import "server-only";
import { z } from "zod";
import { Prisma } from "../../../generated/prisma";
import { db } from "@/server/db";
import { accountKey } from "@/server/agent/binding";
import { currentTurn, hash, type Fence } from "./intent";
import { currentScope } from "./scope";

// The only reusable evidence is a recent, complete negative list observation.
// It cannot stand in for free/busy, booking, a write receipt or another tool.
// Keep these independent of provider toolCallId, which changes on regeneration.
const contract = {
  step: "googlecalendar.primary.listEvents/2",
  plan: "direct-generation.first-independent-read/1",
  schema: "empty-page/1",
  policy: "personal-web.generation/1",
} as const;
const lifetime = 90_000;
const range = z
  .strictObject({
    timeMin: z.iso.datetime({ offset: true }).max(60),
    timeMax: z.iso.datetime({ offset: true }).max(60),
  })
  .refine((w) => Date.parse(w.timeMin) < Date.parse(w.timeMax));
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const receipt = z.strictObject({
  step: z.literal(contract.step),
  plan: z.literal(contract.plan),
  schema: z.literal(contract.schema),
  policy: z.literal(contract.policy),
  key: digest,
  scope: digest,
  source: digest,
  lease: z.int().positive(),
  attempt: z.literal(1),
  observed: z.int().positive(),
  seal: digest,
});
type Snapshot = {
  scope: string;
  source: string | null;
  progress: unknown;
  independent: boolean;
  attempts: number;
  nowMs: number;
  startedMs: number;
};

// Bounded local revision frontier. A row update with a reused upstream version
// also changes xmin. This only invalidates evidence, it cannot prove the
// remote calendar is current. Never sample a subset of a large calendar.
function snapshot(f: Fence, owner: string, includeSource = true) {
  const source = includeSource
    ? Prisma.sql`(SELECT CASE WHEN count(*)<=64 THEN
        encode(sha256(convert_to(coalesce(jsonb_agg(d.rev ORDER BY d.rev)::text,'[]'),'UTF8')),'hex')
        END FROM (
          SELECT jsonb_build_array(e.id,e.xmin::text,e.version,extract(epoch FROM e.updated_at)) AS rev
          FROM corsair_entities e WHERE e.account_id=a.id AND e.entity_type='events' LIMIT 65
        ) d)`
    : Prisma.sql`NULL::text`;
  return Prisma.sql`
    WITH t AS (
      SELECT * FROM assistant_intents WHERE ${currentTurn(f, 0)}
      AND owner_id=${owner} AND workspace IS NULL AND capability IN ('*','googlecalendar')
      AND phase IN ('generation','tool') AND attempts BETWEEN 1 AND 3
      AND conversation !~ '^(bot|tg|wa)-' AND 'listEvents'=ANY(tools)
    )
    SELECT t.progress,t.attempts,
      t.phase='generation' AND t.calls=t.attempts AND t.attempts<=2
        AND t.tools=array_fill('listEvents'::text,ARRAY[t.attempts]) AS independent,
      floor(extract(epoch FROM clock_timestamp())*1000)::float8 AS "nowMs",
      floor(extract(epoch FROM t.first_started_at)*1000)::float8 AS "startedMs",
      encode(sha256(convert_to(jsonb_build_array(t.id,t.seq,t.digest,t.conversation,t.capability,
        m.xmin::text,encode(t.grants,'hex'),u.deletion_version,a.id,a.xmin::text,i.id,i.xmin::text)::text,'UTF8')),'hex') AS scope,
      ${source} AS source
    FROM t JOIN users u ON u.id=t.owner_id AND u.deletion_scheduled_at IS NULL
    JOIN chat_conversations c ON c.id=t.conversation AND c.user_id=u.id
      AND c.workspace IS NULL AND c.title NOT LIKE 'channel:%' AND privacy_valid(u.id,NULL,c.created_at)
    JOIN chat_messages m ON m.id='in-'||t.id AND m.conversation_id=c.id AND m.role='user'
      AND m.content=t.input->>'text' AND privacy_valid(u.id,NULL,m.created_at)
    JOIN corsair_accounts a ON a.tenant_id=u.id
    JOIN corsair_integrations i ON i.id=a.integration_id AND i.name='googlecalendar'
    LIMIT 2`;
}

export async function calendarStep(
  f: Fence,
  owner: string,
  account: string,
  input: unknown,
  read: () => Promise<unknown>,
) {
  const window = range.parse(input);
  const scope = currentScope();
  if (
    scope?.kind !== "turn" ||
    scope.root !== f.id ||
    scope.version !== f.version ||
    scope.userId !== owner ||
    scope.workspace !== null ||
    owner.startsWith("org:")
  )
    throw Error("Calendar scope changed");
  const [s, extra] = await db.$queryRaw<Snapshot[]>(snapshot(f, owner));
  f.signal.throwIfAborted();
  if (!s || extra) throw Error("Calendar read no longer current");
  const key = hash(
    contract,
    owner,
    account,
    s.scope,
    window.timeMin,
    window.timeMax,
  );
  const saved = receipt.safeParse(s.progress).data;
  // A recognizable receipt from a different authority is a stale turn,
  // not an opportunity to retry under a new account.
  if (saved && saved.scope !== s.scope)
    throw Error("Calendar authority changed");
  const seal = (lease: number, observed: number) =>
    hash(key, s.source, 1, lease, observed);
  // One immediate successor only. Lease reclaim advances the fence once,
  // interrupted -> queued -> claimed twice. Never extend the observation.
  if (
    f.resume &&
    s.independent &&
    s.attempts === 2 &&
    saved &&
    s.source &&
    saved.key === key &&
    saved.source === s.source &&
    [1, 2].includes(f.version - saved.lease) &&
    Number.isSafeInteger(s.startedMs) &&
    saved.observed >= s.startedMs &&
    saved.observed <= s.nowMs &&
    s.nowMs - saved.observed < lifetime &&
    saved.seal === seal(saved.lease, saved.observed)
  )
    return [];

  const result = await read();
  f.signal.throwIfAborted();
  let lostSave = false;
  if (
    !f.resume &&
    s.independent &&
    s.attempts === 1 &&
    s.progress === null &&
    s.source &&
    Array.isArray(result) &&
    result.length === 0
  ) {
    // The gate checks connectivity before the read and after return. Recheck
    // before saving as well. No transaction or lock spans a provider call.
    if (account !== (await accountKey(owner, "googlecalendar")))
      throw Error("Calendar access changed");
    const value = receipt.parse({
      ...contract,
      key,
      scope: s.scope,
      source: s.source,
      attempt: 1,
      lease: f.version,
      observed: s.nowMs,
      seal: seal(f.version, s.nowMs),
    });
    const savedCount = await db.$transaction(async (tx) => {
      const count = await tx.$executeRaw`
      WITH live AS (${snapshot(f, owner)})
      UPDATE assistant_intents SET progress=${JSON.stringify(value)}::jsonb
      WHERE ${currentTurn(f, 0)} AND phase='generation' AND attempts=1 AND calls=1
        AND progress IS NULL AND (SELECT count(*) FROM live)=1
        AND EXISTS(SELECT FROM live WHERE independent AND scope=${s.scope} AND source=${s.source}
          AND "nowMs">=${s.nowMs} AND "nowMs"<${s.nowMs + lifetime})`;
      // An abort while waiting for the row lock must roll back the save.
      f.signal.throwIfAborted();
      return count;
    });
    f.signal.throwIfAborted();
    if (savedCount) return []; // The save also verified current authority.
    lostSave = true;
  }
  // Check every other live observation against the same request and grant.
  // The provider may refresh its event cache as part of the read. Only an
  // independent empty observation requires an unchanged source frontier.
  const [live, duplicate] = await db.$queryRaw<Snapshot[]>(
    snapshot(f, owner, false),
  );
  f.signal.throwIfAborted();
  if (
    !live ||
    duplicate ||
    live.scope !== s.scope ||
    (lostSave && live.independent)
  )
    throw Error("Calendar observation changed");
  return result;
}
