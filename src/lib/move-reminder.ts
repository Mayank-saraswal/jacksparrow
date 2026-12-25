import { reminderTime } from "./reminder-time";

// Match the whole command. Explicit dates use the reminder's time zone.
// A change to just the clock keeps the date the user already confirmed.
const english =
  /^(?:move|reschedule) (?:that|this) reminder (?:to|for) (?:(today|tomorrow) (?:at )?)?(\d{1,2}(?::\d{2})? *(?:am|pm)?)$/;
const hindi =
  /^(?:wahi|usi|us|is) reminder (?:ko )?(?:(aaj|kal) )?((?:(?:subah|shaam|sham|raat|dopahar) )?\d{1,2}(?::\d{2})? *(?:am|pm)?)(?: baje)?(?: pe| par)? (?:kar do|kardo|kr do|kro)$/;

export function moveRequest(text: string) {
  const q = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]$/, "")
    .replace(/\s+/g, " ");
  const hi = hindi.exec(q);
  const match = hi ?? english.exec(q);
  if (!match) return;
  const [, date, clock] = match;
  return {
    action: "move" as const,
    hinglish: Boolean(hi),
    time: hi
      ? (date ?? "aaj") + " " + clock + " yaad dilana"
      : "remind me " + (date ?? "today") + " at " + clock,
    keepDate: !date,
  };
}

export type MoveRequest = NonNullable<ReturnType<typeof moveRequest>>;

export function moveTime(
  request: MoveRequest,
  wakeAt: Date,
  timeZone: string,
  now = new Date(),
) {
  return reminderTime(
    request.time,
    timeZone,
    now,
    request.keepDate ? wakeAt : now,
  );
}
