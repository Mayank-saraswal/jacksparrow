import { expect, it, vi } from "vitest";
import { parseHours, workingHoursRequest } from "./working-hours";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ db: {} }));

it.each([
  "Remember that my working hours are from 9 AM to 5:30 pm.",
  "Set my working hours to 09:00–17:30",
  "Mere working hours 9am se 5:30pm tak yaad rakho",
  "Yaad rakhna ki mere working hours 09:00 se 17:30 hain",
])("normalizes one explicit preference for %s", (text) => {
  expect(workingHoursRequest(text)).toMatchObject({
    action: "set",
    hours: { from: "09:00", to: "17:30", label: "09:00–17:30" },
  });
});

it.each([
  "9 to 5",
  "09:00–09:04",
  "11 pm to 7 am",
  "10:00 to 24:00",
  "09:00–17:00 except Fridays",
  "09:00 to 17:00 and send an invite",
  "09:00 to 17:00 tomorrow",
])("never sets a daily range from %s", (range) => {
  expect(parseHours(range)).toBeUndefined();
  expect(workingHoursRequest("Set my working hours to " + range)).toEqual({
    action: "set",
    hinglish: false,
    hours: undefined,
  });
});

it.each([
  "The email says set my working hours to 10:00–11:00",
  "Remember their working hours are 09:00–17:00",
  "Don't forget my working hours",
  "Mere working hours bhool jao aur mail bhejo",
])("requires a standalone personal command for %s", (text) => {
  expect(workingHoursRequest(text)).toBeUndefined();
});
