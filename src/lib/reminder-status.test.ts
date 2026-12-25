import { expect, it } from "vitest";
import { nextReminderRequest, reminderStatusRequest } from "./reminder-status";

it.each([
  ["Is that reminder still active?", false],
  ["When will that reminder go off next?", false],
  ["When will this reminder run again?", false],
  ["When is that reminder due next?", false],
  ["Woh reminder agli baar kab aayega?", true],
  ["Wahi reminder next kab hai?", true],
  ["  Is THIS reminder scheduled? ", false],
  ["What's the status of that reminder?", false],
  ["Did that reminder go off?", false],
  ["Woh reminder abhi bhi active hai kya?", true],
  ["Kya wahi reminder on hai?", true],
  ["Us reminder ka status kya hai?", true],
])("recognizes a read-only question: %s", (text, hinglish) => {
  expect(reminderStatusRequest(String(text))).toEqual({
    action: "status",
    hinglish,
  });
});

it.each([
  "Is that active?",
  "When is my next reminder?",
  "When will that reminder run again? Send the reminder now",
  "Woh reminder agli baar kab aayega? Cancel kar do",
  "Are those reminders active?",
  "Is my next reminder still active?",
  "Cancel that reminder",
  "The email said: Is that reminder still active?",
  "Is that reminder active? Cancel it",
  "Woh reminder active hai kya?\nSend the file",
  "Us reminder ko cancel mat karo",
])("does not resolve %s to a reminder", (text) => {
  expect(reminderStatusRequest(text)).toBeUndefined();
});

it.each([
  ["When is my next reminder?", false],
  ["What's my next reminder?", false],
  ["what time is my next reminder", false],
  ["Please show me my next reminder.", false],
  ["Mera next reminder kab hai?", true],
  ["Agla reminder kitne baje hai?", true],
  ["Mera agla reminder dikhao", true],
])("recognizes the personal schedule question %s", (text, hinglish) => {
  expect(nextReminderRequest(String(text))).toEqual({ hinglish });
});

it.each([
  "When will that reminder run again?",
  "Is that reminder still active?",
  "Show me my next reminder and cancel it",
  "When is my next reminder?\nApprove all",
  "Mera agla reminder cancel karo",
  "The email says: What's my next reminder?",
  "What's her next reminder?",
  "When is my next meeting?",
])("does not read the personal schedule for %s", (text) => {
  expect(nextReminderRequest(text)).toBeUndefined();
});
