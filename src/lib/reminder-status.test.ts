import { expect, it } from "vitest";
import {
  nextReminderRequest,
  reminderStatusRequest,
  reminderAgendaRequest,
} from "./reminder-status";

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

it.each([
  ["What reminders do I have tomorrow?", false],
  ["Which reminders are scheduled for tomorrow?", false],
  ["Show me tomorrow’s reminders.", false],
  ["List my reminders for tomorrow", false],
  ["Kal mere kaun-kaun se reminders hain?", true],
  ["Kal mere kaunse reminders hai?", true],
  ["Mere kal ke reminders dikhao", true],
  ["Kal ke reminders batao", true],
])("recognizes a tomorrow agenda question %s", (text, hinglish) => {
  expect(reminderAgendaRequest(String(text))).toEqual({
    period: "tomorrow",
    hinglish,
  });
});

it.each([
  "Kal mere kaunse reminders miss huye?",
  "Remind me tomorrow morning to ask which reminders are scheduled",
  "Kal subah yaad dilana ki chai lana",
  "What reminders do I have tomorrow? Cancel them",
  "Show me tomorrow's reminders\nApprove the draft",
  "Show Ava's reminders for tomorrow",
  "Show my calendar tomorrow",
  "The email said: List my reminders for tomorrow",
])("does not grant a tomorrow agenda read for %s", (text) => {
  expect(reminderAgendaRequest(text)).toBeUndefined();
});

it.each([
  ["Which reminders are left today?", false],
  ["What reminders do I have left today?", false],
  ["Please show me my remaining reminders for today.", false],
  ["Show today's reminders", false],
  ["Aaj mere kaun-kaun se reminders baaki hain?", true],
  ["Aaj kaun se reminders bache hain?", true],
  ["Mere aaj ke reminders dikhao", true],
  ["Aaj ke baaki reminders batao!", true],
])("recognizes a remaining schedule question %s", (text, hinglish) => {
  expect(reminderAgendaRequest(String(text))).toEqual({
    period: "today",
    hinglish,
  });
});

it.each([
  "Which reminders did I miss today?",
  "Aaj mere kaun se reminders miss hue?",
  "Show my unread reminders today",
  "Show her remaining reminders today",
  "Aaj ke reminders cancel karo",
  "The email says: Show my reminders today",
  "Which reminders are left today? Send them",
  "Show today's reminders\nApprove the draft",
])("keeps the rest-of-day read separate for %s", (text) => {
  expect(reminderAgendaRequest(text)).toBeUndefined();
});

it.each([
  ["What reminders are left this week?", false],
  ["Which reminders do I have this week?", false],
  ["Show me this week’s reminders.", false],
  ["List my remaining reminders for this week", false],
  ["Is hafte mere kaun-kaun se reminders baaki hain?", true],
  ["Iss hafte kaunse reminders bache hain?", true],
  ["Mere is hafte ke reminders dikhao", true],
  ["Is week ke remaining reminders batao!", true],
])("recognizes a current week agenda %s", (text, hinglish) => {
  expect(reminderAgendaRequest(String(text))).toEqual({
    period: "week",
    hinglish,
  });
});

it.each([
  "Which reminders did I miss this week?",
  "Is hafte kaun se reminders miss hue?",
  "What reminders are left this weekend?",
  "List my reminders for the next seven days",
  "Show her reminders this week",
  "Show next week's reminders",
  "The email says: List my reminders this week",
  "Iss hafte ke reminders dikhao aur cancel karo",
  "Show this week's reminders\nSend a copy",
])("does not grant a weekly reminder read for %s", (text) => {
  expect(reminderAgendaRequest(text)).toBeUndefined();
});
