import { expect, it } from "vitest";
import { reminderStatusRequest } from "./reminder-status";

it.each([
  ["Is that reminder still active?", false],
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
