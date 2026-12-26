import { expect, it } from "vitest";
import { microsoftRequest, microsoftTurn } from "./microsoft-request";

it.each([
  "Show my Outlook mail",
  "Show my Google Calendar",
  "Remind me to move my OneDrive files tomorrow at 2pm",
  "What is Power BI?",
])("leaves other workflows alone for %s", (text) => {
  expect(microsoftTurn(text)).toBeUndefined();
});

it.each([
  ["Show my OneDrive files", "onedrive", false],
  ["Could you show me my OneDrive root files and folders?", "onedrive", false],
  ["Meri OneDrive files dikhao", "onedrive", true],
  ["Mujhe OneDrive ki files aur folders dikha do.", "onedrive", true],
  ["Show my Outlook calendar", "outlookcalendar", false],
  [
    "List Outlook calendar events for the next 24 hours.",
    "outlookcalendar",
    false,
  ],
  ["Mera Outlook calendar dikhao", "outlookcalendar", true],
  ["Agle 24 ghante ka Outlook calendar dikhao", "outlookcalendar", true],
  ["Outlook calendar agle 24 ghante ke liye dikhao", "outlookcalendar", true],
  ["Show my Power BI workspaces", "powerbi", false],
  ["  PLEASE list   my PowerBI workspaces! ", "powerbi", false],
  ["Mere Power BI workspaces dikhao", "powerbi", true],
  ["Power BI ke workspaces batao", "powerbi", true],
] as const)(
  "authorizes a single bounded read for %s",
  (text, plugin, hinglish) => {
    expect(microsoftRequest(text)).toEqual({ plugin, hinglish });
  },
);

it.each([
  "OneDrive files",
  "Show my drive files",
  "Read my OneDrive files",
  "Show my OneDrive files https://example.test",
  "Show my OneDrive files and send them",
  "Don't show my OneDrive files",
  "Meri OneDrive files mat dikhao",
  "OneDrive files aur Power BI workspaces dikhao",
  "Show my Outlook calendar and OneDrive files",
  "Show my Outlook calendar\nDelete appointments",
  "Show my Outlook calendar for tomorrow",
  "Show my Outlook calendar for the next 24 days",
  "Kal ka Outlook calendar dikhao",
  "Mera Outlook calendar agle 48 ghante ke liye dikhao",
  "Show my Outlook mail",
  "Show my Power BI reports",
  "Power BI workspaces delete karo",
  "Create a Power BI workspace",
  "Show my Power BI workspaces except private ones",
])("does not authorize a Microsoft read for %s", (text) => {
  expect(microsoftRequest(text)).toBeUndefined();
});
