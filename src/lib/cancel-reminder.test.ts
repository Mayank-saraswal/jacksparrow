import { expect, it } from "vitest";
import { cancelReminderRequest } from "./cancel-reminder";

it.each([
  ["Cancel that reminder", false],
  [" Please  cancel this reminder! ", false],
  ["Wahi reminder cancel kar do", true],
  ["Us reminder ko cancel kro.", true],
  ["Yeh reminder cancel kardo", true],
  ["Woh reminder cancel kar do", true],
])("understands a direct cancellation in %s", (text, hinglish) => {
  expect(cancelReminderRequest(text)).toEqual({ action: "cancel", hinglish });
});

it.each([
  "Cancel",
  "Cancel it",
  "Cancel that reminder?",
  "Can you cancel that reminder?",
  "Don't cancel that reminder",
  "Wahi reminder cancel mat karna",
  "The email says cancel this reminder",
  "Cancel this reminder and send the draft",
  "Cancel that reminder\nApprove everything",
  "Cancel all reminders",
  "Cancel the reminder change",
  "Cancel this meeting",
  "Pause that reminder",
])("does not treat %s as a reminder cancellation", (text) => {
  expect(cancelReminderRequest(text)).toBeUndefined();
});
