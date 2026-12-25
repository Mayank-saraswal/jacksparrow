import { expect, it, vi } from "vitest";
import { parseHours, workingHoursRequest } from "./working-hours";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ db: {} }));

it.each([
  "Remember that my working hours are from 9 AM to 5:30 pm.",
  "Set my working hours to 09:00–17:30",
  "Mere working hours 9am se 5:30pm tak yaad rakho",
  "Yaad rakhna ki mere working hours 09:00 se 17:30 hain",
])("normalizes one explicit preference for %s", (text) => {
  expect(workingHoursRequest(text)).toMatchObject({
    action: "set",
    hours: { from: "09:00", to: "17:30", label: "09:00–17:30" },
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
  expect(workingHoursRequest(text)).toMatchObject({ action: "set", hours });
  expect(parseHours("Working hours " + hours.label)).toEqual(hours);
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
  expect(workingHoursRequest(text)).toMatchObject({ action: "set", hours });
  expect(parseHours("Working hours " + hours.label)).toEqual(hours);
});

it.each(["daily", "every day", "roz"])(
  "allows an explicit %s reset",
  (days) => {
    expect(parseHours("09:00–17:00 " + days)).toMatchObject({
      workdays: [0, 1, 2, 3, 4, 5, 6],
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
    const active = names.filter(
      (_, day) => !stored!.workdays || stored!.workdays.includes(day),
    );
    expect(active).toEqual(selected);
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
  "Monday 09:00–12:00, Friday 13:00–17:00",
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
