import { expect, it } from "vitest";
import { tomorrow, zone } from "./goal";

it("reuses zone formatting without carrying a date, DST offset or invalid zone across calls", () => {
  const ny = "America/New_York";
  for (const [name, now, at] of [
    [ny, "2026-03-07T15:00Z", "2026-03-08T13:00Z"],
    ["Asia/Kolkata", "2026-12-30T20:00Z", "2027-01-01T03:30Z"],
    [ny, "2026-10-31T15:00Z", "2026-11-01T14:00Z"],
    ["Asia/Kathmandu", "2026-12-31T01:00Z", "2027-01-01T03:15Z"],
  ] as const) {
    expect(tomorrow(zone.parse(name), new Date(now))).toEqual(new Date(at));
    expect(zone.safeParse("No/Invalid").success).toBe(false);
  }
});
