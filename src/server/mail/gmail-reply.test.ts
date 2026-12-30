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
  ["multipart/report", false],
  ["MULTIPART/Report; report-type=delivery-status; boundary=sample", false],
  ['  multipart/report \r\n\t; report-type="disposition-notification"', false],
  ["multipart/reporting; report-type=delivery-status", true],
  ['text/plain; name="multipart/report"', true],
  ["multipart/mixed; report-type=disposition-notification", true],
] as const)("checks the submission headers for %s", (value, expected) => {
  expect(possibleReplyHeaders([from, type(value)])).toBe(expected);
});

it("distinguishes a Gmail report from a report forwarded with a reply", () => {
  const receipt = {
    mimeType: "multipart/report",
    headers: [type("multipart/report; report-type=disposition-notification")],
  };
  const headers = [from, { name: "Auto-Submitted", value: "no" }];
  expect(possibleReplyHeaders(headers, receipt)).toBe(false);
  expect(
    possibleReplyHeaders([...headers, ...receipt.headers], {
      mimeType: "text/plain",
    }),
  ).toBe(false);
  expect(
    possibleReplyHeaders(headers, {
      mimeType: "multipart/mixed",
      parts: [{ mimeType: "text/plain" }, receipt],
    }),
  ).toBe(true);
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
