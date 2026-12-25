// Keep both endpoints inside the full, anchored intent. Validate clock values
// separately so ambiguous hours can be clarified before any connector call.
const clock = String.raw`\d{1,2}(?::\d{1,2})?(?: ?[ap]m)?`;

function normalizeFollowUp(text: string) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[.!?]$/, "")
    .replace(/[ \t]+/g, " ");
}

export type CalendarSelection = {
  hinglish: boolean;
  index?: 0 | 1;
  replyOnly?: true;
  replacementOnly?: true;
};

function slotIndex(ordinal: string) {
  return /^(?:first|1st|1|pehla|pahla)$/.test(ordinal) ? 0 : 1;
}

// Only a server question can decide whether an ordinal means check or hold.
// Leave bare numbers available for other numbered lists.
export function calendarChoiceReply(
  text: string,
): CalendarSelection | undefined {
  if (text.trim().endsWith("?")) return;
  const value = normalizeFollowUp(text);
  const en = /^(?:the )?(first|second|1st|2nd)(?: one| slot| option)?$/.exec(
    value,
  );
  const hi = /^(pehla|pahla|dusra|doosra)(?: wala| slot| option)?$/.exec(value);
  const ordinal = (en ?? hi)?.[1];
  if (ordinal)
    return { index: slotIndex(ordinal), hinglish: !!hi, replyOnly: true };
}

// Only a direct request for a displayed slot can start a draft.
// A positive answer, an approval command or a guest list is not a hold.
export function calendarHoldRequest(
  text: string,
): CalendarSelection | undefined {
  if (text.trim().endsWith("?")) return;
  const value = normalizeFollowUp(text);
  const en =
    /^(?:please )?(?:book|hold|reserve) (?:the )?(?:(first|second|1st|2nd) (?:slot|option|one)|(?:slot|option) ([12]))(?: for me)?$/.exec(
      value,
    );
  const hi =
    /^(?:mere liye )?(pehla|pahla|dusra|doosra|first|second) (?:wala(?: slot)?|slot|option)(?: ko)? (?:book|hold|reserve) (?:karo|kar do|kardo|kr do)$/.exec(
      value,
    );
  const ordinal = en?.[1] ?? en?.[2] ?? hi?.[1];
  if (ordinal) return { index: slotIndex(ordinal), hinglish: !!hi };

  const english =
    /^(?:please )?(?:book|hold|reserve) (?:(?:this|that)(?: replacement)?|the replacement) slot(?: for me)?$/.test(
      value,
    );
  const hinglish =
    /^(?:mere liye )?(?:ye|yeh|is|iss|wo|woh|us) (?:naya |replacement )?slot(?: ko)? (?:book|hold|reserve) (?:karo|kar do|kardo|kr do)$/.test(
      value,
    );
  if (english || hinglish)
    return /\b(?:replacement|naya)\b/.test(value)
      ? { hinglish, replacementOnly: true }
      : { hinglish };
}

export type CalendarReplacement = {
  hinglish: boolean;
  direction?: "earlier" | "later";
  cutoff?: { side: "before" | "after"; time: string };
  range?: { from: string; to: string };
};

const englishCutoff = new RegExp(
  "^(?:please )?(?:find|show|suggest) (?:me )?(?:another|a replacement|a) (?:free )?slot (before|after) (" +
    clock +
    ")$",
);
const hindiCutoff = new RegExp(
  "^(" +
    clock +
    ")(?: baje)? (ke baad|se pehle|se pahle) (?:(?:koi|ek) (?:aur )?)?(?:free )?slot (?:batao|dikhao|dhundo)$",
);

// A clock alone can answer a server-issued time question. Bare numbers
// remain available to other follow-ups, including numbered selections.
const cutoffAnswer = /^(?:\d{1,2}(?::\d{2})? ?[ap]m|\d{2}:\d{2}|[ap]m)$/;
export function calendarCutoffReply(text: string) {
  const value = normalizeFollowUp(text);
  if (cutoffAnswer.test(value)) return { clockReply: value };
}

export function calendarReplacementRequest(
  text: string,
): CalendarReplacement | undefined {
  const value = normalizeFollowUp(text);
  const en = englishCutoff.exec(value);
  if (en)
    return {
      hinglish: false,
      cutoff: { side: en[1] === "before" ? "before" : "after", time: en[2]! },
    };
  const hi = hindiCutoff.exec(value);
  if (hi)
    return {
      hinglish: true,
      cutoff: { side: hi[2] === "ke baad" ? "after" : "before", time: hi[1]! },
    };
  // Keep the same range syntax for a full request and a short reply.
  const englishRange =
    /^(?:please )?(?:find|show|suggest) (?:me )?(?:another|a replacement|a) (?:free )?slot (.+)$/.exec(
      value,
    );
  const hindiRange =
    /^(.+?) (?:(?:koi|ek) (?:aur )?)?(?:free )?slot (?:batao|dikhao|dhundo)$/.exec(
      value,
    );
  const times = englishRange?.[1] ?? hindiRange?.[1];
  if (times) {
    const range = calendarRangeReply(times);
    if (range) return { hinglish: !!hindiRange, range };
  }
  const english =
    /^(?:please )?(?:find|show|suggest) (?:me )?(?:another|a replacement|a later|an earlier) (?:free )?slot(?: in the same window)?$/.test(
      value,
    );
  const hinglish =
    /^(?:(?:iske|uske|isse|usse) (?:baad|pehle|pahle)(?: ka| wala| koi)?|(?:koi|ek) (?:aur|later|earlier)) (?:free )?slot (?:batao|dikhao|dhundo)$/.test(
      value,
    );
  if (!english && !hinglish) return;
  if (/\b(?:later|baad)\b/.test(value)) return { hinglish, direction: "later" };
  if (/\b(?:earlier|pehle|pahle)\b/.test(value))
    return { hinglish, direction: "earlier" };
  return { hinglish };
}

// “This slot” has no implied position. The server must resolve it against
// the preceding offer or ask for a choice before touching the calendar.
export function calendarOptionRequest(text: string) {
  const value = normalizeFollowUp(text);
  if (
    /^is (?:the|this|that) (?:replacement|new) (?:slot|time) still (?:free|available)$/.test(
      value,
    )
  )
    return { index: undefined, hinglish: false, replacementOnly: true };
  if (
    /^(?:kya )?(?:(?:ye|yeh|wo|woh) )?(?:naya|replacement) (?:slot|time) abhi bhi (?:free|available) hai$/.test(
      value,
    )
  )
    return { index: undefined, hinglish: true, replacementOnly: true };
  if (/^is (?:this|that) (?:slot|time) still (?:free|available)$/.test(value))
    return { index: undefined, hinglish: false };
  if (
    /^(?:kya )?(?:ye|yeh|wo|woh) (?:wala )?(?:slot|time) abhi bhi (?:free|available) hai$/.test(
      value,
    )
  )
    return { index: undefined, hinglish: true };
  const english =
    /^is (?:(?:the|my) )?(first|second|1st|2nd) (?:one|slot|option) still (?:free|available)$/.exec(
      value,
    );
  const hi =
    /^(?:kya )?(pehla|pahla|dusra|doosra|first|second) (?:slot|option|wala) abhi bhi (?:free|available) hai$/.exec(
      value,
    );
  const ordinal = (english ?? hi)?.[1];
  if (ordinal)
    return {
      index: slotIndex(ordinal),
      hinglish: !!hi,
    };
}

const replyRanges = [
  new RegExp("^between (" + clock + ") and (" + clock + ")$"),
  new RegExp("^(?:from )?(" + clock + ") to (" + clock + ")$"),
  new RegExp("^(" + clock + ") se (" + clock + ")(?: tak| ke beech)?$"),
  new RegExp("^(" + clock + ") ?[–—-] ?(" + clock + ")$"),
];

// Syntax alone never grants a read. Keep arithmetic like "9-5" out of chat
// continuations and leave endpoint validation to the calendar window parser.
export function calendarRangeReply(text: string) {
  const value = normalizeFollowUp(text);
  if (/^\d+ ?[–—-] ?\d+$/.test(value)) return;
  for (const pattern of replyRanges) {
    const match = pattern.exec(value);
    if (match) return { from: match[1]!, to: match[2]! };
  }
}

const between = `(?: between (?<from>${clock}) and (?<to>${clock}))?$`;
const englishDay =
  "(?:(?<day>today|tomorrow)|(?<workday>(?:on )?(?:my |the )?next (?:working day|workday)))";
function findSlots(count: string, noun: string) {
  return new RegExp(
    String.raw`^find (?:me )?${count} (?<minutes>\d{1,4})[- ](?:minute|min) (?:free )?${noun} (?:on|in) my (?:google )?calendar ` +
      englishDay +
      between,
  );
}
const findSlot = findSlots("a", "slot");
const findPair = findSlots("(?<pair>two|2)", "slots");
const whenFree = new RegExp(
  String.raw`^when am i free for (?<minutes>\d{1,4}) (?:minutes?|mins?) ` +
    englishDay +
    " on my (?:google )?calendar" +
    between,
);
const hindiSlot = new RegExp(
  "^(?:(?<day>aaj|kal)|(?<workday>(?:agle|next) (?:working day|workday)(?: pe| par)?|agle kaam ke din)) " +
    "(?:mere )?(?:google )?calendar (?:mein|me|pe|par) " +
    `(?:(?<from>${clock}) se (?<to>${clock}) (?:ke beech|tak) )?` +
    String.raw`(?<minutes>\d{1,4}) (?:minutes?|mins?) (?:kab free (?:hai|hain|hoon|hu|rahunga|rahungi)|(?:ka free slot|ke (?<pair>do|2) (?:free )?slots?) (?:ba?tao|dikhao))$`,
);

export const watchBriefPrefix = "Watch updates · ";
export type BriefWatches = {
  jobs: boolean;
  releases: boolean;
  hinglish: boolean;
};

// Only a user-authored, complete one-time request can opt in. Re-read the
// source choices on each turn, never from conversation state or an attachment.
export function briefRequest(text: string) {
  const request = text
    .trim()
    .replace(/[.!?]$/, "")
    .toLowerCase()
    .replace(/\s+/g, " ");
  const english =
    findSlot.exec(request) ?? findPair.exec(request) ?? whenFree.exec(request);
  const slot = (english ?? hindiSlot.exec(request))?.groups;
  if (slot)
    return {
      calendar: "availability",
      minutes: Number(slot.minutes),
      pair: !!slot.pair,
      hinglish: !english,
      nextWorkingDay: !!slot.workday,
      tomorrow: slot.day === "tomorrow" || slot.day === "kal",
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
  // schedule. Only accept this alternative with a one-time local choice.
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
  // Expand "job and release updates" only when the second noun completes
  // the phrase. A bare "job" is not permission to read saved watches.
  const sources = words
    ? words
        .replace(
          /\bjob (?:and|aur|&) (?=(?:github )?release updates?\b)/g,
          "job updates and ",
        )
        .split(/ (?:and|aur|&) /)
    : [];
  const jobs = sources.filter((s) =>
    /^(?:unread )?job (?:watch )?updates?$/.test(s),
  );
  const releases = sources.filter((s) =>
    /^(?:unread )?(?:(?:github )?release (?:watch )?updates?|github releases)$/.test(
      s,
    ),
  );
  const renewals = sources.filter((s) =>
    /^(?:(?:this week['’]s|weekly|iss? (?:hafte|week) (?:ke|ka)) )?(?:subscription )?(?:renewals|renewal total)(?: this week)?$/.test(
      s,
    ),
  );
  const local = jobs.length + releases.length + renewals.length;
  const connectors = sources.filter((s) =>
    /^(?:gmail|(?:google )?calendar)$/.test(s),
  );
  if (
    (morning && !local) ||
    jobs.length > 1 ||
    releases.length > 1 ||
    renewals.length > 1 ||
    (local && /[\r\n]/.test(text.trim())) ||
    connectors.length > 2 ||
    sources.length !== connectors.length + local
  )
    return;
  const include = en?.[1] === "with" || Boolean(hi?.[2] && hi[2] !== "bina");
  return {
    ...(include && (jobs.length || releases.length)
      ? {
          watches: {
            jobs: Boolean(jobs.length),
            releases: Boolean(releases.length),
            hinglish: Boolean(hi),
          },
        }
      : {}),
    ...(renewals.length
      ? { renewals: { include, hinglish: Boolean(hi) } }
      : {}),
    gmail: include && sources.includes("gmail"),
    calendar: include && sources.some((s) => s.endsWith("calendar")),
  };
}
