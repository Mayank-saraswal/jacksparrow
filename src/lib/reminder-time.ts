import { localParts, wallTime } from "./goal";

const english =
  /^remind me (today|tomorrow)(?: (morning|evening))? at (\d{1,2})(?::(\d{2}))? *(am|pm)?(?: to (.+))?[.!]?$/i;
const hindi =
  /^(?:mujhe )?(aaj|kal)(?: (subah|shaam|sham|raat|dopahar))? (\d{1,2})(?::(\d{2}))? *(am|pm)?(?: baje)? (?:yaad dila(?:na|o| dena)|remind kar(?:na|o| dena))(?: (?:ki )?(.+))?$/i;
const relative =
  /^(?:mujhe )?(\d{1,4}) (minute|minutes|min|ghant[ae]|hours?|din) (?:ke )?baad (?:yaad dila(?:na|o| dena)|remind kar(?:na|o| dena))(?: (?:ki )?(.+))?$/i;

// Only a single person and a complete, affirmative reminder command.
// Normalize into the existing wall-clock parser so DST and invalid times
// have exactly the same behavior as "remind me tomorrow at ...".
export function participantReminder(text: string) {
  const hi =
    /^(aaj|kal) ([\p{L}][\p{L}'’-]{0,39}) ke saath (\d{1,2}(?::\d{2})?(?: *(?:am|pm))?)(?: baje)?(?: confirmed| pakka)? reminder[.!]?$/iu.exec(
      text,
    );
  const en =
    /^(today|tomorrow) at (\d{1,2}(?::\d{2})?(?: *(?:am|pm))?)(?: confirmed)? reminder with ([\p{L}][\p{L}'’-]{0,39})[.!]?$/iu.exec(
      text,
    );
  const first =
    /^reminder with ([\p{L}][\p{L}'’-]{0,39}) (today|tomorrow) at (\d{1,2}(?::\d{2})?(?: *(?:am|pm))?)(?: confirmed)?[.!]?$/iu.exec(
      text,
    );
  if (hi) return hi[1] + " " + hi[3] + " yaad dilana ki " + hi[2] + " ke saath";
  if (en) return "remind me " + en[1] + " at " + en[2] + " to meet " + en[3];
  if (first)
    return "remind me " + first[2] + " at " + first[3] + " to meet " + first[1];
}

export function meridianReply(text: string) {
  if (/^(am|subah)[.!]?$/i.test(text)) return "am";
  if (/^(pm|shaam|sham|raat)[.!]?$/i.test(text)) return "pm";
}

type Result =
  | { goal: string; at: Date }
  | { goal: string; options: { am: string; pm: string } }
  | { question: string };
export function reminderTime(
  text: string,
  timeZone: string,
  now = new Date(),
  calendarDate = now,
): Result | undefined {
  text = participantReminder(text) ?? text;
  const offset = relative.exec(text);
  if (offset) {
    const units = /din/i.test(offset[2]!)
      ? 1440
      : /ghant|hour/i.test(offset[2]!)
        ? 60
        : 1;
    return {
      goal: offset[3] ?? "Your reminder",
      at: new Date(now.getTime() + Number(offset[1]) * units * 60000),
    };
  }
  const parts = english.exec(text) ?? hindi.exec(text);
  if (!parts) return;
  const [, day, period, hm, mm, tag, title] = parts;
  const h = Number(hm),
    m = Number(mm ?? 0);
  const goal = title ?? "Your reminder";
  if (h > 23 || m > 59 || ((period || tag) && (h < 1 || h > 12)))
    return {
      question:
        "Please repeat the reminder with a valid time, such as 5:30 PM.",
    };
  // "Kal raat 12" can mean the beginning or the end of tomorrow.
  // Ask for a day boundary instead of silently choosing noon or midnight.
  if (period && /^raat$/i.test(period) && (h === 12 || h < 5))
    return {
      question:
        "Which date did you mean after midnight? Please repeat the reminder with today or tomorrow and the exact AM time.",
    };
  const inferred = period
    ? /subah|morning/i.test(period)
      ? "am"
      : "pm"
    : undefined;
  if (tag && inferred && tag.toLowerCase() !== inferred)
    return {
      question:
        "The time and part of day conflict. What exact time should I use?",
    };
  const meridian = tag?.toLowerCase() ?? inferred;
  const p = localParts(calendarDate, timeZone);
  const next = /kal|tomorrow/i.test(day!) ? 1 : 0;
  function convert(hour: number) {
    const wall = new Date(Date.UTC(p.year, p.month - 1, p.day + next, hour, m));
    const instant = wallTime(wall, timeZone);
    function matches(candidate: Date) {
      const a = localParts(candidate, timeZone);
      return (
        Date.UTC(a.year, a.month - 1, a.day, a.hour, a.minute) ===
        wall.getTime()
      );
    }
    // Don't silently move nonexistent or repeated wall times across DST.
    if (
      !matches(instant) ||
      [-120, -60, -30, 30, 60, 120].some((delta) =>
        matches(new Date(instant.getTime() + delta * 60000)),
      )
    )
      return;
    return instant;
  }
  const invalid = {
    question:
      "That time is skipped or repeated by a clock change. Could you give a different local time?",
  };
  if (!meridian && h >= 1 && h <= 12 && !hm!.startsWith("0")) {
    const am = convert(h % 12),
      pm = convert((h % 12) + 12);
    if (!am || !pm) return invalid;
    if (pm <= now)
      return {
        question: "That time has passed. What future time should I use?",
      };
    return { goal, options: { am: am.toISOString(), pm: pm.toISOString() } };
  }
  const at = convert(meridian ? (h % 12) + (meridian === "pm" ? 12 : 0) : h);
  return at ? { at, goal } : invalid;
}
