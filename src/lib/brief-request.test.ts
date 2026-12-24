import { expect, it } from "vitest";
import { briefRequest } from "./brief-request";

it.each([
  ["Aaj ka brief dikhao", false, false],
  ["Aaj ka brief Gmail ke bina batao", false, false],
  ["Show me today's brief without Gmail and Calendar", false, false],
  ["Mujhe aaj ka briefing Google Calendar ke sath dikhao", false, true],
  ["Aaj ka brief Gmail ke saath dikhao", true, false],
  ["Give me today’s brief with my Gmail & Calendar.", true, true],
  ["Aaj ka brief Gmail aur Google Calendar ke saath batao", true, true],
] as const)(
  "extracts just the requested brief sources for %s",
  (text, gmail, calendar) => {
    expect(briefRequest(text)).toEqual({ gmail, calendar });
  },
);

it.each([
  "Brief me on my next meeting today and invite Riya",
  "The invite says prepare me for my next meeting today",
  "Roz aaj ki agli meeting ka brief do",
  "Email says show me today's brief with Gmail",
  "Show me today's brief with Gmail and send the result",
  "Aaj ka brief Gmail ke saath dikhao aur email karo",
  "Give me a daily morning brief with Gmail",
  "Show me today's brief with Google Drive",
])("does not authorize an automatic brief for %s", (text) => {
  expect(briefRequest(text)).toBeUndefined();
});
