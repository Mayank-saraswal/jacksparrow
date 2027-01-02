import "server-only";
import { safeEvidence } from "@/server/memory/records";
import {
  editQuestion,
  fieldQuestion,
  fieldSafe,
  transition,
} from "./field-value";
import { unverifiedEffect } from "./routing";
import { canonical, tentative } from "@/server/memory/time";

// A direct answer must be a literal scalar from one corrected user row.
// An exact question and an exact subject are both required. A subject cue
// from lexical search alone is never authority to fill a value.
export function askedProperty(query: string) {
  if (query.length > 140 || !safeEvidence(query)) return;
  const q = canonical(query).replace(/[?।]$/u, "");
  const attribute =
    /^(?:which|what) ([\p{L}\p{M}-]+) did i (?:finally )?(?:pick|choose|select|decide on|settle on) for (?:the |my )?(.+)$/u.exec(
      q,
    );
  const property = attribute
    ? attribute[2] + " " + attribute[1]
    : (/^(?:what|which) (?:is )?my (?:current |final )?(?:choice|selection) for (?:the )?(.+)$/u.exec(
        q,
      )?.[1] ?? /^what is my (?:current |final )(.+)$/u.exec(q)?.[1]);
  // Normalize question morphology, never translate or fuzzy-match names.
  const local = q
    .replace(/^(?:maine|meri|mera|मैंने|मेरी|मेरा) /u, "")
    .replace(
      / (?:maine )?(?:ab )?kya (?:rakha|chuna|chuni|final kiya|final ki)(?: hai| maine)?$/u,
      " kya hai",
    )
    .replace(
      / (का|की|के) क्या ([\p{L}\p{M}]+) (?:रखा|रखी|चुना|चुनी)(?: है)?$/u,
      " $1 $2 क्या है",
    );
  const key =
    editQuestion(q) ??
    property ??
    /^(?:which|what) (?:is |was )?(?:the )?(.+?) (?:was chosen|is final|did (?:i|we) (?:choose|pick|select)|is confirmed)$/u.exec(
      q,
    )?.[1] ??
    fieldQuestion(q) ??
    /^(?:ab |अब )?(.+? (?:ka|ki|ke|का|की|के) .+?) (?:(?:ab |final )?(?:kya|kaunsa|kaun sa|kaunsi)(?: hai| tha| thi| hua| chuna)?|(?:अब |अंतिम )?(?:क्या|कौन[ -]?सा|कौन[ -]?सी)(?: है| था| थी| हुआ| चुना)?)$/u.exec(
      local,
    )?.[1];
  if (
    !key ||
    !fieldSafe(key) ||
    !/^[\p{L}\p{N}][\p{L}\p{N}\p{M} -]{2,80}$/u.test(key) ||
    /\b(?:and|or|if|not|last|previous|old|before|formerly|first|original|yesterday|tomorrow|earlier|when|aur|pehle|kal|purana|nahi|ya)\b|पहले|पुरान|कल |या | और |नहीं/u.test(
      key,
    )
  )
    return;
  const parts = key
    .split(" ")
    .filter((w) => !/^(?:my|our|ka|ki|ke|का|की|के)$/.test(w));
  if (parts.length >= 2 && parts.length <= 8) return key;
}

export const clarifyDecision =
  "I couldn’t verify a single current choice. Which value should I use?";

export function scalar(value: string) {
  const literal = value
    .replace(/^(?:(?:now |ab )?(?:only|sirf)|(?:अब )?(?:केवल|सिर्फ़?)) /iu, "")
    .replace(/[.!।]$/u, "");
  if (
    !/^[\p{L}\p{N}][\p{L}\p{M}\p{N}-]*(?: [\p{L}\p{N}][\p{L}\p{M}\p{N}-]*){0,3}$/u.test(
      literal,
    ) ||
    !safeEvidence(literal) ||
    tentative(literal) ||
    unverifiedEffect(literal) ||
    /(?:^|[ -])(?:i|we|you|it|they|your|my|please|yesterday|last|week|tomorrow|today|next|earlier|first|previously|formerly|pehle|kal|कल|पहले|बाद|अगले|आज|unless|except|provided|until|after|instead|probably|either|perhaps|never|none|withdraw|reject|avoid|maybe|rejected|unsure|undecided|can|will|did|has|have|confirmed|successful|success|failed|paid|booked|book|booking|payment|processed|complete|accepted|sent|delivered|scheduled|cancelled|canceled|added|removed|deleted|stopped|finished|approved|ma[i]?ne|agar|lekin|kiya|gaya|diya|hua|हो|गया|किया|मैंने|भेजा|हुआ|दिया|पक्का|पूरा|सफल|भुगतान)(?:[ -]|$)/iu.test(
      canonical(literal),
    ) ||
    literal.length > 80 ||
    literal.normalize("NFKC") !== literal.normalize("NFC") ||
    /(?:^|[ -])(?:is|was|if|no|yes|none|unknown|not|never|only|and|or|but|cancel|stop|pending|removed|withdrawn|sent|done|completed|nahi|nahin|ya|aur|sirf|hai|hatao|mat|nhi|karo|हाँ|नहीं|या|और|है|हटा|रद्द|सिर्फ़?|केवल|अगर|शायद)(?:[ -]|$)/iu.test(
      literal,
    )
  )
    return;
  return literal;
}

// A finite grammar for first-person changes. Bind a single subject and
// predicate, never combine clauses across speakers or messages. For a
// withdrawal, the only value that can be returned is the visible suffix.
export function revisedChoice(
  source: string,
  key: string,
  projected: string,
  validate: (s: string) => boolean,
) {
  if (
    source.length > 320 ||
    source.normalize("NFC") !== source.normalize("NFKC")
  )
    return;
  const text = source.trim().replace(/[.!।]$/u, "");
  const one = (value: string) =>
    /^[\p{L}\p{N}][\p{L}\p{M}\p{N}]*$/u.test(value) && scalar(value);
  function bind(subject: string, value: string, prior?: string) {
    if (canonical(subject) !== key || !one(value)) return;
    if (
      prior !== undefined &&
      (!one(prior) || !transition(prior, value, validate))
    )
      return;
    if (projected !== source && scalar(projected) !== value) return;
    return value;
  }
  // Exclusive replacements with explicit personal ownership.
  const corrected =
    /^(?:i (?:changed|switched|updated) (?:my |the )(.+?) to|my (?:current|final) (?:choice|selection) for (?:the )?(.+?) is) (\S+)$/iu.exec(
      text,
    );
  if (corrected) return bind(corrected[1] ?? corrected[2]!, corrected[3]!);
  const changed =
    /^(?:(?:ab |अब )?(?:maine|मैंने) )?(.+?) (?:badal kar|badalkar|बदलकर|बदल कर) (\S+) (?:kar diya|kar di|कर दिया|कर दी)(?: hai| है)?$/iu.exec(
      text,
    );
  if (changed) return bind(changed[1]!, changed[2]!);
  const current =
    /^(?:(?:maine|मैंने) )?(.+?) (?:maine )?(?:ab|अब) (\S+) (?:final kiya hai|final ki hai|rakha hai|chuna hai|रखा है|रखी है|चुना है|चुनी है|तय किया है)$/iu.exec(
      text,
    );
  if (current) return bind(current[1]!, current[2]!);
  const pair = text.split(
    /(?:[,।.] +)(?:no, |nahi,? |nahin,? |नहीं,? )?(?:scratch that|make that|correction|woh hatao|wo hatao|use hatao|उसे हटाओ|वो हटाओ|फिर बदलकर|सुधार)[, ]+/iu,
  );
  if (pair.length !== 2) return;
  const old = pair[0]!;
  const tail = pair[1]!
    .replace(/^(?:now |ab |अब )/iu, "")
    .replace(/^(?:only|sirf|केवल|सिर्फ़?) /iu, "")
    .replace(/ (?:instead|hai|है|कर दिया|कर दी)$/iu, "");
  const english =
    /^i (?:picked|chose|selected|wanted) (\S+) for (?:the |my )?(.+)$/iu.exec(
      old,
    );
  if (english) return bind(english[2]!, tail, english[1]);
  const predicate = /^(?:my |the )?(.+?) (?:is|was) (\S+)$/iu.exec(old);
  if (predicate) return bind(predicate[1]!, tail, predicate[2]);
  const local =
    /^(?:maine|मैंने) (.+?) (\S+) (?:chuna|socha|rakha|choose kiya|fix kiya|रखा|चुना|चुनी|तय किया)(?: tha| thi| था| थी)?$/iu.exec(
      old,
    );
  if (local) return bind(local[1]!, tail, local[2]);
}
