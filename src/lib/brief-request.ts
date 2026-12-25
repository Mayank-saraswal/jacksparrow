// Keep both endpoints inside the full, anchored intent. Validate clock values
// separately so ambiguous hours can be clarified before any connector call.
const clock = String.raw`\d{1,2}(?::\d{1,2})?(?: ?[ap]m)?`;
const between = `(?: between (?<from>${clock}) and (?<to>${clock}))?$`;
const findSlot = new RegExp(
  String.raw`^find (?:me )?a (?<minutes>\d{1,4})[- ](?:minute|min) (?:free )?slot (?:on|in) my (?:google )?calendar today` +
    between,
);
const whenFree = new RegExp(
  String.raw`^when am i free for (?<minutes>\d{1,4}) (?:minutes?|mins?) today on my (?:google )?calendar` +
    between,
);
const aajSlot = new RegExp(
  `^aaj (?:mere )?(?:google )?calendar (?:mein|me|pe|par) ` +
    `(?:(?<from>${clock}) se (?<to>${clock}) (?:ke beech|tak) )?` +
    String.raw`(?<minutes>\d{1,4}) (?:minutes?|mins?) (?:kab free (?:hai|hain|hoon|hu)|ka free slot (?:batao|dikhao))$`,
);

// Only a user-authored, complete one-time request can opt in. Re-read the
// source choices on each turn, never from conversation state or an attachment.
export function briefRequest(text: string) {
  const request = text
    .trim()
    .replace(/[.!?]$/, "")
    .toLowerCase()
    .replace(/\s+/g, " ");
  const slot = (
    findSlot.exec(request) ??
    whenFree.exec(request) ??
    aajSlot.exec(request)
  )?.groups;
  if (slot)
    return {
      calendar: "availability",
      minutes: Number(slot.minutes),
      hinglish: request.startsWith("aaj "),
      hours:
        slot.from && slot.to ? { from: slot.from, to: slot.to } : undefined,
      gmail: false,
    } as const;
  const meeting =
    /^(?:prepare me for|brief me on) my next meeting today(?: (with|without) (?:my )?gmail)?$/.exec(
      request,
    ) ??
    /^(?:mujhe )?aaj ki (?:agli|next) meeting ka brief(?:ing)?(?: gmail ke (saa?th|bina))? (?:do|dikhao|batao)$/.exec(
      request,
    );
  if (meeting)
    return {
      gmail: ["with", "sath", "saath"].includes(meeting[1] ?? ""),
      calendar: "meeting",
    } as const;
  // A bare "give me my morning brief" already enables a recurring
  // schedule. Only accept this alternative for a one-time renewal choice.
  const morning =
    /^(?:(?:show|give) me (?:my )?|show my )morning brief(?:ing)? (with|without) (?:my )?(.+)$/.exec(
      request,
    );
  const en =
    morning ??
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
  const renewals = sources.filter((s) =>
    /^(?:(?:this week['’]s|weekly|iss? (?:hafte|week) (?:ke|ka)) )?(?:subscription )?(?:renewals|renewal total)(?: this week)?$/.test(
      s,
    ),
  );
  if (
    (morning && !renewals.length) ||
    renewals.length > 1 ||
    (renewals.length && /[\r\n]/.test(text.trim())) ||
    sources.length > 2 + renewals.length ||
    !sources.every(
      (s) => s === renewals[0] || /^(?:gmail|(?:google )?calendar)$/.test(s),
    )
  )
    return;
  const include = en?.[1] === "with" || Boolean(hi?.[2] && hi[2] !== "bina");
  return {
    ...(renewals.length
      ? { renewals: { include, hinglish: Boolean(hi) } }
      : {}),
    gmail: include && sources.includes("gmail"),
    calendar: include && sources.some((s) => s.endsWith("calendar")),
  };
}
