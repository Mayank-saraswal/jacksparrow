import { contextMode } from "@/server/agent/compact";
import "server-only";
import { procedureParts } from "@/lib/memory-contract";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../../generated/prisma";
import { db } from "@/server/db";
import { lockOwner, type Tx } from "@/server/bots/rooms";
import { reserveBotAction } from "@/server/billing/entitlements";
import { aiAvailable, EMBED_MODEL } from "@/server/models";
import { canonical, point, subject, tentative } from "./time";
import { omitMemory } from "@/server/agent/recall";
import { terms, vector } from "./enrich";
import {
  digest,
  binding,
  correctedChoice,
  safeEvidence,
  validateSpace,
  type Space,
} from "./records";

export type Fact = {
  id: string;
  version: number;
  kind: string;
  text: string;
  source: string;
  sourceAt: Date;
  audience: string;
  observedAt?: Date;
  validFrom?: string | null;
  validUntil?: string | null;
  asOf?: string;
  exact?: boolean;
  procedure?: ReturnType<typeof procedureParts>;
};
type Base = Awaited<ReturnType<typeof validateSpace>>;
function eligible(
  s: Space,
  base: Base,
  day: string | null = null,
  exact: string | null = null,
) {
  const scopes: string[] = [base];
  if (!s.workspace && base !== "group") scopes.push("shared");
  if (!s.revision && s.conversationId) scopes.push("thread");
  // Build the audience before measuring similarity. Never search a global ANN
  // index and then hope the top neighbors belong to the right person.
  return Prisma.sql`WITH scoped AS (
 SELECT m.id,m.kind,m.text,m.source,m."updatedAt",0 AS version,'personal' AS audience,m."createdAt" AS "sourceAt",
 CASE WHEN strpos(lower(m.text),' is ')>1 THEN regexp_replace(split_part(lower(m.text),' is ',1),'^(my|the) ','') END AS topic,
 null::text AS "validFrom",null::text AS "validUntil",m."createdAt" AS "observedAt",false AS ready,NULL::text[] AS tags FROM assistant_memories m
 WHERE m.user_id=${s.userId} AND m.scope='personal' AND ${base === "personal"} AND ${day === null} AND length(m.text)<=500
 -- Same privacy_valid predicate for the one bound personal owner, with
 -- statement-local init plans instead of a membership read per legacy row.
 AND (SELECT privacy_open(${s.userId})) AND m."createdAt">=(SELECT privacy_since(${s.userId},NULL))
 UNION ALL
 SELECT m.id,m.kind,m.text,m.source,m."updatedAt",a.version,a.audience,a.source_at,a.subject,
 ix.valid_from::text,ix.valid_until::text,a.observed_at,
 (a.semantic AND a.job='done' AND a.model=${EMBED_MODEL} AND a.embedding IS NOT NULL AND ix.indexed_digest=encode(sha256(convert_to(m.text,'UTF8')),'hex')),
 CASE WHEN ix.indexed_digest=encode(sha256(convert_to(m.text,'UTF8')),'hex') THEN a.tags END
 FROM memory_authorized a JOIN memory_index ix ON ix.id=a.id JOIN assistant_memories m ON m.id=a.id AND m.user_id=a.owner_id
 WHERE a.owner_id=${s.userId} AND a.workspace=${s.workspace ?? ""} AND a.audience=ANY(${scopes}::text[])
 AND (a.room IS NULL OR a.room=${s.conversationId ?? null})
 AND (a.revision IS NULL OR a.revision=${s.revision ?? null}::int)
 AND a.status='confirmed' AND (a.expires_at IS NULL OR a.expires_at>clock_timestamp())
 AND CASE WHEN ${day}::date IS NULL THEN ix.valid_until IS NULL
  ELSE ix.valid_from<=${day}::date AND (ix.valid_until IS NULL OR ix.valid_until>${day}::date) END
 ),authorized AS MATERIALIZED (
 SELECT * FROM scoped WHERE (${exact}::text IS NULL OR encode(sha256(convert_to(topic,'UTF8')),'hex')=${exact})
 LIMIT 501),
 conflicts AS (SELECT topic FROM authorized WHERE topic IS NOT NULL GROUP BY topic HAVING count(DISTINCT lower(trim(text)))>1),
 usable AS MATERIALIZED (SELECT * FROM authorized WHERE (SELECT count(*) FROM authorized)<=500
 AND NOT EXISTS (SELECT FROM conflicts WHERE conflicts.topic=authorized.topic))`;
}

export const decisionFollowUp =
  /^(?:what did we (?:settle on|decide|choose|pick)|(?:toh? )?kya (?:decide|final) hua(?: tha)?)[?.!]?$/i;

export function currentChoice(query: string) {
  return (
    decisionFollowUp.test(query) ||
    (contextMode() === "compact" &&
      /^(?:तो )?(?:आख़?िर(?:कार)? )?(?:क्या तय हुआ|हमने क्या तय किया|हमने क्या चुना)[।?!]?$/u.test(
        query.normalize("NFD").trim(),
      ))
  );
}
type ReadSpace = Space & { incomingId?: string };

// A topic-free question cannot select an arbitrary recent note. Only match a
// verified correction in the preceding user turn of this exact conversation.
// Read a third ID to detect ties. No fallback to vectors or account-wide hits.
async function precedingChoice(s: ReadSpace, filter: Prisma.Sql) {
  if (!s.conversationId || !s.incomingId) return [];
  const rows = await db.$queryRaw<(Fact & { command: string })[]>`${filter},
  recent AS MATERIALIZED (
    SELECT id,created_at FROM chat_messages
    WHERE conversation_id=${s.conversationId} AND role='user'
    ORDER BY created_at DESC LIMIT 3
  )
  SELECT u.id,u.version,u.kind,u.text,u.source,u."sourceAt",u.audience,q.content AS command
  FROM usable u JOIN memory_index x ON x.id=u.id
  JOIN chat_messages q ON q.id=x.source_ref AND q.conversation_id=x.origin
  JOIN recent prev ON prev.id=q.id JOIN recent cur ON cur.id=${s.incomingId}
  WHERE x.origin=${s.conversationId} AND x.channel=${s.channel ?? "web"}
    AND x.link_id IS NOT DISTINCT FROM ${s.link ?? null}::text
    AND prev.created_at>clock_timestamp()-interval '10 minutes'
    AND prev.created_at<cur.created_at
    AND NOT EXISTS(SELECT FROM recent r WHERE r.id NOT IN (cur.id,prev.id)
      AND r.created_at>=prev.created_at)
  LIMIT 2`;
  if (rows.length !== 1) return [];
  const { command, ...fact } = rows[0]!;
  return correctedChoice(command) === fact.text ? project(s, [fact]) : [];
}

export type Retrieval = "lexical" | "hybrid" | "selective";

function narrow(rows: Fact[], words: string[], query: string) {
  if (words.length === 0) return rows;
  const facets = rows.map((r) => ({ r, t: terms(subject(r.text) ?? "") }));
  const specific = facets.filter(
    ({ t }) => t.length > 0 && t.every((v) => words.includes(v)),
  );
  if (specific.length && !/\b(?:and|aur|both|all)\b/i.test(query)) {
    const best = Math.max(...specific.map((x) => x.t.length));
    return specific.filter((x) => x.t.length === best).map((x) => x.r);
  }
  // When several people share a name and an attribute, a name alone
  // cannot resolve the identity. Do not let vector similarity pick a person.
  for (const { t } of facets) {
    if (
      t.length >= 3 &&
      words.includes(t[0]!) &&
      facets.some(
        (f) =>
          f.t.length >= 3 &&
          f.t[0] === t[0] &&
          f.t.at(-1) === t.at(-1) &&
          f.t.join(" ") !== t.join(" "),
      )
    )
      return [];
  }
  return rows;
}
const projection = Prisma.sql`u.id,u.version,u.kind,u.text,u.source,u."sourceAt",u.audience,u."validFrom",u."validUntil",u."observedAt"`;
export async function recall(
  s: ReadSpace,
  q: string,
  mode: Retrieval = "selective",
) {
  if (omitMemory.test(q) || !q.trim()) return [];
  const query = q.slice(0, 500),
    words = terms(query);
  const overview =
    /\b(?:what (?:do you (?:know|remember) about me|have you (?:saved|remembered))|my (?:saved )?memories|mere baare mein kya yaad)\b/i.test(
      query,
    );
  const writing = /\b(?:draft|write|rewrite|compose|likho)\b/i.test(query);
  const when = point(query);
  if (
    when?.invalid ||
    (!when && !words.length && !overview && !writing && !currentChoice(query))
  )
    return [];
  const base = await validateSpace(db, s);
  const exact = async (topic: string, on?: string) => {
    const rows = await db.$queryRaw<
      Fact[]
    >`${eligible(s, base, on, digest(topic))}
     SELECT ${projection} FROM usable u ORDER BY u."sourceAt" DESC LIMIT 2`;
    return rows.length === 1
      ? project(
          s,
          rows.map((r) => ({ ...r, exact: true, asOf: on })),
        )
      : [];
  };
  if (when) return exact(when.topic, when.on);
  const filter = eligible(s, base);
  if (currentChoice(query)) return precedingChoice(s, filter);
  type Ranked = Fact & { overflow: boolean; canEmbed: boolean };
  const search = async (embedding: string | null) => db.$queryRaw<
    Ranked[]
  >`${filter},
 search AS (SELECT to_tsquery('simple',${words.join(" | ")}) AS q),
 scores AS (SELECT u.id,ts_rank_cd(to_tsvector('simple',u.text),q,32)
 +CASE WHEN kind=ANY(${words}::text[]) OR kind||'s'=ANY(${words}::text[]) THEN .05 ELSE 0 END
 +CASE WHEN tags && ${words}::text[] THEN .01 ELSE 0 END
 +CASE WHEN ${writing} AND kind='preference' AND lower(text) ~ '(tone|writing|style|concise|brief|language|format|reply|response)' THEN .02 ELSE 0 END AS lexical,
 CASE WHEN u.ready AND ${embedding !== null} THEN 1-((SELECT embedding FROM memory_index WHERE id=u.id) <=> ${embedding}::vector) END AS similarity
 FROM usable u CROSS JOIN search),
 lex AS (SELECT id,row_number() OVER(ORDER BY lexical DESC,id) AS rank FROM scores WHERE lexical>0 ORDER BY lexical DESC,id LIMIT 24),
 sem AS (SELECT id,row_number() OVER(ORDER BY similarity DESC,id) AS rank FROM scores WHERE similarity>=.68 ORDER BY similarity DESC,id LIMIT 24),
 hits AS (SELECT ${projection},coalesce(1.0/(60+lex.rank),0)+coalesce(1.0/(60+sem.rank),0) AS score FROM usable u
 LEFT JOIN lex ON lex.id=u.id LEFT JOIN sem ON sem.id=u.id
 WHERE ${overview} OR lex.id IS NOT NULL OR sem.id IS NOT NULL)
 SELECT h.*,meta.* FROM (SELECT (SELECT count(*) FROM authorized)>500 overflow,EXISTS(SELECT FROM usable WHERE ready) "canEmbed") meta
 LEFT JOIN hits h ON true ORDER BY score DESC,(h.version>0) DESC,(h.kind='preference') DESC,h."sourceAt" DESC,h.id LIMIT 24`;
  const clean = (rows: Ranked[]) =>
    project(
      s,
      rows
        .filter((r) => r.id)
        .map(
          ({
            overflow: _overflow,
            canEmbed: _canEmbed,
            score: _score,
            ...fact
          }: Ranked & { score?: unknown }) => fact,
        ),
    );
  const initial = await search(null);
  if (initial[0]?.overflow) {
    // Legacy imports can exceed the settings write limit. Re-run ONLY the
    // exact subject slice with the same cap and a fresh conflict check.
    const key = canonical(query)
      .replace(/^(?:what is |when is |my )/, "")
      .replace(/[?! .]+$/, "");
    return overview || writing ? [] : exact(key);
  }
  const lex = clean(initial);
  const strong = lex.some((r) => {
    const present = terms(r.text);
    return words.length && words.every((w) => present.includes(w));
  });
  const canEmbed =
    mode !== "lexical" &&
    (mode === "hybrid" || !strong) &&
    aiAvailable &&
    !overview &&
    safeEvidence(q) &&
    initial[0]?.canEmbed;
  let rows = lex;
  if (canEmbed) {
    try {
      await db.$transaction(async (tx) => {
        await validateSpace(tx, s);
        if (
          !(
            await tx.$queryRaw<
              unknown[]
            >`${filter} SELECT 1 FROM usable WHERE ready LIMIT 1`
          ).length
        )
          throw Error("Consent changed");
        await reserveBotAction(tx, s.userId, s.workspace, "embedding");
      });
      const v = await vector(q, 750);
      await validateSpace(db, s);
      rows = clean(await search(v));
    } catch {
      // Do not return a pre-call snapshot if consent changed during a timeout.
      await validateSpace(db, s);
      rows = clean(await search(null));
    }
  }
  return overview ? rows : narrow(rows, words, query);
}
function project(s: Space, rows: Fact[]) {
  const chosen: Fact[] = [],
    seen = new Set<string>();
  let remaining = s.revision ? 2200 : 3600;
  for (const row of rows) {
    if (
      !safeEvidence(row.text) ||
      tentative(row.text) ||
      !/^[-\w/:.]{1,150}$/.test(row.source) ||
      !/^[-\w]{1,40}$/.test(row.kind)
    )
      continue;
    if (row.kind === "procedure") {
      row.procedure = procedureParts(row.text);
      if (!row.procedure) continue;
    }
    const value = row.text.normalize("NFKC").toLowerCase().trim();
    const bytes = Buffer.byteLength(JSON.stringify(row)) + 1;
    if (seen.has(value) || bytes > remaining) continue;
    seen.add(value);
    remaining -= bytes;
    chosen.push(row);
    if (chosen.length === 12) break;
  }
  return chosen;
}

type CompilerProof = {
  version: 1;
  incoming: string;
  digest: string;
  source?: string;
  antecedent?: string;
  topic?: string;
  answer?: string;
};
export type Selection = {
  id: string;
  space: Space;
  refs: { id: string; version: number }[];
  remote: boolean;
  on?: string;
  match?: string;
  stamp?: string;
  transcriptOnly?: boolean;
  compiled?: boolean;
  decision?: {
    compiler: CompilerProof;
    pins: { id: string; body: string; role: string }[];
  };
  topic?: string;
  answer?: string;
};
export async function selectEvidence(
  space: Space,
  facts: Fact[],
  root?: string,
  remote = false,
  pins?: {
    compiler?: CompilerProof;
    messages: {
      id: string;
      content: string;
      role: string;
      createdAt?: Date;
      summaryAfterId?: string | null;
    }[];
    tasks: {
      id: string;
      goal: string;
      version: number;
      state: string;
      wakeAt: Date | null;
    }[];
  },
) {
  const messages = pins?.messages ?? [],
    tasks = pins?.tasks ?? [];
  if (
    !facts.length &&
    !pins?.compiler &&
    !remote &&
    !space.revision &&
    !messages.length &&
    !tasks.length
  )
    return;
  if (messages.length > 26 || tasks.length > 8 || facts.length > 12)
    throw Error("Projection too large");
  const on = facts[0]?.asOf;
  const match = facts[0]?.exact
    ? digest(subject(facts[0].text) ?? "")
    : undefined;
  const checks = {
    match,
    compiler: pins?.compiler,
    facts: facts.map((f) => ({
      id: f.id,
      body: digest(f.text),
      source: digest(f.source),
      at: f.sourceAt,
      start: f.validFrom ?? null,
      endday: f.validUntil ?? null,
    })),
    messages: messages.map((m) => ({
      id: m.id,
      body: digest(m.content),
      role: m.role,
      ...(pins?.compiler && {
        at: m.createdAt,
        marker: digest(m.summaryAfterId ?? ""),
      }),
    })),
    tasks: tasks.map((t) => ({
      id: t.id,
      body: digest(t.goal),
      version: t.version,
      state: t.state,
      wake: t.wakeAt,
    })),
  };
  const stamp = digest(JSON.stringify(checks));
  const id = root ?? randomUUID(),
    refs = facts.map(({ id, version }) => ({ id, version }));
  const compiler = pins?.compiler;
  // Preserve the original IDs and hashes outside the stored JSON. Comparing
  // its own stamp alone cannot detect replacement/removal of a proof field.
  let decision: Selection["decision"];
  if (
    compiler &&
    (compiler.answer ||
      compiler.topic ||
      compiler.source ||
      compiler.antecedent)
  ) {
    if (!compiler.answer || !compiler.topic || !compiler.source)
      throw Error("Incomplete decision proof");
    const ids = [
      compiler.source,
      ...(compiler.antecedent ? [compiler.antecedent] : []),
    ];
    const proof = checks.messages.filter(
      (m) => ids.includes(m.id) && m.role === "user",
    );
    if (new Set(proof.map((m) => m.id)).size !== ids.length)
      throw Error("Incomplete decision proof");
    decision = { compiler: { ...compiler }, pins: proof };
  }
  const selected = {
    id,
    decision,
    space,
    refs,
    remote,
    on,
    match,
    stamp,
    compiled: !!pins?.compiler,
    topic: pins?.compiler?.topic,
    answer: pins?.compiler?.answer,
    transcriptOnly: !refs.length && !remote && !tasks.length,
  };
  await db.$transaction(async (tx) => {
    await lockOwner(tx, space);
    const { membership, linkDigest } = await binding(tx, space);
    await tx.$executeRaw`INSERT INTO memory_sessions(id,owner_id,workspace,room,revision,channel,link_id,evidence,remote,membership,link_digest,as_of,checks)
  VALUES(${id},${space.userId},${space.workspace ?? ""},${space.conversationId ?? null},${space.revision ?? null},${space.channel ?? "web"},${space.link ?? null},${JSON.stringify(refs)}::jsonb,${remote},${membership},${linkDigest},${on ?? null}::date,${JSON.stringify({ ...checks, stamp })}::jsonb) ON CONFLICT DO NOTHING`;
    await assertEvidence(tx, selected);
  });
  return selected;
}
// A conflict is intentionally absent from usable facts. It must still
// veto a transcript-only answer, both now and under the publication lock.
export async function hasSavedTopic(space: Space, topic: string) {
  const rows = await db.$queryRaw<
    unknown[]
  >`${eligible(space, "personal", null, topic)} SELECT 1 FROM authorized LIMIT 1`;
  return rows.length > 0;
}
export async function assertEvidence(tx: Tx, selected?: Selection) {
  if (!selected) return;
  const { id, space: s, refs, remote } = selected;
  // For a personal compiled request the mandatory incoming-message join
  // below is stricter than the same owner/room lookup in validateSpace.
  // Re-evaluate it on every check. Other scopes retain full validation.
  const personal =
    selected.compiled &&
    s.workspace === null &&
    s.channel === "web" &&
    !s.link &&
    !s.revision &&
    s.conversationId &&
    !/^(bot-|tg-|wa-)/.test(s.conversationId);
  const { decision } = selected;
  if (
    (decision || selected.answer || selected.topic) &&
    (!personal || !decision)
  )
    throw Error("Evidence expired or changed. Ask again.");
  const base = personal ? "personal" : await validateSpace(tx, s);
  const { membership, linkDigest } = await binding(tx, s);
  // A transcript-only session has no facts to authorize. Do not plan the
  // entire memory view on every fence; require both persisted arrays empty.
  const empty =
    personal && !refs.length && !remote && !selected.on && !selected.match;
  const available =
    empty && !selected.topic
      ? Prisma.sql`WITH usable AS (
     SELECT NULL::text id, NULL::text text, NULL::text source,
       NULL::timestamptz "sourceAt", NULL::text "validFrom",
       NULL::text "validUntil", NULL::int version WHERE false)`
      : eligible(s, base, selected.on, selected.topic ?? selected.match);
  // Only the compiled projection may read continuation metadata. Bind
  // the selected mode to the stored manifest so callers cannot downgrade
  // compiled pins into ordinary body-only evidence on retry.
  const metadata = selected.compiled
    ? Prisma.sql`r.at=date_trunc('milliseconds',m.created_at) AND
      encode(sha256(convert_to(coalesce(m.summary_after_id,''),'UTF8')),'hex')=r.marker`
    : Prisma.sql`r.marker IS NULL AND r.at IS NULL`;
  // Only implicit corrections require a predecessor. Recheck adjacency in
  // the real room, including hidden rows and tied times, under the same
  // publication fence. Newer user context invalidates the implicit link.
  const pair = decision?.compiler.antecedent
    ? Prisma.sql`AND EXISTS (
      SELECT FROM chat_messages a, chat_messages b
      WHERE a.id=${decision.compiler.antecedent} AND b.id=${decision.compiler.source!}
        AND a.conversation_id=j.room AND b.conversation_id=j.room
        AND a.role='user' AND b.role='user'
        AND a.created_at<b.created_at AND b.created_at<q.created_at
        AND NOT EXISTS (
          SELECT FROM chat_messages n WHERE n.conversation_id=j.room
          AND n.created_at>=a.created_at AND n.created_at<q.created_at
          AND (n.created_at<=b.created_at OR n.role='user')
          AND n.id NOT IN (a.id,b.id)))`
    : Prisma.empty;
  const [valid] = await tx.$queryRaw<unknown[]>`${available}
 SELECT 1 FROM memory_sessions j WHERE j.id=${id} AND j.owner_id=${s.userId} AND j.workspace=${s.workspace ?? ""}
 AND j.room IS NOT DISTINCT FROM ${s.conversationId ?? null}::text AND j.revision IS NOT DISTINCT FROM ${s.revision ?? null}::int
 AND j.channel=${s.channel ?? "web"} AND j.link_id IS NOT DISTINCT FROM ${s.link ?? null}::text
 AND j.membership IS NOT DISTINCT FROM ${membership}::text AND j.link_digest IS NOT DISTINCT FROM ${linkDigest}::text
 AND privacy_valid(j.owner_id,nullif(j.workspace,''),j.opened_at)
 AND j.expires_at>clock_timestamp() AND j.evidence=${JSON.stringify(refs)}::jsonb AND j.remote=${remote}
 AND j.as_of IS NOT DISTINCT FROM ${selected.on ?? null}::date
 AND j.checks->>'match' IS NOT DISTINCT FROM ${selected.match ?? null}::text
 AND (NOT ${!!empty} OR (j.checks->'facts'='[]'::jsonb AND j.evidence='[]'::jsonb))
 AND j.checks->'compiler'->>'topic' IS NOT DISTINCT FROM ${selected.topic ?? null}::text
 AND j.checks->'compiler'->>'answer' IS NOT DISTINCT FROM ${selected.answer ?? null}::text
 ${selected.topic ? Prisma.sql`AND NOT EXISTS(SELECT FROM authorized)` : Prisma.empty}
 ${
   decision
     ? Prisma.sql`AND j.checks->'compiler'=${JSON.stringify(decision.compiler)}::jsonb
                AND j.checks->'messages' @> ${JSON.stringify(decision.pins)}::jsonb`
     : Prisma.sql`AND NOT coalesce(j.checks->'compiler' ?| ARRAY['source','antecedent'],false)`
 }
 AND j.checks->>'stamp'=${selected.stamp ?? null}
 AND (j.checks ? 'compiler')=${!!selected.compiled}
 AND (NOT (j.checks ? 'compiler') OR EXISTS(
   SELECT FROM chat_messages q JOIN chat_conversations c ON c.id=q.conversation_id
   WHERE c.user_id=j.owner_id AND c.workspace IS NOT DISTINCT FROM nullif(j.workspace,'')
   AND privacy_valid(c.user_id,c.workspace,c.created_at) AND c.title NOT LIKE 'channel:%'
   AND q.id=j.checks->'compiler'->>'incoming'
   AND q.conversation_id=j.room AND q.role='user'
   ${pair}
   AND encode(sha256(convert_to(q.content,'UTF8')),'hex')=j.checks->'compiler'->>'digest'
   AND NOT EXISTS (SELECT FROM chat_messages n WHERE n.conversation_id=j.room AND n.role='user'
     AND n.created_at>=q.created_at AND n.id<>q.id)))
 AND NOT EXISTS(SELECT FROM jsonb_to_recordset(j.checks->'messages') AS r(id text,body text,role text,at timestamptz,marker text)
 WHERE NOT EXISTS(SELECT FROM chat_messages m WHERE m.id=r.id AND m.role=r.role AND m.conversation_id=j.room
 AND ${metadata}
 AND encode(sha256(convert_to(m.content,'UTF8')),'hex')=r.body AND NOT EXISTS(SELECT FROM memory_outputs mo WHERE mo.id=m.id)))
 AND NOT EXISTS(SELECT FROM jsonb_to_recordset(j.checks->'tasks') AS r(id text,body text,version int,state text,wake timestamptz)
 WHERE NOT EXISTS(SELECT FROM assistant_tasks t WHERE t.id=r.id AND t.user_id=j.owner_id AND t.workspace IS NOT DISTINCT FROM nullif(j.workspace,'')
 AND ((t.conversation_id IS NULL AND j.link_id IS NULL) OR (t.conversation_id=j.room AND j.room NOT LIKE 'bot-%')) AND t.version=r.version AND t.state::text=r.state AND NOT t.paused
 AND t."expiresAt">clock_timestamp() AND date_trunc('milliseconds',t."wakeAt") IS NOT DISTINCT FROM r.wake
 AND privacy_valid(t.user_id,t.workspace,t."createdAt") AND encode(sha256(convert_to(t.goal,'UTF8')),'hex')=r.body))
 AND NOT EXISTS(SELECT FROM jsonb_to_recordset(j.checks->'facts') AS r(id text,body text,source text,at timestamptz,start text,endday text)
 WHERE NOT EXISTS(SELECT FROM usable u WHERE u.id=r.id AND encode(sha256(convert_to(u.text,'UTF8')),'hex')=r.body
 AND encode(sha256(convert_to(u.source,'UTF8')),'hex')=r.source AND date_trunc('milliseconds',u."sourceAt")=r.at AND u."validFrom" IS NOT DISTINCT FROM r.start AND u."validUntil" IS NOT DISTINCT FROM r.endday))
 AND (NOT j.remote OR EXISTS(SELECT FROM user_preferences p WHERE p.user_id=j.owner_id AND p.recall))
 AND NOT EXISTS (SELECT FROM jsonb_to_recordset(j.evidence) AS r(id text,version int)
 WHERE NOT EXISTS(SELECT FROM usable u WHERE u.id=r.id AND u.version=r.version))`;
  if (!valid) throw Error("Evidence expired or changed. Ask again.");
}
