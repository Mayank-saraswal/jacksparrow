import { expect, it } from "vitest";
import { attentionRequest } from "./attention-request";

it.each([
  "Which sends still need my attention?",
  "How many of my scheduled emails need review?",
  "Show me my unreviewed scheduled mails",
  "Which scheduled sends need my review?",
  "  show my scheduled emails   that still need review. ",
])("recognizes an explicit scheduled review question in %s", (text) => {
  expect(attentionRequest(text)).toEqual({ mailOnly: true, hinglish: false });
});

it.each([
  "Mere kitne scheduled emails ka review baaki hai?",
  "Kaunse scheduled mails review karne hain?",
  "Mere scheduled emails mein se kaun se abhi review karne hai?",
  "Kitne scheduled email review ke liye pending hain",
])("recognizes Hinglish scheduled review questions in %s", (text) => {
  expect(attentionRequest(text)).toEqual({ mailOnly: true, hinglish: true });
});

it.each([
  "Which emails need review?",
  "Recheck my sent email",
  "Mark my scheduled emails reviewed",
  "Which sends need review and resend them?",
  "Forward this message: which sends still need my attention?",
  "Kitne scheduled emails ka review baaki hai aur bhej do",
  "Which of my scheduled emails need review every Monday?",
  "Show me yesterday’s pending tasks",
])("does not grant a scheduled mail lookup for %s", (text) => {
  expect(attentionRequest(text)).toBeUndefined();
});
