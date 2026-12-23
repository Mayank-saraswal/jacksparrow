import { it, expect } from "vitest";
import { calendarFile } from "./calendar-file";
it("exports the exact dates and folds UTF-8 without turning titles into calendar instructions", () => {
  const file = calendarFile(
    "Plan, review; " +
      "🚀".repeat(30) +
      "\r\nATTENDEE:mailto:example@example.test",
    [new Date("2027-01-01T04:30Z"), new Date("2027-01-02T04:30Z")],
  );
  expect(file.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  expect(file).toContain("DTSTART:20270101T043000Z");
  expect(file).toContain("DTSTART:20270102T043000Z");
  expect(file).not.toContain("\r\nATTENDEE:");
  expect(file.replaceAll("\r\n ", "")).toContain(
    "Plan\\, review\\; " + "🚀".repeat(30),
  );
  for (const line of file.split("\r\n"))
    expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  expect(file.endsWith("END:VCALENDAR\r\n")).toBe(true);
});
