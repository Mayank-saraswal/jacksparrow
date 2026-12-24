import { expect, it, vi } from "vitest";
import { possibleReplyHeaders } from "./gmail-reply";

vi.mock("server-only", () => ({}));

const from = { name: "From", value: "guest@example.test" };
const type = (value: string) => ({ name: "Content-Type", value });

it.each([
  ["text/calendar; method=REPLY", false],
  [
    'Text/Calendar; charset="utf-8";\r\n METHOD = "RePlY"; component=vevent',
    false,
  ],
  ['text/calendar; name="a;b.ics"; method=reply', false],
  ["text/calendar", true],
  ["text/calendar; method=REPLYING", true],
  ["text/calendar; x-method=REPLY", true],
  ['text/calendar; name="note;method=REPLY;copy.ics"; method=REQUEST', true],
  ["text/plain; method=REPLY", true],
] as const)("checks the submission headers for %s", (value, expected) => {
  expect(possibleReplyHeaders([from, type(value)])).toBe(expected);
});

const part = {
  filename: "event.ics",
  headers: [type("text/calendar; method=REPLY")],
};
it.each([
  ["multipart/alternative", false],
  ["multipart/mixed", true],
  ["message/rfc822", true],
] as const)(
  "distinguishes the same calendar part inside %s",
  (mimeType, expected) => {
    expect(
      possibleReplyHeaders([from], {
        mimeType,
        parts: [{ mimeType: "text/plain" }, part],
      }),
    ).toBe(expected);
  },
);

it("ignores subject text and file names that look like calendar responses", () => {
  expect(
    possibleReplyHeaders(
      [from, { name: "Subject", value: "text/calendar; method=REPLY" }],
      {
        mimeType: "multipart/alternative",
        parts: [{ filename: "reply.ics", mimeType: "text/calendar" }],
      },
    ),
  ).toBe(true);
});
