import { z } from "zod";
import { omitMemory } from "@/server/agent/recall";

const day = z.iso.date();
export const canonical = (s: string) =>
  s.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
export function subject(text: string) {
  return (
    /^(.{2,90}?)(?:\s+(?:is|are|was|will be|mein|hai)\s+|\s*[:=]\s*)\S/
      .exec(canonical(text))?.[1]
      ?.replace(/^(my|the) /, "") ?? null
  );
}
export const tentative = (text: string) =>
  /(?:\b(?:maybe|perhaps|possibly|unsure|might|probably|i guess|i think|shayad|shaayad|lagta hai|not sure|uncertain|ho sakta hai)\b|शायद|[?])/iu.test(
    text,
  );
export function usableDay(s: string) {
  return (
    !!day.safeParse(s).success &&
    s >= "0001-01-01" &&
    s <= new Date().toISOString().slice(0, 10)
  );
}
// Dates apply only to explicit decisions. No interpretation of relative
// local dates, ambiguous numeric dates or provider timestamps.
export function temporalSave(raw: string) {
  const dated =
    /^(?:as of (\d{4}-\d{2}-\d{2})|(\d{4}-\d{2}-\d{2}) se)[,:]? (.+)$/i.exec(
      raw,
    );
  const correction =
    /^(?:correction|correct|sudhar|sahi karo)\s*:\s*(.+)$/i.exec(raw);
  const transient =
    /^(?:for (\d{1,3}) days?|(\d{1,3}) din ke liye)[,:]? (.+)$/i.exec(raw);
  const value = dated?.[3] ?? correction?.[1] ?? transient?.[3] ?? raw;
  const from = dated?.[1] ?? dated?.[2];
  const days = transient ? Number(transient[1] ?? transient[2]) : undefined;
  if (
    (from && !usableDay(from)) ||
    (days !== undefined && (days < 1 || days > 365)) ||
    ((from || correction) && !subject(value)) ||
    tentative(value) ||
    /^(?:as of |\d{4}-\d{2}-\d{2} se |correction\b|for \d+ days?|\d+ din ke liye)/i.test(
      value,
    )
  )
    return;
  return { from, days, value, correction: !!correction };
}
export type Point = { topic: string; on?: string; invalid?: boolean };
export function point(text: string): Point | undefined {
  if (omitMemory.test(text) || text.length > 220) return;
  // Require an explicit date for historical saved decisions. Relative
  // language must not silently fall back to the present value.
  if (
    /^what (?:was|were) (?:my |our |the )?(?:previous|old|earlier) (?:saved |decision )/iu.test(
      text,
    ) ||
    /^what was (?:my |the )?saved .+ (?:last (?:month|year|week)|yesterday)[?.!]?$/iu.test(
      text,
    ) ||
    /^.+ ka (?:pehle ka|purana) (?:faisla|decision) kya tha[?.!]?$/iu.test(text)
  )
    return { topic: "", invalid: true };
  // Normalize only the date, never numeric subject identifiers. Constrain
  // this to decision/attribute questions, not calendar or action requests.
  const hindi = canonical(text);
  // Only a generic label or decision refers to the base subject. An
  // attribute like colour must never drop out of the exact lookup key.
  const leadingDate =
    /^([0-9०-९][0-9०-९./-]{2,15}) को (.{2,90}?) (?:का|की|के) (?:(?:कौन[ -]स[ाीे] )?(?:नाम|फ़?ैसला|निर्णय|चयन) (?:क्या |कौन[ -]स[ाीे] )?(?:था|थे|थी|है|हैं))[।!?]?$/u.exec(
      hindi,
    );
  const trailingDate =
    /^(.{2,90}?) ([0-9०-९][0-9०-९./-]{2,15}) को क्या (?:था|थी|थे|है|हैं)[।!?]?$/u.exec(
      hindi,
    );
  // In an attribute question the last noun belongs to the subject.
  // Never fuzzy-match a different saved attribute or a sibling project.
  const property =
    /^([0-9०-९][0-9०-९./-]{2,15}) को ([\p{L}\p{M}0-9०-९ -]{2,65}?) (?:का|की|के) (?:कौन[ -]स[ाीे] )?([\p{L}\p{M}]{2,22}) (?:क्या |कौन[ -]स[ाीे] )?(?:था|थे|थी|है|हैं)[।!?]?$/u.exec(
      hindi,
    ) ??
    /^([0-9०-९][0-9०-९./-]{2,15}) ko ([\p{L}\p{M}0-9०-९ -]{2,65}?) (?:ka|ki|ke) (?:saved )?([\p{L}\p{M}]{2,22}) kya (?:tha|thi|the|hai)[?!.]?$/u.exec(
      hindi,
    );
  const date = leadingDate?.[1] ?? trailingDate?.[2] ?? property?.[1];
  const named =
    leadingDate?.[2] ??
    trailingDate?.[1] ??
    (property && property[2] + " " + property[3]);
  if (date && named) {
    const on = date.replace(/[०-९]/gu, (d) => String(d.charCodeAt(0) - 0x966));
    return { topic: named, on, invalid: !usableDay(on) };
  }
  const dated =
    /^what (?:was|were|is) (.{2,90}?) (?:as of|on) (\S+?)[?.!]?$/iu.exec(text);
  const hi =
    /^(.{2,90}?) (\d[\d/.-]*) ko kya (?:tha|thi|the|hai)[?.!]?$/iu.exec(text);
  const current =
    /^what is (?:the )?current (?:saved |decision for )(.{2,90}?)[?.!]?$/iu.exec(
      text,
    ) ?? /^(.{2,90}?) ka saved faisla ab kya hai[?.!]?$/iu.exec(text);
  const m = dated ?? hi ?? current;
  if (!m) return;
  const on = m[2];
  // Leave ordinary current events and connector queries to the main router.
  if (dated && !/^\d[\d/.-]*$/.test(on!)) return;
  return {
    topic: canonical(m[1]!)
      .replace(/^(my|the) /, "")
      .replace(/^saved /, ""),
    on,
    invalid: !!on && !usableDay(on),
  };
}
export function cite(
  p: Point,
  rows: { text: string; validFrom?: string | null; sourceAt: Date }[],
) {
  if (p.invalid)
    return "Please use a valid past or current date in YYYY-MM-DD format.";
  const row = rows[0];
  if (rows.length !== 1 || !row)
    return (
      "I couldn’t verify one saved decision" +
      (p.on ? " for " + p.on : "") +
      ". Which exact subject or source should I use?"
    );
  return (
    row.text +
    "\n\nSaved " +
    row.sourceAt.toISOString().slice(0, 10) +
    (row.validFrom ? " · effective " + row.validFrom : "") +
    (p.on ? " · as of " + p.on : "") +
    "."
  );
}
