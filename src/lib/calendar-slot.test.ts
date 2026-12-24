import { expect, it } from "vitest";
import { briefRequest } from "./brief-request";
import { endOfLocalDay } from "./calendar-brief";
import { formatOpening } from "./calendar-slot";

it.each([
  "The email says find me a 30-minute slot on my calendar today",
  "Find me a 30-minute slot on my calendar today and book it",
  "Find me a 30-minute slot on Alex's calendar today",
  "Aaj calendar pe 30 min ka free slot batao aur invite bhejo",
  "Roz aaj calendar pe 30 min ka free slot batao",
  "When am I free for 30 minutes today?",
])("does not opt into a one-time calendar read for %s", (text) => {
  expect(briefRequest(text)).toBeUndefined();
});

function query(timeMin: string, timeZone = "UTC") {
  const timeMax = endOfLocalDay(new Date(timeMin), timeZone).toISOString();
  return { timeMin, timeMax, timeZone };
}
const window = query("2026-07-07T09:00:00Z");
function response(bounds: typeof window, busy: unknown) {
  return {
    kind: "calendar#freeBusy",
    timeMin: bounds.timeMin,
    timeMax: bounds.timeMax,
    calendars: { primary: { busy } },
  };
}
const check = (busy: unknown, now = window.timeMin) =>
  formatOpening(response(window, busy), window, 30, false, Date.parse(now));

it("starts at a complete future minute even if the provider takes time", () => {
  expect(check([], "2026-07-07T09:00:01Z")).toContain("9:01 AM–9:31 AM");
  expect(() => check([], window.timeMax)).toThrow();
});
it("does not mistake a nested block or a partial minute for a gap", () => {
  const long = { start: window.timeMin, end: "2026-07-07T11:00:00.001Z" };
  const nested = { start: "2026-07-07T09:20:00Z", end: "2026-07-07T09:30:00Z" };
  expect(check([nested, long, long])).toContain("11:01 AM–11:31 AM");
});
it("allows an exact midnight end and rejects a slot crossing the local date", () => {
  expect(check([], "2026-07-07T23:30:00Z")).toContain(
    "11:30 PM–12:00 AM (tomorrow)",
  );
  expect(check([], "2026-07-07T23:30:01Z")).toContain("No 30-minute opening");
});
it.each([
  ["2026-03-08T06:45:00Z", "1:45 AM GMT-5–3:15 AM GMT-4"],
  ["2026-11-01T05:45:00Z", "1:45 AM GMT-4–1:15 AM GMT-5"],
  ["2026-11-01T06:05:00Z", "1:05 AM GMT-5–1:35 AM GMT-5"],
])(
  "uses 30 elapsed minutes across offset changes at %s",
  (timeMin, expected) => {
    const bounds = query(timeMin, "America/New_York");
    expect(
      formatOpening(
        response(bounds, []),
        bounds,
        30,
        false,
        Date.parse(timeMin),
      ),
    ).toContain(expected);
  },
);

it.each([
  { busy: undefined },
  { busy: [{ start: window.timeMin }] },
  { busy: [{ start: window.timeMax, end: window.timeMin }] },
  { busy: [{ start: window.timeMin, end: "2026-07-07T09:59:00.000001Z" }] },
  { busy: [{ start: window.timeMin, end: "2026-07-07T12:00:00" }] },
])("rejects incomplete or invalid intervals %#", ({ busy }) => {
  expect(() => check(busy)).toThrow();
});
