type Period = "today" | "yesterday" | "recent";
export type RecapRequest = { period: Period; hinglish: boolean };

// Only a complete question grants a read. "Kal" is in the past here
// because the rest of the question explicitly says the reminder was missed.
export function recapRequest(text: string): RecapRequest | undefined {
  const question = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]$/, "")
    .replace(/\s+/g, " ");
  const en =
    /^(?:(?:which|what) reminders (?:did i miss|have i missed)|show (?:me )?(?:my )?(?:missed|unread) reminders)(?: (today|yesterday|in the last 24 hours))?$/.exec(
      question,
    );
  if (en)
    return {
      period: en[1] === "today" || en[1] === "yesterday" ? en[1] : "recent",
      hinglish: false,
    };
  const hi =
    /^(?:(aaj|kal|pichhle 24 ghante mein) )?(?:(?:mere )?kaun ?se reminders? miss (?:hue|huye|ho gaye|ho gaya|hua)|maine kaun ?se reminders? miss (?:kiye|kiye the|kiya))$/.exec(
      question,
    );
  if (hi)
    return {
      period:
        hi[1] === "aaj" ? "today" : hi[1] === "kal" ? "yesterday" : "recent",
      hinglish: true,
    };
}

// Find the first second of the local date, even if midnight was skipped.
// Mirror endOfLocalDay in calendar-brief without assuming 24-hour dates.
function startOfDay(now: Date, zone: string) {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: zone });
  const target = date.format(now);
  let hi = Math.floor(+now / 1000);
  let lo = hi - 36 * 3600;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (date.format(mid * 1000) === target) hi = mid;
    else lo = mid;
  }
  return new Date(hi * 1000);
}

export function recapWindow(period: Period, now: Date, zone: string) {
  if (period === "recent") return { gte: new Date(+now - 86400000), lte: now };
  const today = startOfDay(now, zone);
  if (period === "today") return { gte: today, lte: now };
  return { gte: startOfDay(new Date(+today - 1), zone), lt: today };
}
