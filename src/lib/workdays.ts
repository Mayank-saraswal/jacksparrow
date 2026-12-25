// Match getUTCDay() on a local calendar date encoded as UTC.
const week = [
  ["Sunday", "ravivar", "ravivaar", "itvaar"],
  ["Monday", "somvar", "somvaar"],
  ["Tuesday", "mangalvar", "mangalvaar"],
  ["Wednesday", "budhvar", "budhvaar"],
  ["Thursday", "guruvar", "guruvaar"],
  ["Friday", "shukravar", "shukravaar"],
  ["Saturday", "shanivar", "shanivaar"],
] as const;
export const dayNames = week.map(([name]) => name);

const dayIndexes = new Map<string, number>();
week.forEach(([name, ...aliases], index) => {
  const day = name.toLowerCase();
  for (const token of [day, day + "s", day.slice(0, 3), ...aliases])
    dayIndexes.set(token, index);
});

// An explicit daily reset must be distinguishable from an edit that omitted days.
export function parseWorkdays(text: string) {
  if (!text) return;
  text = text.toLowerCase();
  if (["daily", "every day", "roz"].includes(text))
    return dayNames.map((_, day) => day);
  const days = text
    .replace(/^(?:on|sirf) /, "")
    .replace(/ (?:only|pe|par)$/, "");
  if (days === "weekdays") return [1, 2, 3, 4, 5];
  const range =
    /^([a-z]+)(?: to | through | se | *[-–] *)([a-z]+)(?: tak)?$/.exec(days);
  if (range) {
    const start = dayIndexes.get(range[1]!);
    const end = dayIndexes.get(range[2]!);
    if (start === undefined || end === undefined || start === end) return;
    const length = ((end - start + 7) % 7) + 1;
    return Array.from({ length }, (_, i) => (start + i) % 7);
  }

  const selected: number[] = [];
  for (const part of days.split(/, *(?:(?:and|aur) )?| (?:and|aur) /)) {
    const day = dayIndexes.get(part);
    if (day === undefined || selected.includes(day)) return;
    selected.push(day);
  }
  return selected.sort((a, b) => a - b);
}

export function workdayLabel(days?: readonly number[]) {
  if (!days || days.length === 7) return "";
  const short = (day: number) => dayNames[day]!.slice(0, 3);
  // A continuous week has one first day, even if it wraps through Sunday.
  const starts = days.filter((day) => !days.includes((day + 6) % 7));
  if (starts.length === 1 && days.length > 1) {
    const first = starts[0]!;
    return short(first) + "–" + short((first + days.length - 1) % 7);
  }
  return days.map(short).join(", ");
}
