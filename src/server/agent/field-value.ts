import "server-only";
import { z } from "zod";
import { canonical, tentative } from "@/server/memory/time";
import { safeEvidence } from "@/server/memory/records";

// Keep the field and the complete named subject. Reorder grammatical
// arguments only. In particular a short substring, translated entity or
// merely matching date is not an identity. A date "as of" is historical.
export function editQuestion(q: string) {
  const relation =
    /^(?:what|which|who) is (?:my |the )?(?:(?:current|corrected|latest|final|updated|new|revised) )?([\p{L}\p{M}]+) (?:for|of) (?:the |my )?(.+?)(?: now| currently)?$/u.exec(
      q,
    );
  if (
    relation &&
    !/^(?:choice|selection|meaning|definition|status|result|value|state|purpose|point|description)$/u.test(
      relation[1]!,
    )
  )
    return relation[2] + " " + relation[1];
  const target =
    /^what did i (?:change|revise|update|switch|move) (?:my |the )?(.+) to$/u.exec(
      q,
    )?.[1];
  if (target) return target;
  // These adverbs qualify the question. Don't strip words from the entity.
  const post =
    /^(.+? (?:ka|ki|ke|का|की|के) [\p{L}\p{M}]+) (?:kya|kitna|kitne|kitni|kab|क्या|कितना|कितने|कितनी|कब) (?:hai|hain|है|हैं) (?:ab|अब)$/u.exec(
      q,
    );
  return post?.[1];
}

// Only syntactic variation is folded. Keep the entity, field, language and
// word order. Similarity, name substrings or translations are not identity.
export function fieldQuestion(q: string) {
  const local = q.replace(
    /^(?:ab |अब )?(?:maine |meri |mera |मैंने |मेरी |मेरा )?/u,
    "",
  );
  const relative =
    /^(?:how many|what number of) ([\p{L}\p{M}]+) (?:are |did i (?:pick |choose |set )?)?(?:there )?for (?:the )?(.+)$/u.exec(
      q,
    ) ??
    /^(?:what|which) ([\p{L}\p{M}]+) (?:is |was )?(?:now |final )?for (?:the )?(.+)$/u.exec(
      q,
    );
  if (relative) return relative[2] + " " + relative[1];
  const named =
    /^(?:what|who|which) (?:is|was) (?:my |the )?(?:current |corrected |latest |final )?(?:choice for (?:the )?)?(.+?)(?: now| currently| again)?$/u.exec(
      q,
    );
  if (named) return named[1];
  const localQuestion =
    /^(.+? (?:ka|ki|ke|का|की|के) .+?) (?:maine |मैंने )?(?:ab |अब )?(?:final |अंतिम )?(?:kya|kaun|kitne|kitna|kitni|kab|क्या|कौन|कब|कितनी|कितना|कितने)(?: hai| hain| हैं| है| हुआ| hua| rakha hai| रखा है| तय हुआ है)?$/u.exec(
      local,
    );
  if (localQuestion) return localQuestion[1];
  const quantity =
    /^(.+? (?:ke liye|mein|में|के लिए)) (?:ab |अब )?(?:kitne|kitni|कितने|कितनी) ([\p{L}\p{M}]+)(?: hai| hain| हैं| है)?$/u.exec(
      local,
    );
  if (quantity) return quantity[1] + " " + quantity[2];
}

const isoDay = z.iso.date();
const dates =
  /(?:^| )(?:date|deadline|tareekh|tarikh|taarikh|तारीख़?|तिथि)(?: |$)/iu;
const quantities =
  /(?:^| )(?:total|number|count|quantity|amount|ginti|sankhya|कुल|गिनती|संख्या|मात्रा)(?: |$)/iu;
const unsafeField =
  /(?:^| )(?:tracking|passcode|pin|amount|identifier|invoice|password|balance|deposit|price|salary|id|otp|authorized|confirmation|status|receipt|delivered|confirmed|paid|pay|cost|authorization|approval|order|transaction|bank|account|card|ticket|reservation|booking|phone|code|numberplate|access|पैसे|भुगतान|आदेश|भेजा|पुष्टि|बुकिंग|स्थिति|लेनदेन|कार्ड|फोन|कोड)(?: |$)/iu;
export function fieldSafe(topic: string) {
  return !unsafeField.test(topic.replaceAll("-", " "));
}

// No arithmetic, rounding, date guessing, monetary values, action states
// or arbitrary phrase completions. Preserve the literal source spelling.
export function fieldType(topic: string, value: string, query: string) {
  if (!fieldSafe(topic)) return false;
  const digits = canonical(value).replace(/[०-९]/gu, (d) =>
    String(d.charCodeAt(0) - 0x966),
  );
  if (
    /^(?:how many |what number of )| (?:kitni|kitne|kitna|कितने|कितनी|कितना)(?:[ ?।]|$)/iu.test(
      query,
    ) &&
    !/^\d+$/u.test(digits)
  )
    return false;
  if (
    /^(?:who )| (?:kaun|कौन)(?:[ ?।]|$)/iu.test(query) &&
    !/^\p{L}/u.test(value)
  )
    return false;
  if (/ (?:kab|कब)(?:[ ?।]|$)/iu.test(query) && !dates.test(topic))
    return false;
  if (/^\d{4}-\d\d-\d\d$/u.test(digits))
    return (
      dates.test(topic) &&
      digits >= "0001-01-01" &&
      isoDay.safeParse(digits).success
    );
  if (/^\d+$/u.test(digits))
    return !dates.test(topic) && /^(?:0|[1-9]\d{0,4})$/u.test(digits);
  return (
    !dates.test(topic) &&
    !quantities.test(topic) &&
    /^\p{L}[\p{L}\p{M}]{0,47}$/u.test(value) &&
    !/^(?:authorized|okay|ok|haan|nope|successfully|granted|booked|declined|removed|withdraw|changed|overridden|processed|fixed|approved|cancel|sent|भेजा|स्वीकृत|हां|हाँ|नहीं|ठीक|रद्द|पूर्ण|बुक|पुष्ट|हटाया)$/iu.test(
      value,
    )
  );
}
const correction =
  /^(?:correction|revision|update|actually|corrected|sudhar|सुधार|संशोधन|अपडेट)\s*[:,–-]\s*/iu;
const edited =
  /^(?:i (?:changed|revised|updated|switched|moved|set)|maine (?:ab|abhi)|अब मैंने|मैंने अब|my (?:final|updated|corrected|current)) /iu;
const explicitLink =
  /^(?:is now|has changed to|changed to|is actually|is finally|is corrected to|updated to|now|ab|badal kar|badalkar|अब|बदलकर|बदल कर|की जगह) /iu;
const ending =
  / (?:instead|now|final|final hai|final kiya hai|final ki hai|hai|hain|kar diya|kar diya hai|rakha hai|chuna hai|tay hai|है|हैं|तय है|अंतिम है|रखा है|कर दिया है|कर दी है|कर दिया|कर दी|ही है)$/iu;
function valueOf(s: string) {
  const atom = s
    .replace(/^(?:now |ab |अब )?(?:only |sirf |bas |केवल |सिर्फ़? )?/iu, "")
    .replace(ending, "");
  return /^[\p{L}\p{M}\p{N}-]+$/u.test(atom) ? atom : undefined;
}
function getField(sentence: string, topic: string) {
  const s = sentence
    .trim()
    .replace(/[.।!]$/u, "")
    .replace(correction, "");
  const edit = edited.test(s);
  const clause = s
    .replace(edited, "")
    .replace(
      /^(?:my choice for the |my choice for |my |the |ab |अब |meri |mera |मेरी |मेरा |maine |मैंने )/iu,
      "",
    );
  const words = clause.split(/\s+/u);
  const count = topic.split(" ").length;
  if (
    canonical(words.slice(0, count).join(" ").replace(/[:=]$/u, "")) !== topic
  )
    return;
  const rest = words.slice(count).join(" ");
  const predicate = rest
    .replace(explicitLink, "")
    .replace(/^(?:is |are |were |was |to |: |= |था |थी )/iu, "");
  const link =
    explicitLink.test(rest) ||
    /^(?:is|are|to|:|=) /iu.test(rest) ||
    ending.test(rest) ||
    /[:=]$/u.test(words[count - 1] ?? "");
  const marked =
    (edit || correction.test(sentence) || explicitLink.test(rest)) &&
    (link || rest.startsWith("from "));
  if (
    !link &&
    !marked &&
    !/^(?:was|were) |[,।.] |(?:की जगह|se badal kar|से बदलकर|ki jagah)/iu.test(
      rest,
    )
  )
    return;
  return { predicate, marked };
}

// An edit needs one ordered pair. Match both operands as whole scalar
// tokens. Never extract the last plausible token from an arbitrary clause.
export function transition(
  old: string,
  replacement: string,
  validate: (v: string) => boolean,
) {
  const identity = (s: string) =>
    canonical(s).replace(/[०-९]/gu, (d) => String(d.charCodeAt(0) - 0x966));
  const category = (s: string) =>
    /^\p{L}/u.test(s) ? "label" : s.includes("-") ? "date" : "quantity";
  if (
    !validate(old) ||
    !validate(replacement) ||
    category(old) !== category(replacement) ||
    identity(old) === identity(replacement)
  )
    return;
  return replacement;
}

function editPair(
  predicate: string,
  validate: (v: string) => boolean,
  expectedOld?: string,
) {
  const match =
    /^(?:changed|moved|switched|revised|updated) from (\S+) to (\S+)$/iu.exec(
      predicate,
    ) ??
    /^(\S+) (?:se (?:badal kar|badalkar)|से (?:बदलकर|बदल कर)|की जगह|ki jagah) (?:ab |अब )?(\S+)(?: kar (?:di|diya)(?: hai)?| कर (?:दी|दिया)(?: है)?| है| hai| हैं| hain)?$/iu.exec(
      predicate,
    ) ??
    /^(\S+) (?:nahi|nahin|नहीं), (?:ab |अब )?(\S+)(?: hai| है| hain| हैं)?$/iu.exec(
      predicate,
    ) ??
    /^(\S+)(?: tha| thi| था| थी)?[.।,] (?:correction|revision|sudhar|सुधार|संशोधन)[:,] (?:now |अब |ab )?(\S+)(?: instead| hai| है| hain| हैं)?$/iu.exec(
      predicate,
    );
  if (
    match &&
    (expectedOld === undefined ||
      canonical(match[1]!) === canonical(expectedOld))
  )
    return transition(match[1]!, match[2]!, validate);
}

// Normalize the subject-first and field-first forms to the *same* exact
// topic used by publication and saved-fact conflict checking.
function declaredEdit(
  source: string,
  topic: string,
  validate: (v: string) => boolean,
) {
  const line = source.trim().replace(/[.!।]$/u, "");
  const reverse = /^i replaced (\S+) with (\S+) for (?:my |the )?(.+)$/iu.exec(
    line,
  );
  if (reverse && canonical(reverse[3]!) === topic)
    return transition(reverse[1]!, reverse[2]!, validate);
  const headed =
    /^for (?:my |the )?([^,]+), (?:the |my )?([\p{L}\p{M}]+) (.+)$/iu.exec(
      line,
    );
  const body = headed
    ? headed[1] + " " + headed[2] + " " + headed[3]
    : line.replace(/^(?:my |the |maine |मैंने )/iu, "");
  const pieces = body.split(/\s+/u);
  const size = topic.split(" ").length;
  if (canonical(pieces.slice(0, size).join(" ")) !== topic) return;
  return editPair(
    pieces
      .slice(size)
      .join(" ")
      .replace(/^(?:was|were) /iu, ""),
    validate,
  );
}

export function changeSpan(
  source: string,
  topic: string,
  validate: (value: string) => boolean,
) {
  if (
    source.length > 320 ||
    source.normalize("NFC") !== source.normalize("NFKC") ||
    !safeEvidence(source) ||
    tentative(source)
  )
    return;
  const declared = declaredEdit(source, topic, validate);
  if (declared) return declared;
  const picked =
    /^i (?:selected|picked|chose|wanted|want) (\S+) for (?:the |my )?(.+?)[,.] (?:but )?(?:i(?:'ve| have)? (?:changed it|switched) to|actually|now|i meant) (?:just |only )?(\S+?)[.!]?$/iu.exec(
      source,
    );
  if (picked && canonical(picked[2]!) === topic)
    return transition(picked[1]!, picked[3]!, validate);
  const claim = getField(source, topic);
  if (!claim) return;
  const { predicate, marked } = claim;
  const atom = valueOf(predicate);
  if (marked && atom && validate(atom)) return atom;
  // A single old and a single new literal are allowed around an explicit
  // replacement operator. Never choose the last number or date from prose.
  const split = predicate.split(
    /(?:[,।.] +(?:but |पर |lekin |par )?(?:now |ab |अब |actually |sorry, |correction[:,] |सुधार[:,] |बल्कि |instead |i meant |make that )| (?:se badal kar|se badalkar|की जगह|से बदलकर|ki jagah) )/iu,
  );
  const fromTo = /^from (\S+) (?:to|→) (\S+)$/iu.exec(predicate);
  if (marked && fromTo) return transition(fromTo[1]!, fromTo[2]!, validate);
  if (split.length !== 2) return;
  const prior = valueOf(
    split[0]!.replace(
      / (?:tha|thi|था|थी|chuna tha|rakha tha|rakhi thi|rakha|rakhi|चुना था|रखा था)$/iu,
      "",
    ),
  );
  const replacement = valueOf(
    split[1]!.replace(
      /^(?:i meant |now |ab |अब |बल्कि |make that |just )/iu,
      "",
    ),
  );
  if (prior && replacement) return transition(prior, replacement, validate);
}

// A bare pronoun is insufficient. A correction may refer back to a unique
// immediately preceding predicate by repeating its old literal verbatim.
export function adjacentChange(
  previous: string,
  next: string,
  topic: string,
  validate: (s: string) => boolean,
) {
  const initial = getField(previous, topic);
  if (!initial || next.length > 160 || !safeEvidence(next) || tentative(next))
    return;
  const old = valueOf(initial.predicate);
  if (!old || !validate(old)) return;
  const clause = next.replace(correction, "").replace(/[.।!]$/u, "");
  // Bind an explicitly repeated old literal in a replacement to this
  // immediately preceding statement only. The caller pins both original rows.
  const editedClause = clause.replace(
    /^i (changed|moved|updated|switched|revised) it /iu,
    "$1 ",
  );
  const answer = editPair(editedClause, validate, old);
  if (answer) return answer;
  const pair =
    /^(?:not|nahi|नहीं) (\S+?)[,।] (?:use |only |make it |sirf |सिर्फ़? )?(\S+)$/iu.exec(
      clause,
    ) ?? /^(\S+) (?:ki jagah|की जगह|nahi,|नहीं,) (\S+)$/iu.exec(clause);
  if (pair && canonical(pair[1]!) === canonical(old))
    return transition(pair[1]!, pair[2]!, validate);
}

// A failed edit is never a license to repeat an older value or ask a
// generator to infer the missing operand. Veto only explicit repair shapes.
export function possibleRepair(line: string) {
  return /^(?:i (?:changed|moved|updated|switched|revised) it |(?:changed |moved |updated |switched |revised )?from \S+ to |\S+ (?:ki jagah|की जगह|se badal|से बदल|nahi,|nahin,|नहीं,))/iu.test(
    line.trim(),
  );
}
