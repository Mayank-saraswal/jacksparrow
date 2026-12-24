import { expect, it } from "vitest";
import { endOfLocalDay, formatAgenda, formatMeeting } from "./calendar-brief";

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
it("keeps ongoing blocks ordered by their clipped end times in the daily agenda", () => {
  const result = brief([
    item("a", "06:00", "12:00"),
    item("b", "07:00", "09:00"),
  ]);
  expect(result).toMatch(/• Now–9:00 AM\s+• Now–12:00 PM/);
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

const invite = {
  ...item("team", "10:00", "10:30"),
  attendees: [
    { self: true, responseStatus: "accepted" },
    { responseStatus: "declined" },
  ],
};
const prep = (...items: unknown[]) =>
  formatMeeting({ items }, now, endOfLocalDay(now, "UTC"), "UTC").text;

it("chooses a future meeting, skipping holds, rooms, declined invites and special event types", () => {
  const early = item("earlier", "09:00", "09:30");
  const result = prep(
    invite,
    invite,
    { ...early, id: "solo" },
    { ...early, id: "room", attendees: [{ self: true }, { resource: true }] },
    {
      ...early,
      id: "focus",
      eventType: "focusTime",
      attendees: invite.attendees,
    },
    {
      ...early,
      id: "free",
      transparency: "transparent",
      attendees: invite.attendees,
    },
    {
      ...early,
      id: "out",
      attendees: [{ self: true, responseStatus: "declined" }, {}],
    },
    { ...early, id: "gone", status: "cancelled", attendees: invite.attendees },
    {
      ...early,
      id: "atStart",
      start: { dateTime: now.toISOString() },
      attendees: invite.attendees,
    },
    item("adjacent", "10:30", "11:00"),
  );
  expect(result).toContain("10:00 AM–10:30 AM · 30 min");
  expect(result).toContain("You accepted");
  expect(result).toContain("All other visible invitees declined");
  expect(result).not.toMatch(/Multiple|Overlap|09:00/);
});

it("flags simultaneous invitations without selecting one arbitrarily", () => {
  const result = prep(invite, {
    ...invite,
    id: "other",
    organizer: { self: true },
  });
  expect(result).toContain("Multiple meetings start together at 10:00 AM");
  expect(result).not.toMatch(/You accepted|organizing|declined/);
});

it("does not guess the next meeting when attendee or timing evidence is missing", () => {
  for (const invalid of [
    { attendeesOmitted: true },
    { endTimeUnspecified: true },
    { end: {} },
    { start: { dateTime: "bad" } },
  ]) {
    const result = prep(invite, { ...invite, id: "partial", ...invalid });
    expect(result).toContain("incomplete");
    expect(result).not.toMatch(/10:00|No upcoming/);
  }
});

it("reports tentative events, unknown replies and a safe organizer prompt without echoing untrusted strings", () => {
  const result = prep({
    ...invite,
    status: "tentative",
    organizer: { self: true },
    htmlLink: "https://calendar.google.com/calendar/event?eid=abc&next=evil",
    attendees: [
      { responseStatus: "needsAction" },
      { responseStatus: "send money" },
    ],
  });
  expect(result).toContain("Tentative event");
  expect(result).toContain("organizing");
  expect(result).toContain("1 awaiting reply · 1 unknown");
  expect(result).not.toMatch(/https|evil|send money/);
});

it("shows the actual meeting end and duration beyond midnight", () => {
  const result = prep({
    ...invite,
    start: { dateTime: "2026-06-01T23:45:00Z" },
    end: { dateTime: "2026-06-02T00:45:00Z" },
  });
  expect(result).toMatch(/Jun 1.*11:45 PM.*Jun 2.*12:45 AM.*60 min/);
});

it("uses elapsed time for the repeated clock hour", () => {
  const start = new Date("2026-11-01T04:00Z"),
    zone = "America/New_York";
  const result = formatMeeting(
    {
      items: [
        {
          ...invite,
          start: { dateTime: "2026-11-01T05:30:00Z" },
          end: { dateTime: "2026-11-01T06:30:00Z" },
        },
      ],
    },
    start,
    endOfLocalDay(start, zone),
    zone,
  );
  expect(result.text).toContain("1:30 AM GMT-4–1:30 AM GMT-5 · 60 min");
});

it("only selects an explicitly requested guest address from an unambiguous invitation", () => {
  const owner = {
    self: true,
    responseStatus: "accepted",
    email: "owner@example.test",
  };
  const guest = { email: "Riya+UX@example.test", responseStatus: "accepted" };
  const event = { ...invite, attendees: [owner, guest] };
  const details = (items: unknown[], requested = true) =>
    formatMeeting({ items }, now, endOfLocalDay(now, "UTC"), "UTC", requested);
  expect(details([event], false)).not.toHaveProperty("guest");
  expect(details([event]).guest).toBe("riya+ux@example.test");
  expect(
    details([
      {
        ...event,
        organizer: { self: true },
        attendees: [guest, { resource: true }],
      },
    ]).guest,
  ).toBe("riya+ux@example.test");
  expect(details([event, { ...event, id: "collision" }]).guest).toBeUndefined();
  for (const patch of [
    { guestsCanSeeOtherGuests: false },
    { attendeesOmitted: true },
    { attendees: [guest] },
    { attendees: [owner, owner, guest] },
    { attendees: [owner, guest, { responseStatus: "declined" }] },
    { attendees: [{ ...owner, responseStatus: "needsAction" }, guest] },
    { attendees: [{ ...owner, responseStatus: "tentative" }, guest] },
    { attendees: [owner, { ...guest, email: owner.email }] },
    { attendees: [owner, { ...guest, email: "Guest <other@example.test>" }] },
    { attendees: [owner, { ...guest, additionalGuests: 1 }] },
    { attendees: [owner, { ...guest, responseStatus: "declined" }] },
    { attendees: [owner, { ...guest, responseStatus: "unknown" }] },
  ]) {
    const result = details([{ ...event, ...patch }]);
    expect(result.guest).toBeUndefined();
    expect(result.text).not.toContain("@");
  }
});
