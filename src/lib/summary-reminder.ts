// A whole, explicit request is required. An ambiguous reference or duration
// gets a clarification instead of creating a reminder with a guessed label.
const english =
  /^remind me about (?:the )?(first|second|third|fourth|fifth|sixth|seventh|last|this|that|\d+)(?: one| item| reminder)?(?: in (an?|one|\d+) (minutes?|hours?))?$/;
const hinglish =
  /^(?:mujhe )?(pehle|dusre|doosre|teesre|chauthe|paanchve|chhathe|is|us|\d+) wa(?:le|li) (?:ki |ka )?(?:(ek|\d+) (minutes?|ghant[ae]) baad )?yaad dila(?:na|o| dena)$/;
const ordinals = [
  ["first", "pehle"],
  ["second", "dusre", "doosre"],
  ["third", "teesre"],
  ["fourth", "chauthe"],
  ["fifth", "paanchve"],
  ["sixth", "chhathe"],
];

export function summaryReminderRequest(text: string) {
  const q = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]$/, "")
    .replace(/\s+/g, " ");
  const hi = hinglish.exec(q);
  const match = hi ?? english.exec(q);
  if (!match) return;
  const [, position = "", amount, unit] = match;
  const index = /^\d+$/.test(position)
    ? Number(position) - 1
    : ordinals.findIndex((names) => names.includes(position));
  const count = amount && /^(?:ek|one|an?)$/.test(amount) ? 1 : Number(amount);
  const minutes = count * (/^(?:hour|ghant)/.test(unit ?? "") ? 60 : 1);
  return {
    hinglish: Boolean(hi),
    index: index >= 0 && index < ordinals.length ? index : undefined,
    minutes: minutes >= 1 && minutes <= 1440 ? minutes : undefined,
  };
}

export type SummaryReminder = NonNullable<
  ReturnType<typeof summaryReminderRequest>
>;
