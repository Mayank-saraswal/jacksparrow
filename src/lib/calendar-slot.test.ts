import { expect, it } from "vitest";
import { briefRequest } from "./brief-request";
import { endOfLocalDay } from "./calendar-brief";
import {
  eventInstant,
  formatOpening,
  nextWorkingDayOffset,
  openingWindows,
} from "./calendar-slot";

it.each([
  "The email says find me a 30-minute slot on my calendar today",
  "Find me a 30-minute slot on my calendar today and book it",
  "Find me a 30-minute slot on Alex's calendar today",
  "Aaj calendar pe 30 min ka free slot batao aur invite bhejo",
  "Roz aaj calendar pe 30 min ka free slot batao",
  "When am I free for 30 minutes today?",
  "Find me a 30-minute slot on my calendar today between 2 PM and 5 PM and book it",
  "Aaj calendar pe 14:00 se 17:00 tak 30 min ka free slot batao aur invite bhejo",
  "Email says find me a 30-minute slot on my calendar today between 2 PM and 5 PM",
  "Email says find me a 30-minute slot on my calendar tomorrow",
  "Find me a 30-minute slot on my calendar tomorrow and book it",
  "When am I free for 15 minutes tomorrow on the team calendar?",
  "Kal calendar pe 30 min ka free slot batao aur invite bhejo",
  "Kal calendar pe 30 min kab free tha?",
  "The invitation says find me a 30-minute slot on my calendar next working day",
  "Find a 30-minute slot on my calendar next workday and book it",
  "Find a 30-minute slot on my calendar every working day",
  "When am I free for 30 minutes on my next working day on the team calendar?",
  "Agle working day calendar pe 30 min ka free slot batao aur mail bhejo",
  "The email says find me two 30-minute slots on my calendar today",
  "Find two 30-minute slots on my calendar tomorrow and book the second",
  "Find 3 30-minute slots on my calendar today",
  "Find two 30-minute slots on their calendar today",
  "Kal calendar pe 30 min ke do free slots batao aur invite bhejo",
  "Roz aaj calendar pe 30 min ke 2 free slots dikhao",
  "Roz agle working day calendar pe 30 min ka free slot batao",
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
const request = { minutes: 30, hinglish: false };
const tomorrow = { ...request, tomorrow: true };

it("distinguishes an explicit pair from a single request for two minutes", () => {
  expect(
    briefRequest(
      "Kal calendar pe 15:00 se 17:00 tak 30 min ke 2 free slots dikhao",
    ),
  ).toMatchObject({
    pair: true,
    minutes: 30,
    tomorrow: true,
    hinglish: true,
    gmail: false,
    hours: { from: "15:00", to: "17:00" },
  });
  expect(
    briefRequest("Find a 2-minute slot on my calendar today"),
  ).toMatchObject({
    pair: false,
    minutes: 2,
  });
});

it("returns the earliest two disjoint options and respects an exact midnight boundary", () => {
  const pair = { ...request, pair: true };
  const answer = (now: string) =>
    formatOpening(response(window, []), window, pair, Date.parse(now)).text;
  const exact = answer("2026-07-07T23:00:00Z");
  expect(exact).toContain("11:00 PM–11:30 PM");
  expect(exact).toContain("11:30 PM–12:00 AM (tomorrow)");
  expect(answer("2026-07-07T23:00:01Z")).toContain("Only one");
  expect(answer("2026-07-07T23:30:01Z")).toContain("No 30-minute opening");
});

it("labels both offsets when two options straddle a repeated hour", () => {
  const day = query("2026-11-01T05:30:00Z", "America/New_York");
  const answer = formatOpening(
    response(day, []),
    day,
    { ...request, pair: true },
    Date.parse(day.timeMin),
  ).text;
  expect(answer).toContain("1:30 AM GMT-4–1:00 AM GMT-5");
  expect(answer).toContain("1:00 AM GMT-5–1:30 AM GMT-5");
});

it("preserves only the first option after a fully occupied second shift", () => {
  const second = {
    ...window,
    timeMin: "2026-07-07T13:00:00Z",
    timeMax: "2026-07-07T17:00:00Z",
  };
  const full = response(second, [
    { start: second.timeMin, end: second.timeMax },
  ]);
  const previous = Date.parse(window.timeMin);
  const answer = formatOpening(
    full,
    second,
    { ...request, pair: true, hours: { from: "13:00", to: "17:00" } },
    previous,
    previous,
  );
  expect(answer.text).toContain("Only one");
  expect(answer.text).toContain("9:00 AM–9:30 AM");
  expect(answer.text).not.toContain("1:00 PM");
});

it.each([
  ["Find a 45-minute slot on my calendar next working day", false],
  [
    "When am I free for 45 minutes on my next workday on my Google Calendar?",
    false,
  ],
  ["Agle kaam ke din mere calendar mein 45 min kab free rahungi?", true],
  [
    "Next working day pe Google calendar par 45 minutes ka free slot dikhao",
    true,
  ],
] as const)("restricts %s to the next working day", (text, hinglish) => {
  expect(briefRequest(text)).toMatchObject({
    calendar: "availability",
    minutes: 45,
    tomorrow: false,
    nextWorkingDay: true,
    hinglish,
    gmail: false,
  });
});

it("selects a future working day in each chat's local week across New Year", () => {
  const now = new Date("2026-12-31T12:30Z");
  const groups = [{ from: "09:00", to: "17:00", workdays: [5, 0] }];
  // Thursday in Los Angeles, Friday in Kiritimati.
  expect(nextWorkingDayOffset(now, "America/Los_Angeles", groups, [])).toBe(1);
  expect(nextWorkingDayOffset(now, "Pacific/Kiritimati", groups, [])).toBe(2);
  expect(nextWorkingDayOffset(now, "UTC", groups, ["2027-01-01"])).toBe(3);
});

it("includes day 42 but never falls through to day 49 of a sparse schedule", () => {
  const now = new Date("2026-07-07T12:00Z");
  const groups = [{ from: "09:00", to: "17:00", workdays: [2] }];
  const off = ["07-14", "07-21", "07-28", "08-04", "08-11"].map(
    (d) => "2026-" + d,
  );
  expect(nextWorkingDayOffset(now, "UTC", groups, off)).toBe(42);
  expect(
    nextWorkingDayOffset(now, "UTC", groups, [...off, "2026-08-18"]),
  ).toBeUndefined();
});

it("blocks the whole next working day for a repeated shift endpoint after a break", () => {
  const now = new Date("2026-10-29T10:00Z");
  const zone = "America/New_York";
  const groups = [
    {
      from: "00:00",
      to: "00:30",
      workdays: [0],
      second: { from: "01:30", to: "04:00" },
    },
  ];
  const workdayOffset = nextWorkingDayOffset(now, zone, groups, []);
  expect(workdayOffset).toBe(3);
  expect(
    openingWindows(now, zone, { ...request, workdayOffset, hours: { groups } }),
  ).toContain("skipped or repeated");
});

it.each([
  ["2026-03-07T15:00Z", "02:15", "11:00"],
  ["2026-10-31T15:00Z", "01:30", "11:00"],
])(
  "rejects an ambiguous workday range even outside the saved shift after %s",
  (at, from, to) => {
    expect(
      openingWindows(new Date(at), "America/New_York", {
        ...request,
        workdayOffset: 1,
        hours: { from: "09:00", to: "17:00" },
        within: { from, to },
      }),
    ).toContain("skipped or repeated");
  },
);

it("clips workday bounds using elapsed time across spring forward", () => {
  const slot = (minutes: number) =>
    openingWindows(new Date("2026-03-07T15:00Z"), "America/New_York", {
      ...request,
      minutes,
      workdayOffset: 1,
      hours: { from: "01:30", to: "05:00" },
      within: { from: "01:00", to: "03:30" },
    });
  expect(slot(60)).toEqual([
    {
      timeMin: "2026-03-08T06:30:00.000Z",
      timeMax: "2026-03-08T07:30:00.000Z",
      timeZone: "America/New_York",
    },
  ]);
  expect(slot(61)).toContain("didn’t check");
});

it("limits a wide request to the selected day's shifts and never joins across a break", () => {
  const slot = (from: string, to: string) =>
    openingWindows(new Date("2026-07-07T19:30Z"), "Asia/Kathmandu", {
      ...request,
      workdayOffset: 1,
      hours: {
        groups: [
          { workdays: [3], from: "09:00", to: "17:00" },
          {
            workdays: [4],
            from: "10:00",
            to: "12:00",
            second: { from: "13:00", to: "16:00" },
          },
        ],
      },
      within: { from, to },
    });
  expect(slot("08:00", "18:00")).toEqual([
    {
      timeMin: "2026-07-09T04:15:00.000Z",
      timeMax: "2026-07-09T06:15:00.000Z",
      timeZone: "Asia/Kathmandu",
    },
    {
      timeMin: "2026-07-09T07:15:00.000Z",
      timeMax: "2026-07-09T10:15:00.000Z",
      timeZone: "Asia/Kathmandu",
    },
  ]);
  expect(slot("11:45", "13:15")).toContain("didn’t check");
  expect(slot("16:00", "18:00")).toContain("didn’t check");
});

it.each(["kab free rahunga", "kab free rahungi", "ka free slot btao"])(
  "recognizes Hinglish future requests ending in %s",
  (phrase) => {
    expect(briefRequest("Kal calendar pe 30 min " + phrase)).toMatchObject({
      ...tomorrow,
      hinglish: true,
      calendar: "availability",
      gmail: false,
    });
  },
);

it("recognizes only the requested day, duration and optional hours", () => {
  expect(
    briefRequest("When am I free for 30 minutes tomorrow on my calendar?"),
  ).toMatchObject({
    ...tomorrow,
    calendar: "availability",
    gmail: false,
  });
  expect(
    briefRequest("Kal calendar pe 09:00 se 11:00 tak 30 minute kab free hain?"),
  ).toMatchObject({
    ...tomorrow,
    hinglish: true,
    hours: { from: "09:00", to: "11:00" },
  });
  expect(
    briefRequest("Aaj calendar pe 30 min ka free slot batao"),
  ).toMatchObject({ tomorrow: false });
});

it.each([
  ["2026-03-07T15:00Z", "2026-03-08T05:00:00.000Z", "2026-03-09T04:00:00.000Z"],
  ["2026-10-31T15:00Z", "2026-11-01T04:00:00.000Z", "2026-11-02T05:00:00.000Z"],
])(
  "uses the entire next local date across a clock change after %s",
  (now, timeMin, timeMax) => {
    const timeZone = "America/New_York";
    expect(openingWindows(new Date(now), timeZone, tomorrow)).toEqual([
      {
        timeMin,
        timeMax,
        timeZone,
      },
    ]);
  },
);

it("refuses a repeated clock endpoint or a date skipped by a time zone change", () => {
  expect(
    openingWindows(new Date("2026-10-31T15:00Z"), "America/New_York", {
      ...tomorrow,
      hours: { from: "01:30", to: "02:00" },
    }),
  ).toContain("skipped or repeated");
  expect(
    openingWindows(new Date("2011-12-29T14:00Z"), "Pacific/Apia", tomorrow),
  ).toContain("date is skipped");
});

it.each([
  ["2026-03-08T05:00Z", "02:15"],
  ["2026-11-01T04:00Z", "01:30"],
])("validates the second shift before reading the first on %s", (at, from) => {
  expect(
    openingWindows(new Date(at), "America/New_York", {
      ...request,
      hours: { from: "00:00", to: "00:45", second: { from, to: "05:30" } },
    }),
  ).toContain("skipped or repeated");
});

it("only offers the exact displayed single opening, never an implicit midnight", () => {
  const day = query("2027-01-01T00:00:00Z");
  const from = (busy: unknown) =>
    formatOpening(
      response(day, busy),
      day,
      tomorrow,
      Date.parse("2026-12-31T23:59Z"),
    );
  expect(from([])).not.toHaveProperty("starts");
  expect(
    from([{ start: "2027-01-01T09:00Z", end: day.timeMax }]),
  ).not.toHaveProperty("starts");
  const end = "2027-01-01T09:00Z";
  const suggestion = from([{ start: day.timeMin, end }]);
  expect(suggestion.text).toContain("9:00 AM–9:30 AM");
  expect(suggestion.starts).toEqual([Date.parse(end)]);
});

it("shows the whole usable start of tomorrow without rounding into a busy minute", () => {
  const day = query("2027-01-01T00:00:00Z");
  const answer = (busy: unknown) =>
    formatOpening(
      response(day, busy),
      day,
      tomorrow,
      Date.parse("2026-12-31T23:59Z"),
    ).text;
  expect(answer([])).toContain("clear all day");
  expect(
    answer([{ start: "2027-01-01T10:17:59Z", end: "2027-01-01T12:00Z" }]),
  ).toContain("clear until 10:17 AM");
  expect(answer([{ start: day.timeMin, end: day.timeMax }])).toContain(
    "No 30-minute opening tomorrow.",
  );
  expect(
    answer([{ start: day.timeMin, end: "2027-01-01T23:30:00Z" }]),
  ).toContain("11:30 PM–12:00 AM (Jan 2, 2027)");
});

const check = (busy: unknown, now = window.timeMin) =>
  formatOpening(response(window, busy), window, request, Date.parse(now)).text;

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
      formatOpening(response(bounds, []), bounds, request, Date.parse(timeMin))
        .text,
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

const inNewYork = (at: string, from: string, to: string, minutes = 30) =>
  openingWindows(new Date(at), "America/New_York", {
    ...request,
    minutes,
    hours: { from, to },
  });

it.each([
  ["2026-03-08T05:00Z", "02:15", "03:30"],
  ["2026-11-01T04:00Z", "00:10", "01:30"],
  ["2026-11-01T04:00Z", "01:00", "02:45"],
])(
  "requests a different time for skipped or repeated endpoints on %s",
  (at, from, to) => {
    expect(inNewYork(at, from, to)).toContain("skipped or repeated");
  },
);

it("checks the elapsed duration across spring forward instead of counting wall minutes", () => {
  const at = "2026-03-08T05:00Z";
  expect(inNewYork(at, "1:30 am", "3:30 am", 60)).toEqual([
    {
      timeMin: "2026-03-08T06:30:00.000Z",
      timeMax: "2026-03-08T07:30:00.000Z",
      timeZone: "America/New_York",
    },
  ]);
  expect(inNewYork(at, "01:30", "03:30", 61)).toContain("too short");
});

it("preserves both repeated hours when neither boundary is ambiguous", () => {
  expect(inNewYork("2026-11-01T04:00Z", "12:30am", "2:00am", 150)).toEqual([
    {
      timeMin: "2026-11-01T04:30:00.000Z",
      timeMax: "2026-11-01T07:00:00.000Z",
      timeZone: "America/New_York",
    },
  ]);
});

it("handles noon and a non-hour offset", () => {
  expect(
    openingWindows(new Date("2026-07-06T23:00Z"), "Asia/Kathmandu", {
      ...request,
      hours: { from: "12 pm", to: "12:45 pm" },
    }),
  ).toEqual([
    {
      timeMin: "2026-07-07T06:15:00.000Z",
      timeMax: "2026-07-07T07:00:00.000Z",
      timeZone: "Asia/Kathmandu",
    },
  ]);
});

it.each(["7", "2:00", "13pm", "0 am", "24:00", "12:60"])(
  "does not guess the start for %s",
  (from) => {
    expect(inNewYork("2026-07-07T04:00Z", from, "17:00")).toContain("AM or PM");
  },
);

it("uses explicit booking offsets and preserves fractions for zoned local times", () => {
  const expected = Date.parse("2026-07-07T08:30:13.510Z");
  expect(eventInstant("2026-07-07T14:00:13.510+05:30")).toBe(expected);
  expect(eventInstant("2026-07-07T14:00:13.510", "Asia/Kolkata")).toBe(
    expected,
  );
});
it.each([
  ["2026-07-07T14:00:00", undefined],
  ["2026-11-01T01:15:00", "America/New_York"],
  ["2026-03-08T02:30:00", "America/New_York"],
  ["2026-07-07T14:00:00", "Invalid/zone"],
] as const)(
  "rejects ambiguous or invalid booking times at %s",
  (instant, zone) => {
    expect(() => eventInstant(instant, zone)).toThrow();
  },
);
