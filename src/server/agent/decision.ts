import "server-only";
import { safeEvidence } from "@/server/memory/records";
import { unverifiedEffect } from "./routing";
import { canonical, tentative } from "@/server/memory/time";

// A direct answer must be a literal scalar from one corrected user row.
// An exact question and an exact subject are both required. A subject cue
// from lexical search alone is never authority to fill a value.
export function askedProperty(query: string) {
  if (query.length > 140 || !safeEvidence(query)) return;
  const q = canonical(query).replace(/[?।]$/u, "");
  const key =
    /^(?:which|what) (?:is |was )?(?:the )?(.+?) (?:was chosen|is final|did (?:i|we) (?:choose|pick|select)|is confirmed)$/u.exec(
      q,
    )?.[1] ??
    /^what (?:is|was) (?:the )?(?:final |current )?(.+)$/u.exec(q)?.[1] ??
    /^(?:ab |अब )?(.+? (?:ka|ki|ke|का|की|के) .+?) (?:(?:ab |final )?(?:kya|kaunsa|kaun sa|kaunsi)(?: hai| tha| thi| hua| chuna)?|(?:अब |अंतिम )?(?:क्या|कौन[ -]?सा|कौन[ -]?सी)(?: है| था| थी| हुआ| चुना)?)$/u.exec(
      q,
    )?.[1];
  if (
    !key ||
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
