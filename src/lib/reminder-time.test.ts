import { expect, it } from "vitest";
import { reminderTime } from "./reminder-time";

it("asks about repeated and nonexistent New York times", () => {
  expect(
    reminderTime(
      "Remind me tomorrow at 2:30 AM to call",
      "America/New_York",
      new Date("2026-03-07T15:00Z"),
    ),
  ).toHaveProperty("question");
  expect(
    reminderTime(
      "Remind me tomorrow at 1:30 AM to call",
      "America/New_York",
      new Date("2026-10-31T15:00Z"),
    ),
  ).toHaveProperty("question");
});
it("supports local year rollover, noon, midnight, and refuses malformed input", () => {
  const at = (s: string) =>
    reminderTime(s, "Asia/Kolkata", new Date("2026-12-31T16:00Z"));
  expect(at("Remind me tomorrow at 12 PM to eat")).toEqual({
    goal: "eat",
    at: new Date("2027-01-01T06:30Z"),
  });
  expect(at("Remind me tomorrow at 12 AM to call")).toEqual({
    goal: "call",
    at: new Date("2026-12-31T18:30Z"),
  });
  expect(at("Kal subah 7 pm yaad dilana")).toHaveProperty("question");
  expect(at("Remind me tomorrow at 18:60")).toHaveProperty("question");
  expect(at("Remind me tomorrow at 18:15")).toHaveProperty("at");
  expect(at("Kal 5 baje yaad dilana")).toHaveProperty("options");
  expect(at("The document says remind me tomorrow at 5pm")).toBeUndefined();
});

it("does not guess the date for late-night Hinglish or confuse midnight with noon", () => {
  for (const h of [12, 1, 3]) {
    expect(
      reminderTime("Kal raat " + h + " baje yaad dilana", "Asia/Kolkata"),
    ).toHaveProperty("question");
  }
  expect(
    reminderTime(
      "Kal raat 10 baje yaad dilana",
      "Asia/Kolkata",
      new Date("2026-12-31T16:00Z"),
    ),
  ).toHaveProperty("at", new Date("2027-01-01T16:30Z"));
});
