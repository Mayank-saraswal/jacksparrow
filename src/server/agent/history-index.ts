import "server-only";
import type { ChatMessage } from "../../../generated/prisma";
import { db } from "@/server/db";
import { usableDay, tentative, subject } from "@/server/memory/time";
import { wireBytes } from "./compact";
import { stopWords } from "./recall";
import {
  askedProperty,
  clarifyDecision,
  scalar,
  revisedChoice,
} from "./decision";
import {
  fieldType,
  changeSpan,
  adjacentChange,
  possibleRepair,
} from "./field-value";
import { canonical } from "@/server/memory/time";
import { safeHistory, safeEvidence } from "@/server/memory/records";
import { stopPhrase, redirectPhrase } from "@/lib/turn-recovery";
import { send, cancel } from "./approval-proof";
import { ciDeliveryMarker } from "./follow-up";

type Row = Pick<
  ChatMessage,
  "id" | "role" | "content" | "createdAt" | "summaryAfterId"
> & { following?: string | null; newer?: string | null; blocked?: boolean };
type Passage = Pick<Row, "id" | "role" | "content"> & { cue?: string };
const tokens = (text: string) =>
  text
    .normalize("NFC")
    .toLowerCase()
    .match(/[\p{L}\p{M}\p{N}]{2,64}/gu) ?? [];
const ignored = new Set([
  ...stopWords,
  ..."did choose chosen tell kaunsa nahi humne liye tha thi kya kaise hai कौन लिए क्या था थी मैंने हमने से की तो का था में और अभी".split(
    " ",
  ),
]);
function words(q: string) {
  return [...new Set(tokens(q))]
    .filter((w) => !ignored.has(w))
    .sort(
      (a, b) =>
        Number(/\d/.test(b)) - Number(/\d/.test(a)) || b.length - a.length,
    )
    .slice(0, 8);
}
const addressable = (row: Row) =>
  !row.summaryAfterId &&
  safeHistory(row.content) &&
  !send.test(row.content.trim()) &&
  !cancel.test(row.content.trim()) &&
  !stopPhrase(row.content) &&
  !redirectPhrase(row.content) &&
  !/^\s*(?:remember\b|(?:mujhe )?yaad (?:rakhna|rakho)\b|yes,? |haan,? |stop (?:this|the) |cancel (?:it|this)|mat bhejo|is run ko |draft for review|हाँ |यह काम रोक)/iu.test(
    row.content,
  );

// Never read a stored summary to discover evidence. Search only a bounded,
// ordered window of this conversation. Project whole user turns and at most
// their adjacent response. No index, fact mining, or model call per message.
export async function olderMatches(
  userId: string,
  workspace: string | null,
  conversation: string,
  q: string,
  before: string,
) {
  const when = datedQuery(q);
  const terms = when?.terms ?? words(q);
  if (!terms.length) return [];
  // Resolve authorization and the exact boundary once in this statement.
  // A missing, foreign or revoked boundary makes the comparison unknown.
  // Compute the following id before splitting by role. Only user rows need
  // the later-user veto, so no second sort of all assistant bodies is needed.
  return db.$queryRaw<Row[]>`WITH windowed AS MATERIALIZED (
 SELECT lag(m.id) OVER(ORDER BY m.created_at DESC,m.id DESC) AS following,m.id,m.role,m.content,m.created_at,m.summary_after_id FROM chat_messages m
 WHERE m.conversation_id=${conversation} AND (m.created_at,m.id)<(
 SELECT boundary.created_at,boundary.id FROM chat_messages boundary
 JOIN chat_conversations c ON c.id=boundary.conversation_id
 WHERE c.id=${conversation} AND c.user_id=${userId} AND c.workspace IS NOT DISTINCT FROM ${workspace}::text
 AND privacy_valid(c.user_id,c.workspace,c.created_at) AND boundary.id=${before})
 AND m.summary_after_id IS DISTINCT FROM ${ciDeliveryMarker}
 ORDER BY m.created_at DESC,m.id DESC LIMIT 2500
 ), scored AS MATERIALIZED (
 SELECT w.*,lag(left(content,160)) OVER(ORDER BY created_at DESC,id DESC) AS newer
 FROM windowed w WHERE role='user'
 UNION ALL SELECT w.*,null::text AS newer FROM windowed w WHERE role<>'user'
 ), candidates AS MATERIALIZED (
 SELECT id,following,created_at,lower(content) AS folded FROM scored
 WHERE role='user' AND summary_after_id IS NULL AND octet_length(content)<=32768
 ), hits AS (
 SELECT id,following FROM candidates
 CROSS JOIN LATERAL (SELECT count(*) AS hits FROM unnest(${terms}::text[]) AS t(word)
    WHERE strpos(folded,word)>0) AS rank
 WHERE hits>=${Math.min(terms.length, 2)}
 ORDER BY hits DESC,created_at DESC,id DESC LIMIT ${when || askedProperty(q) ? 11 : 10}
 )
 SELECT id,role,content,created_at AS "createdAt",summary_after_id AS "summaryAfterId"
 ,following,newer, EXISTS (SELECT 1 FROM windowed v WHERE v.role='user' AND
     (v.summary_after_id IS NOT NULL OR octet_length(v.content)>32768)) AS blocked FROM scored WHERE octet_length(content)<=32768 AND id IN (SELECT id FROM hits UNION SELECT following FROM hits)
 ORDER BY created_at DESC,id DESC`;
}

// Retain only an explicit, exclusive replacement. If a withdrawal is
// incomplete or contested, suppress the passage, never send its first clause.
function excerpt(text: string) {
  const parts = text.split(
    /\b(?:withdrawn|retracted|scratch that|wapas liya|waapas liya|(?:woh|wo|use) hatao)\b|वापस लिया|(?:वो|वह|उसे) हटाओ/iu,
  );
  if (parts.length === 1) return text;
  if (parts.length !== 2 || !parts[0]?.trim()) return;
  const end = parts[1]!.replace(/^[\s,.!–—-]+/, "").trim();
  if (
    !/^(?:(?:now |ab )?(?:only|sirf)|(?:अब )?(?:केवल|सिर्फ़?)) [\p{L}\p{M}\p{N} &'’-]{1,160}[.!।]?$/iu.test(
      end,
    ) ||
    /\b(?:or|if|not|never|nahi|nahin|maybe|perhaps|ya|unless|instead|agar|shayad)\b|नहीं|शायद|(?:^|\s)या(?:\s|$)/iu.test(
      end,
    )
  )
    return;
  // Repeating the same option does not unambiguously establish a change.
  const options = (s: string) =>
    s
      .normalize("NFC")
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const prior = new Set(options(parts[0]));
  const replacement = options(end).filter(
    (word) =>
      ![
        "only",
        "now",
        "sirf",
        "ab",
        "अब",
        "केवल",
        "सिर्फ",
        "सिर्फ़",
        "and",
        "और",
        "aur",
      ].includes(word),
  );
  if (!replacement.length || replacement.some((word) => prior.has(word)))
    return;
  return end;
}

// A stand-alone correction need not share any of the topic's search terms.
// The adjacent user prefix is a veto only, never evidence or an instruction.
const retractsPrior =
  /^\s*(?:(?:no|nope|nahi|nahin|नहीं)[,।! ]+)?(?:scratch that\b|withdrawn\b|retracted\b|wa?apas liya\b|(?:woh|wo|use) hatao\b|वापस लिया|(?:वो|वह|उसे) हटाओ)/iu;

// When quoting only the replacement, retain the subject as a separate
// retrieval cue only if both the question and a bounded, explicit predicate
// identify it verbatim. Never use the withdrawn object to build the cue.
function matchingSubject(source: string, query: string) {
  const head =
    /^([\p{L}\p{M}\p{N} -]{2,80}?)(?: (?:was|is|were|are) |[:=] )/iu.exec(
      source,
    )?.[1] ??
    /^([\p{L}\p{M}\p{N} -]{2,60}? (?:ka|ki|ke|का|की|के) [\p{L}\p{M}]{2,20}) [\p{L}\p{M}\p{N}]/iu.exec(
      source,
    )?.[1];
  if (!head || words(head).length < 2) return;
  const phrase = tokens(head).join(" ");
  return (" " + tokens(query).join(" ") + " ").includes(" " + phrase + " ")
    ? head
    : undefined;
}

const dateNoise = new Set(
  "which who having have had did was were is used decided on ko ka ki ke kya tha thi the kaunsa saved कौन सा को का की के क्या थे".split(
    " ",
  ),
);
// For temporal questions a date in the source is mandatory. A message's
// insertion timestamp, rank or linked assistant response is not an effective date.
export function datedQuery(q: string) {
  const dates = q.match(
    /(?<![\p{L}\p{M}\p{N}])[0-9०-९]{1,4}[-./][0-9०-९]{1,2}[-./][0-9०-९]{1,4}(?![\p{L}\p{M}\p{N}])/gu,
  );
  if (!dates) return;
  const day = dates[0].replace(/[०-९]/gu, (d) =>
    String(d.charCodeAt(0) - 0x966),
  );
  const terms = words(q.replace(dates[0], " ")).filter(
    (t) => !dateNoise.has(t),
  );
  return {
    day,
    terms,
    valid: dates.length === 1 && usableDay(day) && terms.length >= 2,
  };
}

function historical(
  when: NonNullable<ReturnType<typeof datedQuery>>,
  raw: Row[],
  byId: Map<string, Passage>,
  incoming: string,
  limit: number,
) {
  if (
    !when.valid ||
    raw.filter((r) => r.role === "user" && r.following !== undefined).length >
      10
  )
    return [];
  const eligible: { from: string; source: Passage }[] = [];
  let topic: string | null = null;
  let next = "";
  for (const r of raw) {
    if (r.role !== "user") continue;
    const adjacent = r.newer ?? next;
    next = r.content;
    if (r.id === incoming || !addressable(r)) continue;
    const m = byId.get(r.id);
    if (m?.content !== r.content) continue;
    const dated =
      /^(?:as of (\d{4}-\d{2}-\d{2})|(\d{4}-\d{2}-\d{2}) (?:se|से))[, :]+(.{2,800})$/iu.exec(
        m.content,
      );
    if (!dated) continue;
    const from = dated[1] ?? dated[2]!;
    const bag = new Set(tokens(dated[3]!));
    if (!when.terms.every((w) => bag.has(w))) continue;
    if (!usableDay(from)) return [];
    if (from > when.day) continue;
    if (
      retractsPrior.test(adjacent) ||
      excerpt(m.content) !== m.content ||
      tentative(m.content)
    )
      return [];
    // Overlapping tokens are not a stable subject identity. Only rank
    // multiple eligible dates when they refer to the same explicit topic.
    const key = subject(dated[3]!);
    if (eligible.length && (!key || key !== topic)) return [];
    topic = key;
    eligible.push({ from, source: m });
  }
  eligible.sort((a, b) => b.from.localeCompare(a.from));
  const best = eligible[0];
  if (
    !best ||
    best.from === eligible[1]?.from ||
    wireBytes([tuple(best.source)]) > limit
  )
    return [];
  return [best.source];
}

export const tuple = (m: Passage) =>
  m.cue
    ? [m.role, m.content, m.id, { matchedSubject: m.cue }]
    : [m.role, m.content, m.id];
export function projectTurns(
  query: string,
  raw: Row[],
  history: Passage[],
  incoming: string,
  limit = 4096,
) {
  const byId = new Map(history.map((m) => [m.id, m]));
  const when = datedQuery(query);
  if (when) return historical(when, raw, byId, incoming, limit);
  const terms = words(query);
  const groups: { at: number; score: number; rows: Passage[] }[] = [];
  const withdrawn: Set<string>[] = [];
  let nextUser = "";
  for (const [i, source] of raw.entries()) {
    const adjacent = source.newer ?? nextUser;
    if (source.role === "user") nextUser = source.content;
    if (
      source.role !== "user" ||
      source.id === incoming ||
      !addressable(source)
    )
      continue;
    const m = byId.get(source.id);
    if (!m) continue;
    const selected =
      retractsPrior.test(adjacent) || retractsPrior.test(m.content)
        ? undefined
        : excerpt(m.content);
    const bag = new Set(tokens(m.content));
    const matching = terms.filter((w) => bag.has(w));
    if (
      withdrawn.some(
        (set) =>
          matching.length >= Math.max(1, Math.min(2, terms.length)) &&
          matching.every((w) => set.has(w)),
      )
    )
      continue;
    if (selected !== m.content && matching.length) withdrawn.push(bag);
    if (!selected) continue;
    const score = terms.reduce((sum, word) => sum + Number(bag.has(word)), 0);
    const cue =
      selected !== m.content ? matchingSubject(m.content, query) : undefined;
    const rows: Passage[] = [{ ...m, content: selected, cue }];
    const answer = raw[i - 1];
    if (
      answer?.role === "assistant" &&
      (source.following === undefined || source.following === answer.id) &&
      answer.createdAt > source.createdAt &&
      (source.id.startsWith("in-")
        ? answer.id === "out-" + source.id.slice(3)
        : !answer.id.startsWith("out-")) &&
      addressable(answer) &&
      selected === m.content
    ) {
      const reply = byId.get(answer.id);
      if (
        reply?.content === answer.content &&
        excerpt(reply.content) === reply.content
      )
        rows.push(reply);
    }
    if (
      (score >= Math.min(2, terms.length) && score > 0) ||
      i < 5 ||
      raw.length < 14
    )
      groups.push({ at: i, score, rows });
  }
  // High-scoring evidence first for allocation. Chronological order for the
  // prompt. Never emit a chopped name, negation, Unicode cluster or half pair.
  const staged = groups.sort((a, b) => b.score - a.score || a.at - b.at);
  let used = 2,
    count = 0;
  const keep: typeof groups = [];
  for (const group of staged) {
    const bytes = wireBytes(group.rows.map(tuple));
    // A single highly relevant, indivisible source may cross the soft
    // watermark. Do not turn an oversized source into a partial assertion.
    const budget = !count && group.score >= 2 ? 32768 : limit;
    if (used + bytes > budget || count + group.rows.length > 26) continue;
    keep.push(group);
    used += bytes;
    count += group.rows.length;
  }
  return keep.sort((a, b) => b.at - a.at).flatMap((g) => g.rows);
}

// A later matching observation vetoes an earlier replacement, even if
// filtered by privacy policy or budget. Do not promote a correction from
// an adjacent unmatched row. Keep command receipts outside this grammar.
export function correctedProperty(
  query: string,
  raw: Row[],
  projected: Passage[],
  incoming: string,
  authorized: Passage[] = projected,
):
  | { answer: string; source: string; topic: string; antecedent?: string }
  | { answer: string; source?: never; topic?: never; antecedent?: never }
  | undefined {
  const key = askedProperty(query);
  if (!key) return;
  const words = key.split(" ");
  const candidates = raw.filter((m) => m.role === "user" && m.id !== incoming);
  const relevant = candidates.filter((m) => {
    const body =
      " " + canonical(m.content).replace(/[^\p{L}\p{M}\p{N} -]/gu, " ") + " ";
    return words.every((w) => body.includes(" " + w + " "));
  });
  const first = relevant[0];
  if (!first) return;
  const clarify = { answer: clarifyDecision };
  const question = canonical(query);
  const valid = (s: string) => scalar(s) === s && fieldType(key, s, question);
  const marker =
    /^(?:correction|revision|update|sudhar|सुधार|संशोधन|अपडेट)\s*[:–-]\s*/iu;
  const revised = (s: string) =>
    marker.test(s) ||
    excerpt(s) !== s ||
    !!revisedChoice(s, key, s, valid) ||
    !!changeSpan(s, key, valid);
  // A single contiguous, still-authorized pair can resolve an implicit
  // reference only if the newer turn names the precise value it replaces.
  // Both originals become publication pins even if a withdrawal kept the
  // old text out of model context. A search snippet is never a pin.
  const next = raw[raw.indexOf(first) - 1];
  if (
    next?.role === "user" &&
    next.id !== incoming &&
    relevant.length === 1 &&
    candidates[0]?.id === next.id &&
    first.following === undefined &&
    next.createdAt > first.createdAt &&
    !candidates.some(
      (m) =>
        m.blocked === true ||
        (m.id !== next.id &&
          m.id !== first.id &&
          m.createdAt >= first.createdAt),
    ) &&
    candidates.filter((m) => m.following !== undefined).length <= 10 &&
    [first, next].every(
      (m) =>
        addressable(m) &&
        m.content.length <= 320 &&
        safeEvidence(m.content) &&
        !tentative(m.content) &&
        m.content.normalize("NFKC") === m.content.normalize("NFC") &&
        authorized.some((a) => a.id === m.id && a.content === m.content),
    )
  ) {
    const answer = adjacentChange(first.content, next.content, key, valid);
    if (answer)
      return { answer, source: next.id, antecedent: first.id, topic: key };
  }
  const adjacent =
    first.newer ?? candidates[candidates.indexOf(first) - 1]?.content ?? "";
  if (possibleRepair(adjacent)) return clarify;
  if (!relevant.some((r) => revised(r.content))) {
    if (
      // A failed adjacent repair must not fall back to the old literal.
      marker.test(adjacent.trim()) ||
      /^(?:not|nahi|नहीं) \S+?[,।] /iu.test(adjacent.trim()) ||
      /^(?:i (?:changed|switched|revised|updated)|corrected[:,]|actually[,])|[,।.] (?:no|now|ab|अब|नहीं|nahi|sorry|actually|i meant|but) /iu.test(
        first.content,
      )
    )
      return clarify;
    return;
  }
  // Only veto. An adjacent negative statement need not mention the
  // subject and must never serve as the replacement itself.
  if (
    marker.test(adjacent.trim()) ||
    /^(?:i meant |corrected[:,]|edited[:,]|revision\b|replace |instead |make it |now |ab |अब |संशोधन|अपडेट|बल्कि )/iu.test(
      adjacent.trim(),
    ) ||
    // Topic-free corrections can veto evidence, never supply a new
    // value. They may be expressed as a pronoun or edit imperative.
    /\b(?:take|took|taking) (?:it|that|this|my .*?) back\b|\b(?:change[d]?|make|switch(?:ed)?|replace[d]?|update[d]?|revise[d]?|pick(?:ed)?|choose|chose|edit(?:ed)?|swap(?:ped)?) (?:it|this|that|the previous|my mind)\b|\b(?:rather|instead|correction|actually|badal\w*|badl\w*|iski jagah|uski jagah|rehne do|sirf|sudhar)\b|बदल|वापिस|इसकी जगह|उसकी जगह|रहने दो|सुधार|सिर्फ|केवल/iu.test(
      canonical(adjacent),
    ) ||
    /\b(?:retract|withdraw|forget|discard|disregard|cancel|undo|scratch|drop|no|not|never|don't|nahi|nahin|bhool|bhul|hatao|hata|wapas|waapas)\b|मत |नहीं|भूल|रद्द|हटाओ|वापस/iu.test(
      canonical(adjacent),
    ) ||
    /^\s*(?:(?:wait|no|actually|nahi|nahin|रुको|नहीं)[ ,!।]+)*(?:scratch that\b|cancel\b|correction\b|update:|sudhar\b|withdraw|retract|(?:woh|wo|use) hatao|सुधार|वापस|रद्द|हटाओ)/iu.test(
      adjacent,
    )
  )
    return clarify;
  if (
    candidates.some((m) => m.blocked) ||
    !revised(first.content) ||
    !addressable(first) ||
    !safeEvidence(first.content) ||
    tentative(first.content) ||
    candidates.filter((m) => m.following !== undefined).length > 10 ||
    relevant.some((m) => m.id !== first.id && m.createdAt >= first.createdAt)
  )
    return clarify;
  const pin = projected.find((m) => m.id === first.id);
  if (!pin) return clarify;
  const body = first.content.replace(marker, "");
  const head = matchingSubject(body, query);
  if (!head || canonical(head) !== key) {
    const answer =
      revisedChoice(first.content, key, pin.content, valid) ??
      (pin.content === first.content
        ? changeSpan(first.content, key, valid)
        : undefined);
    return answer && valid(answer)
      ? { answer, source: first.id, topic: key }
      : clarify;
  }
  const remainder = body
    .slice(head.length)
    .replace(/^(?: (?:is|are|was|were) |[:=] | )/iu, "");
  let literal: string | undefined;
  if (marker.test(first.content) && pin.content === first.content) {
    literal = scalar(remainder);
  } else if (
    pin.content !== first.content &&
    pin.cue === head &&
    excerpt(first.content) === pin.content
  ) {
    // One simple predicate in the withdrawn part. Multi-attribute or
    // conditional statements are not a self-contained correction.
    const prior = remainder
      .split(
        /(?:scratch that|withdrawn|retracted|wa?apas liya|(?:woh|wo|use) hatao|वापस लिया|(?:वो|वह|उसे) हटाओ)/iu,
      )[0]!
      .replace(/[,.!। –—-]+$/u, "")
      .replace(/(?:^|[ ,])(?:no|nahi|nahin|नहीं)$/iu, "")
      .replace(/[,.!। –—-]+$/u, "");
    if (scalar(prior)) literal = scalar(pin.content);
  }
  if (!literal || !valid(literal))
    literal =
      revisedChoice(first.content, key, pin.content, valid) ??
      (pin.content === first.content
        ? changeSpan(first.content, key, valid)
        : undefined);
  // A phrase can itself be an imperative or a fabricated completion in
  // any language. Do not turn unrestricted prose into an assistant claim.
  // Keep the full original in the transcript for user clarification.
  return literal && valid(literal)
    ? {
        answer: literal,
        source: first.id,
        topic: key.replace(/^(?:my|the) /, ""),
      }
    : clarify;
}

// Verify the declaration against just the evidence it cites. A correction
// without its own subject cannot borrow that subject from an unpinned turn.
// This bounded check applies only to a proposed deterministic answer.
export function decisionSupported(
  candidate: {
    source: string;
    topic: string;
    answer: string;
    antecedent?: string;
  },
  query: string,
  evidence: Row[],
  projected: Passage[],
  incoming: string,
  authorized: Passage[],
) {
  const originals = evidence.filter(
    (m) => m.id === candidate.source || m.id === candidate.antecedent,
  );
  if (originals.length !== (candidate.antecedent ? 2 : 1)) return false;
  const replay = correctedProperty(
    query,
    originals,
    projected,
    incoming,
    authorized,
  );
  return (
    replay?.source === candidate.source &&
    replay.antecedent === candidate.antecedent &&
    replay.topic === candidate.topic &&
    replay.answer === candidate.answer
  );
}
