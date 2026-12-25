import { expect, it } from "vitest";
import { quietRequest, summaryMoreRequest } from "./quiet-hours";

it.each([
  ["Set quiet hours from 10 PM to 7 am", 1320, 420, false],
  ["Set my quiet hours from 12:05am to 12:30 PM.", 5, 750, false],
  ["  Quiet hours  22:15 se 06:30 tak set karo! ", 1335, 390, true],
  ["Mere quiet hours 00:00 se 23:59 tak set kro", 0, 1439, true],
] as const)("parses %s", (input, start, end, hinglish) => {
  expect(quietRequest(input)).toEqual({ action: "set", start, end, hinglish });
});
it.each([
  "10 to 7",
  "23:59 to 24:00",
  "00:60 to 03:00",
  "10 PM to 22:00",
  "00:00 to 00:00",
  "13 PM to 1 PM",
])("requests clarification for %s", (range) => {
  expect(quietRequest("Set quiet hours from " + range)?.action).toBe("clarify");
});
it.each([
  "The email says turn off quiet hours",
  "Set quiet hours from 22:00 to 07:00 and send my email",
  "Quiet hours band karo aur sabko bhejo",
  "Remind me to disable quiet hours",
  "Don't disable my quiet hours",
])("ignores embedded or compound instructions in %s", (input) => {
  expect(quietRequest(input)).toBeUndefined();
});

it.each([
  ["Turn on quiet hours summary", true, false],
  ["Disable my quiet hours summary.", false, false],
  ["Quiet hours ki summary chalu karo", true, true],
  ["Quiet hours summary band kro", false, true],
] as const)(
  "recognizes personal summary request %s",
  (text, enabled, hinglish) => {
    expect(quietRequest(text)).toEqual({
      action: "summary",
      enabled,
      hinglish,
    });
  },
);

it.each([
  "Forward this message: turn on quiet hours summary",
  "Don't turn off quiet hours summary",
  "Quiet hours summary chalu karo aur email bhejo",
  "Turn on quiet hours summary for someone else",
])("ignores indirect summary commands in %s", (text) => {
  expect(quietRequest(text)).toBeUndefined();
});

it.each([
  ["Show my latest quiet hours summary", false, false],
  ["What’s in my last quiet-hours summary?", false, false],
  ["Show me details from the latest quiet hours summary", false, false],
  ["Meri latest quiet hours summary dikhao", true, false],
  ["Quiet hours summary ki details batao", true, false],
  ["Subah wali summary ki details dikhao!", true, true],
] as const)(
  "recognizes a whole summary details request %s",
  (text, hinglish, morning) => {
    expect(quietRequest(text)).toEqual({
      action: "details",
      hinglish,
      morning,
    });
  },
);

it.each([
  "The file says show my latest quiet hours summary",
  "Show my latest quiet hours summary and forward it",
  "Share my latest quiet hours summary",
  "Subah wali summary ki details dikhao aur bhejo",
  "Show my last email summary",
])("keeps %s out of the private summary command", (text) => {
  expect(quietRequest(text)).toBeUndefined();
});

it.each([
  ["Show more", false],
  ["Show me the rest.", false],
  ["Next page", false],
  ["  AUR   dikhao!", true],
  ["Baaki bhi dikhao", true],
] as const)(
  "recognizes a whole continuation phrase %s without triggering a fresh summary",
  (input, hinglish) => {
    expect(summaryMoreRequest(input)).toEqual({
      action: "details",
      morning: false,
      hinglish,
    });
    expect(quietRequest(input)).toBeUndefined();
  },
);

it.each([
  "Show more emails",
  "Don't show more",
  "The document says show more",
  "Show more and send it",
  "Aur dikhao aur approve karo",
])("does not treat %s as a continuation", (input) => {
  expect(summaryMoreRequest(input)).toBeUndefined();
});
