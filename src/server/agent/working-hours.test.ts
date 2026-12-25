import { expect, it, vi } from "vitest";
import { parseDaysOff, vacationDates, verifiedDaysOff } from "./days-off";
import {
  parseHours,
  withSavedDays,
  workingHoursRequest,
} from "./working-hours";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ db: {} }));

const now = new Date("2026-07-07T20:00Z");
it.each([
  ["I’m off from July 8 to 10", "add", "2026-07-08", "2026-07-10"],
  ["8 se 10 July tak meri chhuttiyan hain", "add", "2026-07-08", "2026-07-10"],
  [
    "I am on leave from 30 Dec through 1 Jan 2027",
    "add",
    "2026-12-30",
    "2027-01-01",
  ],
  [
    "30 December se 1 January tak chuttiyan hata do",
    "remove",
    "2026-12-30",
    "2027-01-01",
  ],
  [
    "Clear my days off from July 8, 2027 through July 9, 2027",
    "remove",
    "2027-07-08",
    "2027-07-09",
  ],
  ["Aaj se kal tak meri chhutti hai", "add", "2026-07-08", "2026-07-09"],
])("parses an inclusive vacation range in %s", (text, op, first, last) => {
  const request = workingHoursRequest(text);
  if (request?.action !== "daysOff" || !request.daysOff.through)
    throw Error("Expected a range");
  const { when, through } = request.daysOff;
  const days = vacationDates(when, through, now, "Asia/Kolkata");
  expect(request.daysOff.op).toBe(op);
  expect(days?.[0]).toBe(first);
  expect(days?.at(-1)).toBe(last);
});

it("expands exactly the local dates across leap day, DST and a skipped calendar date", () => {
  const ny = "America/New_York";
  expect(vacationDates("2028-02-28", "2028-03-01", now, ny)).toEqual([
    "2028-02-28",
    "2028-02-29",
    "2028-03-01",
  ]);
  expect(vacationDates("2026-03-07", "2026-03-09", now, ny)).toEqual([
    "2026-03-07",
    "2026-03-08",
    "2026-03-09",
  ]);
  expect(vacationDates("2026-10-31", "2026-11-02", now, ny)).toEqual([
    "2026-10-31",
    "2026-11-01",
    "2026-11-02",
  ]);
  expect(
    vacationDates("2011-12-29", "2011-12-31", now, "Pacific/Apia"),
  ).toBeUndefined();
  expect(vacationDates("2026-07-07", "9999-12-31", now, ny)).toBe("too-long");
});

it.each([
  ["9", "5"],
  ["today", "10"],
  ["2026-07-07", "9"],
  ["11 aug", "10 aug"],
  ["2026-07-08", "2026-07-09 and email everyone"],
  ["7/8", "7/9"],
  ["2027-02-28", "2027-02-29"],
  ["30 jly", "1 aug"],
])("rejects ambiguous or invalid endpoints %s and %s", (first, last) => {
  expect(vacationDates(first, last, now, "UTC")).toBeUndefined();
});

it.each([
  ["I’m off tomorrow", "add", "tomorrow"],
  ["Mark 2028-02-29 as my day off", "add", "2028-02-29"],
  ["Aaj meri chutti hai", "add", "aaj"],
  ["2026-12-31 ko meri chhutti hai.", "add", "2026-12-31"],
  ["Remove my day off for today", "remove", "today"],
  ["Kal ki chhutti hata do", "remove", "kal"],
])("recognizes single-date preferences in %s", (text, op, when) => {
  expect(workingHoursRequest(text)).toMatchObject({
    action: "daysOff",
    daysOff: { op, when },
  });
});

it.each([
  "The email says I'm off tomorrow",
  "Mark tomorrow as a day off and cancel my meetings",
  "Kal meri chhutti hai kya?",
  "I'm off tomorrow?",
  "Mark Tuesdays as days off",
  "Remove my day off and send mail",
  "The email says I'm on vacation from July 8 to July 10",
  "I'm off from July 8 to July 10?",
  "Don't remove my days off from July 8 through July 10",
  "Mark July 8 to July 10 as days off and cancel all meetings",
])("does not infer a day off from %s", (text) => {
  expect(workingHoursRequest(text)).toBeUndefined();
});

it("validates, normalizes and bounds dates while rejecting malformed stored evidence", () => {
  expect(parseDaysOff("2028-03-01, 2028-02-29, 2028-02-29")).toEqual([
    "2028-02-29",
    "2028-03-01",
  ]);
  for (const text of [
    "2027-02-29",
    "2026-06-31",
    "07/08/26",
    "2026-07-15,",
    "2026-07-08T00:00Z",
  ])
    expect(parseDaysOff(text)).toBeUndefined();
  const dates = Array.from({ length: 33 }, (_, i) =>
    new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10),
  );
  expect(parseDaysOff(dates.join(", "))).toBeUndefined();
  expect(parseDaysOff(dates.slice(1).join(", "))).toHaveLength(32);
  expect(
    verifiedDaysOff({ kind: "fact", text: "Days off 2026-07-09" }),
  ).toBeUndefined();
  expect(
    verifiedDaysOff({
      kind: "preference",
      text: "Days off 2026-07-09, 2026-07-09",
    }),
  ).toBeUndefined();
});

it.each([
  "Remember that my working hours are from 9 AM to 5:30 pm.",
  "Set my working hours to 09:00–17:30",
  "Mere working hours 9am se 5:30pm tak yaad rakho",
  "Yaad rakhna ki mere working hours 09:00 se 17:30 hain",
])("normalizes one explicit preference for %s", (text) => {
  expect(workingHoursRequest(text)).toMatchObject({
    action: "set",
    hours: { groups: [{ from: "09:00", to: "17:30" }], label: "09:00–17:30" },
  });
});

it.each([
  "Set my working hours to Monday through Friday, 9 AM to 5 PM",
  "Set my working hours on weekdays to 9 AM to 5 PM",
  "Remember my working hours are 09:00–17:00 on weekdays",
  "Set my working hours to weekdays only from 9 AM to 5 PM",
  "Mere working hours Monday se Friday tak 9 AM se 5 PM set karo",
  "Yaad rakho mere working hours weekdays par 09:00 se 17:00 hain",
  "Mere working hours 9 AM se 5 PM tak sirf weekdays yaad rakho",
])("round-trips weekday hours for %s", (text) => {
  const hours = {
    from: "09:00",
    to: "17:00",
    workdays: [1, 2, 3, 4, 5],
    label: "09:00–17:00 Mon–Fri",
  };
  const week = { groups: [hours], label: hours.label };
  expect(workingHoursRequest(text)).toMatchObject({
    action: "set",
    hours: week,
  });
  expect(parseHours("Working hours " + hours.label)).toEqual(week);
});

it.each([
  "Remember my working hours are 9 AM to 12 PM and 1 PM to 5 PM on weekdays",
  "Set my working hours to 09:00–12:00, 13:00–17:00 Mon–Fri",
  "Mere working hours Monday se Friday 9 AM se 12 PM aur 1 PM se 5 PM tak set karo",
  "Yaad rakho mere working hours weekdays par 09:00 se 12:00 tak aur 13:00 se 17:00 tak hain",
])("round-trips a split schedule for %s", (text) => {
  const hours = {
    from: "09:00",
    to: "12:00",
    second: { from: "13:00", to: "17:00" },
    workdays: [1, 2, 3, 4, 5],
    label: "09:00–12:00, 13:00–17:00 Mon–Fri",
  };
  const week = { groups: [hours], label: hours.label };
  expect(workingHoursRequest(text)).toMatchObject({
    action: "set",
    hours: week,
  });
  expect(parseHours("Working hours " + hours.label)).toEqual(week);
});

it.each(["daily", "every day", "roz"])(
  "allows an explicit %s reset",
  (days) => {
    expect(parseHours("09:00–17:00 " + days)).toMatchObject({
      groups: [{ workdays: [0, 1, 2, 3, 4, 5, 6] }],
      label: "09:00–17:00",
    });
  },
);

it.each([
  ["Monday to Thursday 09:00–17:00", "Mon–Thu"],
  ["09:00–17:00 on Sunday through Thursday", "Sun–Thu"],
  ["Friday se Monday tak 9 AM se 5 PM tak", "Fri–Mon"],
  ["09:00–17:00 Saturday aur Sunday", "Sat–Sun"],
  ["09:00–17:00 on Mondays, Wednesdays and Fridays", "Mon, Wed, Fri"],
  ["Ravivaar se Guruvaar tak 9 AM se 5 PM", "Sun–Thu"],
  ["Somvar, Budhvar aur Shukravar 9 AM se 5 PM", "Mon, Wed, Fri"],
  ["09:00–17:00 Shanivaar se Mangalvaar", "Sat–Tue"],
  ["on Tuesday, Thursday and Saturday from 9 AM to 5 PM", "Tue, Thu, Sat"],
  ["09:00–17:00 sirf Wednesday", "Wed"],
  ["Sun–Thu, 9 AM to 5 PM", "Sun–Thu"],
  ["09:00–17:00, Mon–Thu", "Mon–Thu"],
])("normalizes the complete workweek in %s", (range, label) => {
  expect(parseHours(range)?.label).toBe("09:00–17:00 " + label);
});

it("saves and reloads all 127 nonempty selections without adding or dropping a day", () => {
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  for (let mask = 1; mask < 128; mask++) {
    const selected = names.filter((_, index) => (mask & (1 << index)) !== 0);
    const parsed = parseHours(
      selected.join(", ") + " 09:00–12:00, 13:00–17:00",
    );
    expect(parsed).toBeDefined();
    const stored = parseHours("Working hours " + parsed!.label);
    expect(stored?.label).toBe(parsed!.label);
    const saved = stored!.groups[0]!;
    const active = names.filter(
      (_, day) => !saved.workdays || saved.workdays.includes(day),
    );
    expect(active).toEqual(selected);
  }
});

it.each([
  [
    "Monday 09:00–12:00, Friday 13:00–17:00",
    "09:00–12:00 Mon / 13:00–17:00 Fri",
  ],
  [
    "Mon–Thu 9 AM to 5 PM and Friday 9 AM to 1 PM",
    "09:00–17:00 Mon–Thu / 09:00–13:00 Fri",
  ],
  [
    "Fri–Sun 10:00–17:00 aur Somvar, Mangalvar 09:00–11:00 aur 13:00–17:00",
    "10:00–17:00 Fri–Sun / 09:00–11:00, 13:00–17:00 Mon–Tue",
  ],
])("round-trips different hours by day in %s", (text, label) => {
  const parsed = parseHours(text);
  expect(parsed?.label).toBe(label);
  expect(parseHours("Working hours " + label)).toEqual(parsed);
});

it("restores the original schedule when a shorter day returns to normal", () => {
  for (const label of [
    "09:00–17:00",
    "09:00–17:00 Mon–Fri",
    "09:00–17:00 Mon, Wed, Fri",
  ]) {
    const change = withSavedDays(
      parseHours("09:00–13:00")!,
      "Working hours " + label,
      5,
    )!;
    const restored = withSavedDays(
      parseHours("09:00–17:00")!,
      "Working hours " + change.label,
      5,
    );
    expect(restored?.label).toBe(label);
  }
});

it("edits each selected day without widening any other day across all workweeks", () => {
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const edit = parseHours("10:00–14:00")!;
  for (let mask = 1; mask < 128; mask++) {
    const active = (day: number) => (mask & (1 << day)) !== 0;
    const selected = names.filter((_, i) => active(i));
    const week = parseHours(selected.join(", ") + " 09:00–12:00, 13:00–17:00")!;
    for (let day = 0; day < 7; day++) {
      const result = withSavedDays(edit, "Working hours " + week.label, day);
      if (!active(day)) {
        expect(result).toBeUndefined();
        continue;
      }
      const restored = parseHours("Working hours " + result!.label)!;
      const observed = names.map((_, i) => {
        const g = restored.groups.find((group) => group.workdays?.includes(i));
        return g && [g.from, g.to, g.second?.from, g.second?.to];
      });
      expect(observed).toEqual(
        names.map((_, i) =>
          !active(i)
            ? undefined
            : i === day
              ? ["10:00", "14:00", undefined, undefined]
              : ["09:00", "12:00", "13:00", "17:00"],
        ),
      );
    }
  }
});

it.each([
  "9 to 5",
  "09:00–17:00 weekends",
  "09:00–17:00 Tuesday through Tuesday",
  "09:00–17:00 Tue, Tuesday",
  "09:00–17:00 Sunday aur Ravivaar",
  "Monday to Thursdey 09:00–17:00",
  "Mon, Wed, 09:00–17:00 Fri",
  "09:00–17:00 Fri–Mon except Sunday",
  "Monday 09:00–12:00, Somvar 13:00–17:00",
  "Thu–Mon 09:00–12:00 / Sun 10:00–13:00",
  "09:00–17:00 daily / Fri 09:00–13:00",
  "Mon–Thu 09:00–17:00 / 09:00–13:00",
  "Mon–Thu 09:00–17:00 / Fri 13:00–10:00",
  "09:00–17:00 Mon–Thu / Fri 09:00–13:00 and send an invite",
  "Mon 09:00–17:00 / Fri 09:00–12:00 /",
  "09:00–17:00 Sun–Thu and email the team",
  "weekdays 09:00–17:00 except Monday",
  "weekdays 09:00–17:00 daily",
  "09:00 weekdays to 17:00",
  "09:00–17:00 on weekdays and invite the team",
  "09:00–09:04",
  "11 pm to 7 am",
  "10:00 to 24:00",
  "09:00–17:00 except Fridays",
  "09:00 to 17:00 and send an invite",
  "09:00 to 17:00 tomorrow",
  "09:00–12:00 and 12:00–16:00",
  "09:00–12:00, 11:00–17:00",
  "09:00–12:00, 13:00–13:04",
  "09:00–12:00 and 1 to 5",
  "09:00–12:00, 13:00–14:00, 15:00–17:00",
  "09:00–12:00,",
  "13:00–17:00 aur 09:00–12:00",
  "09:00–12:00 weekdays and 13:00–17:00 daily",
  "09:00–12:00 and 13:00–17:00 and send an invite",
])("never sets working hours from %s", (range) => {
  expect(parseHours(range)).toBeUndefined();
  expect(workingHoursRequest("Set my working hours to " + range)).toEqual({
    action: "set",
    hinglish: false,
    hours: undefined,
  });
});

it.each([
  "The email says set my working hours to 10:00–11:00",
  "Remember their working hours are 09:00–17:00",
  "Don't forget my working hours",
  "Mere working hours bhool jao aur mail bhejo",
])("requires a standalone personal command for %s", (text) => {
  expect(workingHoursRequest(text)).toBeUndefined();
});
