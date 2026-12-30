import "server-only";
import { procedureParts } from "@/lib/memory-contract";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../../generated/prisma";
import { db } from "@/server/db";
import { lockOwner, type Tx } from "@/server/bots/rooms";
import { reserveBotAction } from "@/server/billing/entitlements";
import { aiAvailable, EMBED_MODEL } from "@/server/models";
import { omitMemory } from "@/server/agent/recall";
import { terms, vector } from "./enrich";
import {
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
  procedure?: ReturnType<typeof procedureParts>;
};
type Base = Awaited<ReturnType<typeof validateSpace>>;
function eligible(s: Space, base: Base) {
  const scopes: string[] = [base];
  if (!s.workspace && base !== "group") scopes.push("shared");
  if (!s.revision && s.conversationId) scopes.push("thread");
  // Build the audience before measuring similarity. Never search a global ANN
  // index and then hope the top neighbors belong to the right person.
  return Prisma.sql`WITH authorized AS MATERIALIZED (
 SELECT m.id,m.kind,m.text,m.source,m."updatedAt",0 AS version,'personal' AS audience,m."createdAt" AS "sourceAt",
 CASE WHEN strpos(lower(m.text),' is ')>1 THEN split_part(lower(m.text),' is ',1) END AS topic,
 NULL::vector AS embedding,NULL::text[] AS tags FROM assistant_memories m
 WHERE m.user_id=${s.userId} AND m.scope='personal' AND ${base === "personal"} AND length(m.text)<=500
 UNION ALL
 SELECT m.id,m.kind,m.text,m.source,m."updatedAt",a.version,a.audience,a.source_at,a.subject,
 CASE WHEN a.semantic AND a.model=${EMBED_MODEL} THEN a.embedding END,a.tags
 FROM memory_authorized a JOIN assistant_memories m ON m.id=a.id AND m.user_id=a.owner_id
 WHERE a.owner_id=${s.userId} AND a.workspace=${s.workspace ?? ""} AND a.audience=ANY(${scopes}::text[])
 AND (a.room IS NULL OR a.room=${s.conversationId ?? null})
 AND (a.revision IS NULL OR a.revision=${s.revision ?? null}::int)
 AND a.status='confirmed' AND (a.expires_at IS NULL OR a.expires_at>clock_timestamp())
 LIMIT 501),
 conflicts AS (SELECT topic FROM authorized WHERE topic IS NOT NULL GROUP BY topic HAVING count(DISTINCT lower(trim(text)))>1),
 usable AS MATERIALIZED (SELECT * FROM authorized WHERE (SELECT count(*) FROM authorized)<=500
 AND NOT EXISTS (SELECT FROM conflicts WHERE conflicts.topic=authorized.topic))`;
}

export const decisionFollowUp =
  /^(?:what did we (?:settle on|decide|choose|pick)|(?:toh? )?kya (?:decide|final) hua(?: tha)?)[?.!]?$/i;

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

export async function recall(
  s: ReadSpace,
  q: string,
  mode: "lexical" | "hybrid" = "hybrid",
) {
  if (omitMemory.test(q) || !q.trim()) return [];
  const query = q.slice(0, 500),
    words = terms(query);
  const overview =
    /\b(?:what (?:do you (?:know|remember) about me|have you (?:saved|remembered))|my (?:saved )?memories|mere baare mein kya yaad)\b/i.test(
      query,
    );
  const writing = /\b(?:draft|write|rewrite|compose|likho)\b/i.test(query);
  if (!words.length && !overview && !writing) return [];
  const base = await validateSpace(db, s);
  const filter = eligible(s, base);
  if (decisionFollowUp.test(query)) return precedingChoice(s, filter);
  let embedding: string | null = null;
  if (mode === "hybrid" && aiAvailable && !overview && safeEvidence(q)) {
    const ready = await db.$queryRaw<
      { id: string }[]
    >`SELECT id FROM memory_index WHERE owner_id=${s.userId} AND workspace=${s.workspace ?? ""} AND embedding IS NOT NULL LIMIT 1`;
    if (ready.length)
      try {
        await db.$transaction(async (tx) => {
          await validateSpace(tx, s);
          if (
            !(
              await tx.$queryRaw<
                unknown[]
              >`${filter} SELECT 1 FROM usable WHERE embedding IS NOT NULL LIMIT 1`
            ).length
          )
            throw Error("Consent changed");
          await reserveBotAction(tx, s.userId, s.workspace, "embedding");
        });
        embedding = await vector(q, 750);
      } catch {
        /* Quota and provider failures degrade to local search. */
      }
  }
  const rows = await db.$queryRaw<Fact[]>`${filter},
 search AS (SELECT to_tsquery('simple',${words.join(" | ")}) AS q),
 scores AS (SELECT u.id,ts_rank_cd(to_tsvector('simple',u.text),q,32)
 +CASE WHEN kind=ANY(${words}::text[]) OR kind||'s'=ANY(${words}::text[]) THEN .05 ELSE 0 END
 +CASE WHEN tags && ${words}::text[] THEN .01 ELSE 0 END
 +CASE WHEN ${writing} AND kind='preference' AND lower(text) ~ '(tone|writing|style|concise|brief|language|format|reply|response)' THEN .02 ELSE 0 END AS lexical,
 1-(embedding <=> ${embedding}::vector) AS similarity FROM usable u CROSS JOIN search),
 lex AS (SELECT id,row_number() OVER(ORDER BY lexical DESC,id) AS rank FROM scores WHERE lexical>0 ORDER BY lexical DESC,id LIMIT 24),
 sem AS (SELECT id,row_number() OVER(ORDER BY similarity DESC,id) AS rank FROM scores WHERE similarity>=.68 ORDER BY similarity DESC,id LIMIT 24)
 SELECT u.id,u.version,u.kind,u.text,u.source,u."sourceAt",u.audience FROM usable u
 LEFT JOIN lex ON lex.id=u.id LEFT JOIN sem ON sem.id=u.id
 WHERE ${overview} OR lex.id IS NOT NULL OR sem.id IS NOT NULL
 ORDER BY coalesce(1.0/(60+lex.rank),0)+coalesce(1.0/(60+sem.rank),0) DESC,
 (u.version>0) DESC,(u.kind='preference') DESC,u."sourceAt" DESC,u.id LIMIT 24`;
  return project(s, rows);
}

function project(s: Space, rows: Fact[]) {
  const chosen: Fact[] = [],
    seen = new Set<string>();
  let remaining = s.revision ? 2200 : 3600;
  for (const row of rows) {
    if (
      !safeEvidence(row.text) ||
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

export type Selection = {
  id: string;
  space: Space;
  refs: { id: string; version: number }[];
  remote: boolean;
};
export async function selectEvidence(
  space: Space,
  facts: Fact[],
  root?: string,
  remote = false,
) {
  if (!facts.length && !remote && !space.revision) return;
  const id = root ?? randomUUID(),
    refs = facts.map(({ id, version }) => ({ id, version }));
  const selected = { id, space, refs, remote };
  await db.$transaction(async (tx) => {
    await lockOwner(tx, space);
    const { membership, linkDigest } = await binding(tx, space);
    await tx.$executeRaw`INSERT INTO memory_sessions(id,owner_id,workspace,room,revision,channel,link_id,evidence,remote,membership,link_digest)
  VALUES(${id},${space.userId},${space.workspace ?? ""},${space.conversationId ?? null},${space.revision ?? null},${space.channel ?? "web"},${space.link ?? null},${JSON.stringify(refs)}::jsonb,${remote},${membership},${linkDigest}) ON CONFLICT DO NOTHING`;
    await assertEvidence(tx, selected);
  });
  return selected;
}
export async function assertEvidence(tx: Tx, selected?: Selection) {
  if (!selected) return;
  const { id, space: s, refs, remote } = selected;
  const base = await validateSpace(tx, s);
  const { membership, linkDigest } = await binding(tx, s);
  const [valid] = await tx.$queryRaw<unknown[]>`${eligible(s, base)}
 SELECT 1 FROM memory_sessions j WHERE j.id=${id} AND j.owner_id=${s.userId} AND j.workspace=${s.workspace ?? ""}
 AND j.room IS NOT DISTINCT FROM ${s.conversationId ?? null}::text AND j.revision IS NOT DISTINCT FROM ${s.revision ?? null}::int
 AND j.channel=${s.channel ?? "web"} AND j.link_id IS NOT DISTINCT FROM ${s.link ?? null}::text
 AND j.membership IS NOT DISTINCT FROM ${membership}::text AND j.link_digest IS NOT DISTINCT FROM ${linkDigest}::text
 AND j.expires_at>clock_timestamp() AND j.evidence=${JSON.stringify(refs)}::jsonb AND j.remote=${remote}
 AND (NOT j.remote OR EXISTS(SELECT FROM user_preferences p WHERE p.user_id=j.owner_id AND p.recall))
 AND NOT EXISTS (SELECT FROM jsonb_to_recordset(j.evidence) AS r(id text,version int)
 WHERE NOT EXISTS(SELECT FROM usable u WHERE u.id=r.id AND u.version=r.version))`;
  if (!valid) throw Error("Evidence expired or changed. Ask again.");
}
