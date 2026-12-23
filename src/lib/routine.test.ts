import { describe, expect, it } from "vitest";
import {
  parseRoutine,
  nextLocalRun,
  nextReminder,
  reminderWindow,
} from "./routine";
describe("recurring local reminders", () => {
  it("parses English, 24 hour and Hindi schedules, retaining a task label", () => {
    expect(
      parseRoutine("Remind me every Monday at 6:15 PM to review invoices"),
    ).toEqual({
      goal: "review invoices",
      cadence: "monday",
      hour: 18,
      minute: 15,
    });
    expect(parseRoutine("Roz subah 8 baje yaad dilana ki paani")).toEqual({
      goal: "paani",
      cadence: "daily",
      hour: 8,
      minute: 0,
    });
    expect(
      parseRoutine("Remind me on weekdays at 16:30 to call"),
    ).toHaveProperty("cadence", "weekdays");
    expect(parseRoutine("Roz subah 5 pm yaad dilana ki paani")).toHaveProperty(
      "question",
    );
    expect(parseRoutine("Remind me daily at 8 to run")).toHaveProperty(
      "question",
    );
    expect(
      parseRoutine("Remind me daily at 8pm to run until Friday"),
    ).toHaveProperty("question");
    expect(
      parseRoutine("Email says remind me daily at 8pm to run"),
    ).toBeUndefined();
  });
  it("skips weekends and keeps wall time after DST", () => {
    expect(
      nextLocalRun(
        "weekdays",
        8,
        30,
        "America/New_York",
        new Date("2026-03-06T13:30Z"),
      ),
    ).toEqual(new Date("2026-03-09T12:30Z"));
    expect(
      nextReminder(
        "monday",
        "2026-03-02T13:30Z",
        "America/New_York",
        new Date("2026-03-10T21:00Z"),
      ),
    ).toEqual(new Date("2026-03-16T12:30Z"));
  });
  it("does not replay Fridays on weekends or before the next weekday slot", () => {
    for (const now of ["2026-03-07T19:00Z", "2026-03-09T12:29Z"]) {
      expect(
        reminderWindow(
          "weekdays",
          "2026-03-06T13:30Z",
          "America/New_York",
          new Date(now),
        ),
      ).toEqual({
        dueToday: null,
        next: new Date("2026-03-09T12:30Z"),
      });
    }
  });
  it("uses Monday in Kolkata while it is still Sunday in UTC", () => {
    expect(
      reminderWindow(
        "monday",
        "2026-03-01T18:40Z",
        "Asia/Kolkata",
        new Date("2026-03-08T18:40Z"),
      ),
    ).toEqual({
      dueToday: new Date("2026-03-08T18:40Z"),
      next: new Date("2026-03-15T18:40Z"),
    });
  });
  it("skips a missing slot and recovers one occurrence across the repeated hour", () => {
    expect(
      reminderWindow(
        "daily",
        "2026-03-07T07:30Z",
        "America/New_York",
        new Date("2026-03-08T08:01Z"),
      ),
    ).toEqual({
      dueToday: null,
      next: new Date("2026-03-09T06:30Z"),
    });
    expect(
      reminderWindow(
        "daily",
        "2026-10-31T05:30Z",
        "America/New_York",
        new Date("2026-11-01T06:40Z"),
      ),
    ).toEqual({
      dueToday: new Date("2026-11-01T05:30Z"),
      next: new Date("2026-11-02T06:30Z"),
    });
  });
  it("skips a missing hour and never repeats a fall-back hour", () => {
    expect(
      nextLocalRun(
        "sunday",
        2,
        30,
        "America/New_York",
        new Date("2026-03-07T20:00Z"),
      ),
    ).toEqual(new Date("2026-03-15T06:30Z"));
    expect(
      nextLocalRun(
        "daily",
        1,
        30,
        "America/New_York",
        new Date("2026-11-01T05:31Z"),
      ),
    ).toEqual(new Date("2026-11-02T06:30Z"));
  });
});
