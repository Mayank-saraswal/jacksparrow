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

// This is an account-wide read. A reference to "that reminder" stays
// bound to the previous server reply instead.
export function nextReminderRequest(text: string) {
  const q = text
    .trim()
    .toLowerCase()
    .replace(/[?.!]$/, "")
    .replace(/[ \t]+/g, " ");
  if (
    /^(?:when(?:'s|’s| is)|what(?:'s|’s| is| time is)|(?:please )?show me) my next reminder$/.test(
      q,
    )
  )
    return { hinglish: false };
  if (
    /^(?:mera )?(?:next|agla) reminder (?:kab (?:hai|aayega|ayega)|kya hai|kitne baje hai|dikhao|batao)$/.test(
      q,
    )
  )
    return { hinglish: true };
}

// "Kal" means tomorrow here. Explicitly missed reminders go to recapRequest.
export function tomorrowReminderRequest(text: string) {
  const q = text
    .trim()
    .toLowerCase()
    .replace(/[?.!]$/, "")
    .replace(/[ \t]+/g, " ");
  if (
    /^(?:what|which) reminders (?:do i have|have i got|are scheduled) (?:for )?tomorrow$/.test(
      q,
    ) ||
    /^(?:please )?(?:show|list)(?: me)? (?:my )?(?:reminders (?:for )?tomorrow|tomorrow['’]s reminders)$/.test(
      q,
    )
  )
    return { hinglish: false };
  if (
    /^(?:kal (?:mere )?|mere kal |kal ke )(?:kaun(?:[- ]kaun)? ?se |kya kya )?reminders? (?:hai|hain|hen|aayenge)$/.test(
      q,
    ) ||
    /^(?:mere )?kal ke (?:mere )?reminders? (?:dikhao|batao)$/.test(q)
  )
    return { hinglish: true };
}
