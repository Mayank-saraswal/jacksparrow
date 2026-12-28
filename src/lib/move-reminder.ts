import { reminderTime } from "./reminder-time";

// Match the whole command. Explicit dates use the reminder's time zone.
// A change to just the clock keeps the date the user already confirmed.
const english =
  /^(?:move|reschedule) (?:that|this) reminder (?:to|for) (?:(today|tomorrow) (?:at )?)?(\d{1,2}(?::\d{2})? *(?:am|pm)?)$/;
const hindi =
  /^(?:wahi|usi|us|is) reminder (?:ko )?(?:(aaj|kal) )?((?:(?:subah|shaam|sham|raat|dopahar) )?\d{1,2}(?::\d{2})? *(?:am|pm)?)(?: baje)?(?: pe| par)? (?:kar do|kardo|kr do|kro)$/;

const englishShift =
  /^(?:move|reschedule) (?:that|this) reminder (\d+|one|an?) (minutes?|mins?|hours?) (earlier|later)$/;
const hindiShift =
  /^(?:wahi|usi|us|is) reminder (?:ko )?(\d+|ek) (minutes?|mins?|ghant[ae]|hours?) (pehle|late) (?:kar do|kardo|kr do|kro)$/;

export function moveRequest(text: string) {
  const q = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]$/, "")
    .replace(/\s+/g, " ");
  if (!/[\r\n]/.test(text)) {
    const shiftHi = hindiShift.exec(q);
    const shift = shiftHi ?? englishShift.exec(q);
    if (shift) {
      const [, amount = "", unit = "", direction] = shift;
      const count = /^(?:one|an?|ek)$/.test(amount) ? 1 : Number(amount);
      const minutes = count * (/^(?:hour|ghant)/.test(unit) ? 60 : 1);
      const earlier = direction === "earlier" || direction === "pehle";
      return {
        action: "move" as const,
        hinglish: Boolean(shiftHi),
        shiftMinutes: earlier ? -minutes : minutes,
      };
    }
  }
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
): ReturnType<typeof reminderTime> | { at: Date } {
  if (request.shiftMinutes !== undefined) {
    const minutes = request.shiftMinutes;
    if (!minutes || Math.abs(minutes) > 1440)
      return {
        question: request.hinglish
          ? "1 minute se 24 ghante tak ka farq batao."
          : "Choose a shift between 1 minute and 24 hours.",
      };
    // Elapsed time from the saved instant, even across a clock change.
    return { at: new Date(wakeAt.getTime() + minutes * 60_000) };
  }
  return reminderTime(
    request.time,
    timeZone,
    now,
    request.keepDate ? wakeAt : now,
  );
}
