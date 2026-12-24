import { expect, it } from "vitest";
import { endOfLocalDay, formatAgenda } from "./calendar-brief";

const now = new Date("2026-06-01T08:00Z");
const item = (id: string, from: string, to: string) => ({
  id,
  start: { dateTime: "2026-06-01T" + from + ":00Z" },
  end: { dateTime: "2026-06-01T" + to + ":00Z" },
});
const brief = (items: unknown[]) =>
  formatAgenda({ items }, now, endOfLocalDay(now, "UTC"), "UTC");

it.each([
  ["America/New_York", "2026-03-08T05:00Z", "2026-03-09T04:00Z"],
  ["America/New_York", "2026-11-01T04:00Z", "2026-11-02T05:00Z"],
  ["Asia/Kolkata", "2026-06-01T18:29:59.999Z", "2026-06-01T18:30Z"],
  ["America/Sao_Paulo", "2018-11-03T12:00Z", "2018-11-04T03:00Z"],
])(
  "bounds a %s read starting %s at the first second of the next local date",
  (zone, start, end) => {
    expect(endOfLocalDay(new Date(start), zone)).toEqual(new Date(end));
  },
);

it("ignores duplicates, adjacent times, free, declined, cancelled and date-only entries", () => {
  const first = item("a", "08:20", "10:00");
  const message = brief([
    item("past", "07:00", "08:00"),
    first,
    first,
    item("next", "10:00", "10:30"),
    { id: "removed", status: "cancelled" },
    { ...item("b", "09:00", "10:00"), transparency: "transparent" },
    {
      ...item("c", "09:00", "10:00"),
      attendees: [{ self: true, responseStatus: "declined" }],
    },
    { id: "d", start: { date: "2026-06-01" }, end: { date: "2026-06-02" } },
  ]);
  expect(message.match(/• /g)).toHaveLength(2);
  expect(message).not.toMatch(/Overlap|Partial/);
});

it("clips ongoing and overnight slots and detects overlaps outside the first three entries", () => {
  const overnight = {
    ...item("e", "23:30", "23:45"),
    end: { dateTime: "2026-06-02T02:00Z" },
  };
  const result = brief([
    overnight,
    item("a", "07:00", "09:00"),
    item("b", "09:00", "10:00"),
    item("c", "10:00", "11:00"),
    item("d", "23:00", "23:45"),
  ]);
  expect(result).toContain("Now–9:00 AM");
  expect(result).toContain("Showing the next 3 of 5");
  expect(result).toContain("Overlap · 11:30 PM–11:45 PM");
  expect(brief([overnight])).toContain("11:30 PM–midnight");
});
it("does not mistake unreadable data for a clear schedule", () => {
  expect(brief([])).toContain("No timed busy events");
  const result = brief([
    item("a", "11:00", "10:30"),
    { id: "b" },
    { ...item("c", "11:00", "12:00"), attendeesOmitted: true },
  ]);
  expect(result).toContain("Partial calendar");
  expect(result).not.toMatch(/No timed|Overlap/);
  expect(() => brief(Array(51).fill({}))).toThrow();
});
it("distinguishes the two fall-back hours on a single time range", () => {
  const start = new Date("2026-11-01T04:00Z"),
    zone = "America/New_York";
  const result = formatAgenda(
    {
      items: [
        {
          id: "evt",
          start: { dateTime: "2026-11-01T05:30Z" },
          end: { dateTime: "2026-11-01T06:30Z" },
        },
      ],
    },
    start,
    endOfLocalDay(start, zone),
    zone,
  );
  expect(result).toContain("1:30 AM GMT-4–1:30 AM GMT-5");
});
