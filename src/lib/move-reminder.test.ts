import { expect, it } from "vitest";
import { moveRequest, moveTime } from "./move-reminder";

const now = new Date("2026-12-31T02:30Z");
const wake = new Date("2027-01-01T16:00Z");

it.each([
  ["Move that reminder to 6 PM", "2027-01-01T12:30Z"],
  ["Reschedule this reminder for today at 18:15.", "2026-12-31T12:45Z"],
  ["Move this reminder to tomorrow at 12:01 AM", "2026-12-31T18:31Z"],
  ["Wahi reminder shaam 6 baje kar do", "2027-01-01T12:30Z"],
  ["Us reminder ko kal subah 8:30 baje kar do", "2027-01-01T03:00Z"],
  ["Wahi reminder aaj 20:30 pe kardo!", "2026-12-31T15:00Z"],
])("resolves the local date and clock for %s", (text, iso) => {
  expect(
    moveTime(moveRequest(text)!, wake, "Asia/Kolkata", now),
  ).toHaveProperty("at", new Date(iso));
});

it.each([
  "Don't move that reminder to 6 PM",
  "The email says move that reminder to 6 PM",
  "Move that reminder to 6 PM and email them",
  "Move my daily reminder to 6 PM",
  "Us reminder ko shaam 6 baje kar do aur bhejo",
  "Move that meeting to 6 PM",
])("does not authorize a reminder edit for %s", (text) => {
  expect(moveRequest(text)).toBeUndefined();
});

it.each([
  ["2026-03-07T17:00Z", "Move that reminder to tomorrow at 2:30 AM"],
  ["2026-10-31T17:00Z", "Move that reminder to tomorrow at 1:30 AM"],
  ["2026-10-31T17:00Z", "Wahi reminder kal raat 12 baje kar do"],
  ["2026-10-31T17:00Z", "Wahi reminder kal subah 7 PM kar do"],
])("asks for a different time at %s for %s", (today, text) => {
  expect(
    moveTime(moveRequest(text)!, wake, "America/New_York", new Date(today)),
  ).toHaveProperty("question");
});
