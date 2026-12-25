// Match a whole question. A request to check a receipt, approve or resend a
// draft must never be interpreted as asking for the scheduled review queue.
export type AttentionRequest = { mailOnly: boolean; hinglish: boolean };

export function attentionRequest(text: string): AttentionRequest | undefined {
  const question = text
    .trim()
    .replace(/[.!?]$/, "")
    .toLowerCase()
    .replace(/\s+/g, " ");
  if (
    /^(?:what(?:'s| is|’s) pending|what needs my attention|show (?:my )?pending tasks)$/.test(
      question,
    )
  )
    return { mailOnly: false, hinglish: false };
  if (/^(?:kya pending hai|mere pending kaam(?: batao)?)$/.test(question))
    return { mailOnly: false, hinglish: true };

  if (
    /^(?:which|how many) (?:(?:of )?my )?(?:scheduled (?:e?mails|sends)|sends) (?:still )?need (?:my attention|(?:my )?review)$/.test(
      question,
    ) ||
    /^show (?:me )?(?:my )?(?:unreviewed scheduled e?mails|scheduled e?mails (?:that )?(?:still )?need review)$/.test(
      question,
    )
  )
    return { mailOnly: true, hinglish: false };
  if (
    /^(?:mere )?(?:kaun ?se|kitne) (?:scheduled (?:e?mails?|sends)|sends) (?:abhi )?(?:ka review baa?ki hai|review karne hain?|review ke liye pending hain?)$/.test(
      question,
    ) ||
    /^(?:mere )?scheduled e?mails? (?:me|mein) se (?:kaun ?se|kitne) (?:abhi )?review karne hain?$/.test(
      question,
    )
  )
    return { mailOnly: true, hinglish: true };
}
