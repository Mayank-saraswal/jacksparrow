// Match a whole question about a single prior reminder. Never parse a
// quoted instruction, an open-ended list, or a second requested action.
export function reminderStatusRequest(text: string) {
  const q = text
    .trim()
    .toLowerCase()
    .replace(/[?.]$/, "")
    .replace(/[ \t]+/g, " ");
  if (
    /^(?:is (?:this|that) reminder (?:still )?(?:active|scheduled|on)|what(?:'s|’s| is) the status of (?:this|that) reminder|did (?:this|that) reminder go off)$/.test(
      q,
    ) ||
    /^when (?:will (?:this|that) reminder (?:go off|run) (?:next|again)|is (?:this|that) reminder (?:due next|scheduled next))$/.test(
      q,
    )
  )
    return { action: "status", hinglish: false } as const;
  if (
    /^(?:kya )?(?:wahi|wo|woh|ye|yeh) reminder (?:abhi bhi )?(?:active|scheduled|on) hai(?: kya)?$/.test(
      q,
    ) ||
    /^(?:wahi|wo|woh|ye|yeh) reminder (?:agli baar|agli bar|next) kab (?:hai|aayega|ayega)$/.test(
      q,
    ) ||
    /^(?:us|is|uss|isi) reminder ka status kya hai$/.test(q)
  )
    return { action: "status", hinglish: true } as const;
}

export type ReminderStatusRequest = NonNullable<
  ReturnType<typeof reminderStatusRequest>
>;

export const reminderStatusPrefix = "Reminder status · ";
