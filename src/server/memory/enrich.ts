import { inScope } from "@/server/scale/scope";
import "server-only";
import { db } from "@/server/db";
import { reserveBotAction } from "@/server/billing/entitlements";
import { embedText } from "@/server/embeddings";
import { EMBED_MODEL, EMBED_DIMENSIONS, aiAvailable } from "@/server/models";
import { stopWords } from "@/server/agent/recall";
import { safeEvidence } from "./records";

export function terms(text: string) {
  return [
    ...new Set(
      text
        .normalize("NFC")
        .toLowerCase()
        .match(/[\p{L}\p{M}\p{N}]{3,48}/gu),
    ),
  ]
    .filter((t) => !stopWords.has(t))
    .slice(0, 8);
}
export async function vector(text: string, ms: number) {
  if (!aiAvailable || !safeEvidence(text)) return null;
  const signal = AbortSignal.timeout(ms);
  const v = await embedText(text, signal);
  if (
    signal.aborted ||
    v?.length !== EMBED_DIMENSIONS ||
    !v.every((x) => Number.isFinite(x) && Math.abs(x) < 1e6) ||
    !v.some((x) => x !== 0)
  )
    return null;
  return JSON.stringify(v);
}

// Repair starts a new attempt series for the same content version. Fence
// every transition by the exact database lease (including microseconds).
type Ticket = { id: string; version: number; attempt: number; lease: string };
// One bounded set of stale completions per drain. A failed ticket needs
// an explicit edit after three attempts, never an unbounded repair loop.
export async function repairIndex() {
  if (!aiAvailable) return 0;
  return db.$executeRaw`WITH stale AS (SELECT x.id FROM memory_index x
   JOIN memory_authorized a ON a.id=x.id JOIN assistant_memories m ON m.id=x.id
   WHERE x.job='done' AND x.semantic AND x.status='confirmed' AND x.valid_until IS NULL
    AND (x.expires_at IS NULL OR x.expires_at>now()) AND (x.embedding IS NULL OR x.model IS DISTINCT FROM ${EMBED_MODEL}
    OR x.indexed_digest IS DISTINCT FROM encode(sha256(convert_to(m.text,'UTF8')),'hex'))
    ORDER BY x.id LIMIT 8 FOR UPDATE OF x SKIP LOCKED)
   UPDATE memory_index x SET embedding=NULL,model=NULL,indexed_digest=NULL,job='queued',attempt=0,due=now()
   FROM stale s WHERE s.id=x.id`;
}
export async function claimNotes() {
  return db.$queryRaw<Ticket[]>`WITH batch AS (
 SELECT id FROM memory_index WHERE job IN ('queued','claimed','running') AND due<=now() AND valid_until IS NULL
 ORDER BY due,id LIMIT 8 FOR UPDATE SKIP LOCKED)
 UPDATE memory_index x SET job='claimed',attempt=attempt+1,due=clock_timestamp()+interval '45 seconds'
 FROM batch WHERE batch.id=x.id RETURNING x.id,version,attempt,x.due::text AS lease`;
}
export async function enrich(t: Ticket) {
  const { id, version, attempt, lease } = t;
  try {
    if (attempt > 3) throw Error("Expired");
    const note = await db.$transaction(async (tx) => {
      if (
        !(await tx.$executeRaw`UPDATE memory_index SET job='running' WHERE id=${id} AND version=${version} AND attempt=${attempt} AND due=${lease}::timestamptz AND job='claimed' AND valid_until IS NULL AND due>clock_timestamp()`)
      )
        return;
      const [n] = await tx.$queryRaw<
        {
          text: string;
          owner_id: string;
          workspace: string;
          semantic: boolean;
          status: string;
        }[]
      >`
   SELECT m.text,a.owner_id,a.workspace,a.semantic,a.status FROM memory_authorized a JOIN assistant_memories m ON m.id=a.id
   WHERE a.id=${id} AND a.version=${version} AND a.attempt=${attempt} AND a.due=${lease}::timestamptz AND a.job='running' AND a.due>now()
   AND (a.expires_at IS NULL OR a.expires_at>now())`;
      if (!n || !safeEvidence(n.text)) throw Error("Unavailable");
      if (n.semantic && n.status === "confirmed" && aiAvailable)
        await reserveBotAction(
          tx,
          n.owner_id,
          n.workspace || null,
          "embedding",
        );
      return n;
    });
    if (!note) return 0;
    const tags = terms(note.text);
    const requested = note.semantic && note.status === "confirmed";
    const value = requested
      ? await inScope(
          {
            kind: "memory",
            userId: note.owner_id,
            workspace: note.workspace || null,
            root: id,
            version,
            run: String(attempt),
          },
          () => vector(note.text, 1800),
        )
      : null;
    if (requested && !value) throw Error("No vector");
    return await db.$executeRaw`UPDATE memory_index x SET job='done',indexed_digest=encode(sha256(convert_to(m.text,'UTF8')),'hex'),tags=${tags}::text[],embedding=${value}::vector,model=${value ? EMBED_MODEL : null}
  FROM memory_authorized a JOIN assistant_memories m ON m.id=a.id
  WHERE x.id=a.id AND x.id=${id} AND x.version=${version} AND x.attempt=${attempt} AND x.due=${lease}::timestamptz AND x.job='running' AND x.valid_until IS NULL AND x.due>clock_timestamp()
  AND (x.expires_at IS NULL OR x.expires_at>clock_timestamp()) AND m.text=${note.text}`;
  } catch {
    await db.$executeRaw`UPDATE memory_index SET job=CASE WHEN attempt>=3 THEN 'failed' ELSE 'queued' END,
  due=now()+interval '1 minute'*attempt WHERE id=${id} AND version=${version} AND attempt=${attempt} AND due=${lease}::timestamptz AND job IN ('claimed','running')`;
    return 0;
  }
}
export async function drainMemory() {
  await db.$executeRaw`DELETE FROM memory_sessions WHERE id IN (SELECT id FROM memory_sessions WHERE expires_at<=now() ORDER BY expires_at LIMIT 200)`;
  await db.$executeRaw`WITH expired AS (SELECT id FROM memory_index WHERE expires_at<=now() ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)
 DELETE FROM assistant_memories m USING expired WHERE m.id=expired.id AND m.scope='v2'`;
  await repairIndex();
  const batch = await claimNotes();
  let completed = 0;
  for (let i = 0; i < batch.length; i += 2) {
    for (const n of await Promise.all(batch.slice(i, i + 2).map(enrich)))
      completed += n;
  }
  return { claimed: batch.length, completed };
}
