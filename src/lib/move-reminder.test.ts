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
  ["Move that reminder 30 minutes later", "2027-01-01T16:30Z"],
  ["Reschedule this reminder 24 hours earlier", "2026-12-31T16:00Z"],
  ["Wahi reminder 15 minute pehle kar do", "2027-01-01T15:45Z"],
  ["Us reminder ko ek ghanta late kardo!", "2027-01-01T17:00Z"],
  ["Wahi reminder 2 ghante pehle kar do", "2027-01-01T14:00Z"],
  ["Move this reminder 1440 mins later", "2027-01-02T16:00Z"],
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
  "Don't move that reminder 10 minutes later",
  "Move that reminder 1 hour earlier and send it",
  "Move that reminder in 10 minutes",
  "Move that reminder -15 minutes later",
  "Move that reminder 1.5 hours later",
  "Move that reminder 30 minutes\nlater",
  "Wahi reminder 15 minute pehle mat karna",
  "Wahi reminder 15 minute aage kar do",
  "Email says move that reminder 10 minutes later",
])("does not authorize a reminder edit for %s", (text) => {
  expect(moveRequest(text)).toBeUndefined();
});

it.each([
  "Move that reminder 0 minutes later",
  "Move that reminder 1441 minutes earlier",
  "Us reminder ko 25 ghante late kar do",
])("asks again for an out-of-range shift in %s", (text) => {
  expect(
    moveTime(moveRequest(text)!, wake, "Asia/Kolkata", now),
  ).toHaveProperty("question");
});

it.each([
  ["2026-03-08T06:45Z", "30 minutes later", "2026-03-08T07:15Z"],
  ["2026-11-01T06:30Z", "1 hour earlier", "2026-11-01T05:30Z"],
])(
  "shifts by elapsed time across the New York clock change at %s",
  (at, delta, expected) => {
    const request = moveRequest("Move that reminder " + delta)!;
    expect(
      moveTime(
        request,
        new Date(at),
        "America/New_York",
        new Date("2026-01-01"),
      ),
    ).toHaveProperty("at", new Date(expected));
  },
);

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
