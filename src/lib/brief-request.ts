// Only a user-authored, complete one-time request can opt in. Re-read the
// source choices on each turn, never from conversation state or an attachment.
export function briefRequest(text: string) {
  const request = text
    .trim()
    .replace(/[.!?]$/, "")
    .toLowerCase()
    .replace(/\s+/g, " ");
  if (
    /^(?:(?:prepare me for|brief me on) my next meeting today|(?:mujhe )?aaj ki (?:agli|next) meeting ka brief(?:ing)? (?:do|dikhao|batao))$/.test(
      request,
    )
  )
    return { gmail: false, calendar: "meeting" } as const;
  const en =
    /^(?:show|give) me today['’]s brief(?:ing)?(?: (with|without) (?:my )?(.+))?$/.exec(
      request,
    );
  const hi =
    /^(?:mujhe )?aaj ka brief(?:ing)?(?: (.+) ke (saa?th|bina))?(?: dikhao| batao)?$/.exec(
      request,
    );
  if (!en && !hi) return;
  const words = en?.[2] ?? hi?.[1];
  const sources = words ? words.split(/ (?:and|aur|&) /) : [];
  if (
    sources.length > 2 ||
    !sources.every((s) => /^(?:gmail|(?:google )?calendar)$/.test(s))
  )
    return;
  const include = en?.[1] === "with" || Boolean(hi?.[2] && hi[2] !== "bina");
  return {
    gmail: include && sources.includes("gmail"),
    calendar: include && sources.some((s) => s.endsWith("calendar")),
  };
}
