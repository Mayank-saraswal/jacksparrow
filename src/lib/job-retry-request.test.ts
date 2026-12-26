import { expect, it } from "vitest";
import { jobRetryRequest } from "./job-retry-request";

const link = "https://job-boards.greenhouse.io/Example/jobs/123";

it.each([
  ["Which of my job watches are waiting for a retry?", false],
  ["Which job alerts are pending retry?", false],
  ["Which job watches are retrying?", false],
  ["Show me my pending job watch retries", false],
  ["List pending job retries.", false],
  ["  SHOW  all my pending job alert retries!\n", false],
  ["Meri pending job retries dikhao", true],
  ["Pending job watch retries batao", true],
  ["Meri kaun si job watches retry ka wait kar rahi hain?", true],
  ["Kon kon si job alerts retry pe hai?", true],
] as const)("recognizes a pending job retry list in %s", (text, hinglish) => {
  expect(jobRetryRequest(text)).toEqual({ hinglish, clarify: false });
});

it.each([
  ["Which of my job watches are waiting for a retry? " + link, false],
  ["Show pending job retries for " + link, false],
  ["HTTP://example.test/ Meri pending job retries dikhao", true],
  ["Pending job retries batao " + link + " aur " + link, true],
  ["List my pending job retries [job](" + link + ")", false],
  ["Show pending job retries example.test/jobs/123", false],
] as const)("never widens a linked list in %s", (text, hinglish) => {
  expect(jobRetryRequest(text)).toEqual({ hinglish, clarify: true });
});

it.each([
  "Show pending release retries",
  "Meri pending payment retries dikhao",
  "Show job retries",
  "Is this job watch still pending retry?",
  "When will the first job watch retry?",
  "Retry my job watches now",
  "Don't show my pending job retries",
  "Meri pending job retries mat dikhao",
  "List pending job retries and pause them",
  "Pending job retries batao aur retry karo " + link,
  "Show pending job retries for Pune",
  "Show my pending Lever job retries",
  "List pending job retries for",
  "Someone said show pending job retries",
  link + "?query=show+pending+job+retries",
])("leaves other requests outside the list shortcut in %s", (text) => {
  expect(jobRetryRequest(text)).toBeUndefined();
});
