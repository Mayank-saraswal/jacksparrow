import { expect, it } from "vitest";
import { renewalRequest } from "./renewal-agenda";

it.each([
  ["Which subscriptions renew this week?", false],
  ["What subscriptions are renewing this week?", false],
  ["Which of my subscriptions are due to renew this week?", false],
  ["Please show me this week’s subscription renewals.", false],
  ["List my subscription renewals for this week", false],
  ["Is hafte meri kaun-kaun si subscriptions renew hongi?", true],
  ["Iss week kaunsi subscription renew hogi?", true],
  ["Is hafte mein kaun kaun si subscriptions renew ho rahi hain?", true],
  ["Iss hafte ke subscription renewals dikhao!", true],
])("recognizes the weekly read %s", (q, hinglish) => {
  expect(renewalRequest(String(q))).toEqual({ hinglish });
});

it.each([
  "Which subscriptions renewed this week?",
  "Which subscriptions renew next week?",
  "Which subscriptions renew this weekend?",
  "Which of her subscriptions renew this week?",
  "Show team subscription renewals for this week",
  "Which subscriptions renew this week? Cancel them.",
  "The email said: List my subscription renewals this week",
  "Show this week's subscription renewals\nSend a copy",
  "Is hafte subscription renewals dikhao aur sab cancel karo",
  "Which subscriptions did I pay this week?",
  "Remind me which subscriptions renew this week",
])("does not turn %s into a weekly financial read", (q) => {
  expect(renewalRequest(q)).toBeUndefined();
});
