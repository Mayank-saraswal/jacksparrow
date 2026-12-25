import { expect, it } from "vitest";
import { recapRequest, recapWindow } from "./reminder-recap";

it.each([
  ["Which reminders did I miss?", "recent", false],
  ["What reminders have I missed in the last 24 hours?", "recent", false],
  ["Kal maine kaun se reminders miss kiye?", "yesterday", true],
  ["Show me my missed reminders today!", "today", false],
  ["Show my unread reminders yesterday", "yesterday", false],
  ["Kal mere kaunse reminders miss huye?", "yesterday", true],
  ["Aaj kaun se reminders miss hue?", "today", true],
  ["Mere kaun se reminders miss ho gaye?", "recent", true],
] as const)("recognizes the reminder recap in %s", (text, period, hinglish) => {
  expect(recapRequest(text)).toEqual({ period, hinglish });
});
it.each([
  "Which reminders did I miss and send them to Zoe?",
  "The email says show my unread reminders",
  "Show my missed reminders every Monday",
  "Kal kaun se reminders hain?",
  "Aaj reminders miss hue toh batao",
  "Show unread emails",
])("does not authorize a reminder recap for %s", (text) => {
  expect(recapRequest(text)).toBeUndefined();
});
it.each([
  [
    "America/New_York",
    "2026-03-09T08:00Z",
    "2026-03-08T05:00Z",
    "2026-03-09T04:00Z",
  ],
  [
    "Asia/Kolkata",
    "2026-01-01T02:00Z",
    "2025-12-30T18:30Z",
    "2025-12-31T18:30Z",
  ],
  [
    "America/Sao_Paulo",
    "2018-11-05T10:00Z",
    "2018-11-04T03:00Z",
    "2018-11-05T02:00Z",
  ],
])("uses actual local day boundaries in %s", (zone, now, from, until) => {
  expect(recapWindow("yesterday", new Date(now), zone)).toEqual({
    gte: new Date(from),
    lt: new Date(until),
  });
});
