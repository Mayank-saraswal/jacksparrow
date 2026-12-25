import { clockMinutes } from "./calendar-slot";

export type QuietRequest = { hinglish: boolean } & (
  | { action: "show" | "off" | "clarify" }
  | { action: "set"; start: number; end: number }
  | { action: "summary"; enabled: boolean }
  | { action: "details"; morning: boolean }
);

const time = String.raw`(\d{1,2}(?::\d{1,2})?(?: ?[ap]m)?)`;
const english = new RegExp(`^set (?:my )?quiet hours from ${time} to ${time}$`);
const hindi = new RegExp(
  `^(?:mere )?quiet hours ${time} se ${time} tak set (?:karo|kro)$`,
);

// These short phrases are ambiguous outside the immediately preceding page.
export function summaryMoreRequest(text: string) {
  const q = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]$/, "")
    .replace(/\s+/g, " ");
  if (/^(?:show (?:me )?more|next page|show (?:me )?the rest)$/.test(q))
    return { action: "details", morning: false, hinglish: false } as const;
  if (/^(?:aur|baaki|baki)(?: bhi)? dikhao$/.test(q))
    return { action: "details", morning: false, hinglish: true } as const;
}

// A complete personal request is the only input to the setting.
// Bare hours are ambiguous. Never infer them from the current time.
export function quietRequest(text: string): QuietRequest | undefined {
  const q = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]$/, "")
    .replace(/\s+/g, " ");
  if (
    /^(?:show (?:me )?(?:(?:the )?details (?:of|from) )?|what (?:was|is) in |what['’]s in )(?:my |the )?(?:latest|last) quiet[- ]hours summary$/.test(
      q,
    )
  )
    return { action: "details", morning: false, hinglish: false };
  if (
    /^(?:meri )?(?:(?:latest|last) )?quiet hours summary (?:ki details )?(?:dikhao|batao)$/.test(
      q,
    )
  )
    return { action: "details", morning: false, hinglish: true };
  if (
    /^subah wali (?:quiet hours )?summary ki details (?:dikhao|batao)$/.test(q)
  )
    return { action: "details", morning: true, hinglish: true };
  const summary =
    /^(turn on|enable|turn off|disable) (?:my )?quiet hours summary$/.exec(q);
  if (summary)
    return {
      action: "summary",
      enabled: summary[1] === "turn on" || summary[1] === "enable",
      hinglish: false,
    };
  const summaryHi =
    /^(?:mere )?quiet hours (?:ki )?summary (chalu|on|band|off) (?:karo|kro)$/.exec(
      q,
    );
  if (summaryHi)
    return {
      action: "summary",
      enabled: summaryHi[1] === "chalu" || summaryHi[1] === "on",
      hinglish: true,
    };
  if (/^(?:show (?:me )?my quiet hours|what are my quiet hours)$/.test(q))
    return { action: "show", hinglish: false };
  if (/^(?:mere )?quiet hours (?:batao|dikhao|kya hain?)$/.test(q))
    return { action: "show", hinglish: true };
  if (/^(?:disable|turn off) (?:my )?quiet hours$/.test(q))
    return { action: "off", hinglish: false };
  if (/^(?:mere )?quiet hours band (?:karo|kro)$/.test(q))
    return { action: "off", hinglish: true };
  const hi = hindi.exec(q);
  const pair = hi ?? english.exec(q);
  if (!pair) return;
  const start = clockMinutes(pair[1]!);
  const end = clockMinutes(pair[2]!);
  const hinglish = Boolean(hi);
  if (start === undefined || end === undefined || start === end)
    return { action: "clarify", hinglish };
  return { action: "set", start, end, hinglish };
}
