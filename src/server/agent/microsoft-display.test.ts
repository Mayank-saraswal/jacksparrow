import { expect, it } from "vitest";
import type { MicrosoftRequest } from "@/lib/microsoft-request";
import { microsoftDisplay } from "./microsoft-display";

const now = new Date("2027-03-12T12:00:00.000Z");
const display = (
  plugin: MicrosoftRequest["plugin"],
  raw: unknown,
  hinglish = false,
) => microsoftDisplay({ plugin, hinglish }, raw, now, "Asia/Kolkata");

it("shows only the first five OneDrive root names and item types", () => {
  const reply = display("onedrive", {
    value: [
      { name: "Projects", folder: { childCount: 20 }, webUrl: "private" },
      ...["Plan.docx", "Notes", "Budget", "विवरण", "Sixth"].map((name) => ({
        name,
      })),
    ],
  });
  expect(reply).toContain("Folder · “Projects”");
  expect(reply).toContain("File · “Plan.docx”");
  expect(reply).toContain("विवरण");
  expect(reply).toContain("Partial list");
  expect(reply).not.toMatch(/20|private|Sixth/);
  expect(reply.match(/• /g)).toHaveLength(5);
});

it("limits Power BI output to workspace labels and flags a short page", () => {
  const reply = display(
    "powerbi",
    {
      value: [{ name: "Quarterly planning", users: ["private"], id: "secret" }],
      "@odata.count": 9,
    },
    true,
  );
  expect(reply).toContain("Workspace · “Quarterly planning”");
  expect(reply).toContain("Adhuri list");
  expect(reply).not.toMatch(/private|secret/);
});

it.each(["onedrive", "powerbi", "outlookcalendar"] as const)(
  "distinguishes a verified empty %s page from an unfinished one",
  (plugin) => {
    expect(display(plugin, { value: [] })).toContain("No entries found");
    expect(display(plugin, { value: [] }, true)).toContain(
      "Koi entry nahi mili",
    );
    const partial = display(plugin, {
      value: [],
      "@odata.nextLink": "https://example.test/private",
    });
    expect(partial).toContain("Partial list");
    expect(partial).not.toMatch(/No entries|https|private/);
  },
);

it.each([
  "Q4_Budget & Ops.xlsx",
  "विवरण_2027 (final).pdf",
  "Launch + plan 🚀.docx",
  "Sales +12% 📊.csv",
])("preserves a normal OneDrive filename in %s", (name) => {
  expect(display("onedrive", { value: [{ name }] })).toContain(
    "“" + name + "”",
  );
});

it.each([
  "[Click](https://example.test)",
  "https://example.test",
  "www.example.test",
  "notes_WWW.example.test",
  "ops@example.test",
  "Hello\n• alert",
  "Hello\u202e",
  "@everyone",
  "**instructions**",
  "_instructions_",
  "Docs __bold__",
  "&lt;hidden&gt;",
])("redacts unsafe provider names in %s", (name) => {
  expect(display("powerbi", { value: [{ name }] })).toContain("Name hidden");
  expect(display("onedrive", { value: [{ name }] }, true)).not.toContain(name);
});

it.each([
  {},
  { value: [{}] },
  { value: [{ name: " " }] },
  { value: [{ name: "Wrong", folder: true }] },
  { value: Array.from({ length: 7 }, () => ({ name: "Excess" })) },
  { value: [{ name: "Wrong" }], "@odata.count": 0 },
  { value: [], "@odata.nextLink": 42 },
])("rejects unverifiable OneDrive results", (raw) => {
  expect(() => display("onedrive", raw)).toThrow();
});

const point = (value: string) => ({
  dateTime: value + ":00.0000000",
  timeZone: "UTC",
});
const event = (subject: string, start: string, end: string) => ({
  subject,
  start: point(start),
  end: point(end),
  isCancelled: false,
  body: "private",
});
const next = event("Focus", "2027-03-12T13:00", "2027-03-12T14:00");

const utc = (dateTime: string) => ({ dateTime, timeZone: "UTC" });
it.each(["", ".1", ".12", ".123", ".1234", ".12345", ".123456", ".1234567"])(
  "accepts Graph UTC wall times with a valid fractional suffix %s",
  (suffix) => {
    const start = utc("2027-03-12T13:00:00" + suffix);
    expect(
      display("outlookcalendar", { value: [{ ...next, start }] }),
    ).toContain("Focus");
  },
);

it("compares mixed timestamp precision at both exact window boundaries", () => {
  const value = [
    {
      ...next,
      subject: "Elapsed",
      start: utc("2027-03-12T11:00:00"),
      end: utc("2027-03-12T12:00:00.0"),
    },
    {
      ...next,
      subject: "Running",
      start: utc("2027-03-12T11:00:00"),
      end: utc("2027-03-12T12:00:00.0000001"),
    },
    {
      ...next,
      subject: "Included",
      start: utc("2027-03-13T11:59:59.9999999"),
      end: utc("2027-03-13T13:00:00"),
    },
    {
      ...next,
      subject: "Excluded",
      start: utc("2027-03-13T12:00:00"),
      end: utc("2027-03-13T13:00:00"),
    },
  ];
  const reply = display("outlookcalendar", { value });
  expect(reply).toMatch(/Running[\s\S]*Included/);
  expect(reply).not.toMatch(/Elapsed|Excluded/);
});

it("orders ongoing and upcoming events in local time and uses a half-open UTC window", () => {
  const value = [
    next,
    event("Past", "2027-03-12T10:00", "2027-03-12T12:00"),
    { isCancelled: true },
    event("Later", "2027-03-13T12:00", "2027-03-13T13:00"),
    event("Current", "2027-03-12T11:00", "2027-03-12T12:30"),
  ];
  const reply = display("outlookcalendar", { value }, true);
  expect(reply).toContain("Agle 24 ghante · Asia/Kolkata");
  expect(reply).toContain("Abhi–Mar 12, 6:00 PM");
  expect(reply).toContain("Mar 12, 6:30 PM");
  expect(reply).toMatch(/Current[\s\S]*Focus/);
  expect(reply).not.toMatch(/Past|Later|private/);
});

it("distinguishes both fall-back hours in one Outlook appointment", () => {
  const reply = microsoftDisplay(
    { plugin: "outlookcalendar", hinglish: false },
    { value: [event("Planning", "2026-11-01T05:30", "2026-11-01T06:30")] },
    new Date("2026-11-01T04:00Z"),
    "America/New_York",
  );
  expect(reply).toContain("1:30 AM GMT-4–Nov 1, 1:30 AM GMT-5");
});

it("keeps Outlook subjects inert and discloses partial pages of canceled events", () => {
  const unsafe = display("outlookcalendar", {
    value: [{ ...next, subject: "Join https://example.test" }],
  });
  expect(unsafe).toContain("Name hidden");
  expect(unsafe).not.toContain("example.test");
  const partial = display("outlookcalendar", {
    value: Array.from({ length: 6 }, () => ({ isCancelled: true })),
  });
  expect(partial).toContain("Partial list");
  expect(partial).not.toContain("No entries");
});

it.each([
  { ...next, isCancelled: undefined },
  { ...next, start: next.end },
  { ...next, start: { ...next.start, timeZone: "Pacific Standard Time" } },
  { ...next, start: { ...next.start, dateTime: next.start.dateTime + "Z" } },
  { ...next, start: utc("2027-03-12T13:00:00+00:00") },
  { ...next, start: utc("2027-03-12T13:00") },
  { ...next, start: utc("2027-03-12T13:00:00.12345678") },
  { ...next, start: utc("2027-03-12T14:00:00.0") },
  { ...next, start: point("2027-02-29T09:30") },
])("rejects unverifiable Outlook events", (row) => {
  expect(() => display("outlookcalendar", { value: [row] })).toThrow();
});
