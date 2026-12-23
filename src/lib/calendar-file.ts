// RFC 5545 sections 3.1, 3.3.11 and 3.6. Independent UTC events preserve
// the exact preview across clients with different timezone databases.
const utc = (date: Date) =>
  date.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
function fold(line: string) {
  const encoder = new TextEncoder();
  let result = "",
    length = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (length + size > 75) {
      result += "\r\n ";
      length = 1;
    }
    result += char;
    length += size;
  }
  return result;
}
export function calendarFile(title: string, dates: Date[]) {
  if (!dates.length || dates.length > 3 || !title.trim() || title.length > 300)
    throw Error("Choose one to three reminders and a short label.");
  const summary = title
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/[\\;,]/g, "\\$&");
  const stamp = utc(new Date());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Hedwigs//Reminder planner//EN",
  ];
  for (const date of dates) {
    lines.push(
      "BEGIN:VEVENT",
      "UID:" +
        Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
          b.toString(16).padStart(2, "0"),
        ).join("") +
        "@hedwigs.site",
      "DTSTAMP:" + stamp,
      "DTSTART:" + utc(date),
      "DURATION:PT5M",
      "TRANSP:TRANSPARENT",
      "SUMMARY:" + summary,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "DESCRIPTION:" + summary,
      "TRIGGER:PT0S",
      "END:VALARM",
      "END:VEVENT",
    );
  }
  return [...lines, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}
