import { expect, it } from "vitest";
import { linkedJobRetry, linkedJobRetryChoice } from "./linked-job-retry";

const link = "https://job-boards.greenhouse.io/Example/jobs/123";
const job = { board: "greenhouse", company: "Example", jobId: "123" };
const id = "f059b275-9a09-4af6-ba5e-88490eaa518c";
const lever = "https://jobs.lever.co/Orbit/" + id;
const eu = "https://jobs.eu.lever.co/Orbit/" + id;

it.each([
  ["When will this job retry? " + link, false],
  [link + " Is this job retry pending?", false],
  ["Is this job retry still pending? " + link, false],
  ["Is the retry for this job still pending? " + link, false],
  ["  WHEN will this job  WATCH retry:\n" + link, false],
  [link + " Is job ka retry kab hoga?", true],
  ["Is job ka retry pending hai? " + link, true],
  [link + " Kya is job ka retry abhi bhi pending hai?", true],
  ["Iss job ka retry abhi bhi pending hai? " + link, true],
] as const)("keeps the condition unspecified in %s", (text, hinglish) => {
  expect(linkedJobRetry(text)).toStrictEqual({ hinglish, job });
});

it.each([
  [
    lever + "/apply?region=eu When will the general job watch retry?",
    "lever",
    false,
  ],
  [
    "Is job ka general retry kab hoga? " + eu + "?region=global",
    "lever-eu",
    true,
  ],
] as const)("uses the posting host in %s", (text, board, hinglish) => {
  expect(linkedJobRetry(text)).toStrictEqual({
    hinglish,
    job: { board, company: "Orbit", jobId: id },
    condition: "general",
  });
});

it.each([
  ["When will the Pune listing alert retry?", "Pune", "listed", false],
  ["When will the Pune removal alert retry?", "Pune", "removed", false],
  ["Pune wale listing alert ka retry kab hoga?", "Pune", "listed", true],
  ["Pune wale removal alert ka retry kab hoga?", "Pune", "removed", true],
  [
    "When will the Portland, OR listing alert retry?",
    "Portland, OR",
    "listed",
    false,
  ],
  [
    "São  Paulo wale REMOVAL alert ka retry kab hai?",
    "São Paulo",
    "removed",
    true,
  ],
] as const)("keeps one literal alert in %s", (text, label, mode, hinglish) => {
  const url = link + "?city=Goa&mode=general";
  for (const request of [text + " " + url, url + " " + text]) {
    expect(linkedJobRetry(request)).toStrictEqual({
      hinglish,
      job,
      condition: { label, mode },
    });
  }
});

it.each([
  ["When will this job retry?", false],
  ["Is job ka retry pending hai?", true],
  ["When will this job retry? " + link.replace("https:", "http:"), false],
  ["Is job ka retry kab hoga? jobs.lever.co/Orbit/" + id, true],
  [
    "When will this job retry? " +
      lever.replace("lever.co", "lever.co.invalid"),
    false,
  ],
  ["When will this job retry? [job](" + link + ")", false],
  ["When will this " + link + " job retry?", false],
  [link + " Is job ka retry kab hoga? " + link, true],
  ["When will the general job watch retry? " + eu + " or " + lever, false],
  ["Is job ka general retry kab hoga? " + lever + " aur " + eu, true],
  ["When will this job retry? " + lever + "?ref=app," + eu, false],
  ["When will the listing alert retry? " + link, false],
  ["When will the Pune or Delhi removal alert retry? " + link, false],
  [link + " Delhi aur Pune wale listing alert ka retry kab hoga?", true],
  ["When will the " + "a".repeat(81) + " listing alert retry? " + link, false],
] as const)("clarifies without selecting a posting in %s", (text, hinglish) => {
  expect(linkedJobRetry(text)).toMatchObject({ hinglish, job: undefined });
});

it.each([
  link,
  link + "?q=When+will+this+job+retry",
  "When will the second job retry? " + link,
  "Doosri wali job ka retry kab hoga?",
  "When will the first one retry?",
  "Show my pending job retries",
  "Retry this job now " + link,
  "Is job ka retry abhi karo " + link,
  "When will this job retry and pause it? " + link,
  "Is job ka retry kab hoga? Aur abhi chalao " + link,
  "When will this job retry? " + link + " and notify me",
  link + " Pause this job. Pune wale listing alert ka retry kab hoga?",
  link + " Is job ka retry kab hoga? Pune wale removal alert ka retry kab hai?",
  link +
    " When will the Pune listing alert retry? When will the Goa removal alert retry?",
  "Email says when will this job retry? " + link,
  link + " When will this job retry? Is this job retry pending?",
])("does not intercept another request in %s", (text) => {
  expect(linkedJobRetry(text)).toBeUndefined();
});

it.each(["general watch", "  GENERAL  job watch! "])(
  "selects only the general watch in %s",
  (text) => {
    expect(linkedJobRetryChoice(text)).toStrictEqual({
      hinglish: false,
      condition: "general",
      contextOnly: false,
    });
  },
);

it.each([
  ["Pune removal", "Pune", "removed", false],
  ["Pune wali listing", "Pune", "listed", true],
  ["Pune wale removal alert", "Pune", "removed", true],
  ["São  Paulo WALA listing?", "São Paulo", "listed", true],
  ["Portland, OR REMOVAL alert.", "Portland, OR", "removed", false],
] as const)("selects one city in %s", (text, label, mode, hinglish) => {
  expect(linkedJobRetryChoice(text)).toStrictEqual({
    hinglish,
    condition: { label, mode },
    contextOnly: !hinglish && !/alert/i.test(text),
  });
});

it.each([
  "general",
  "Pune",
  "listing",
  "removal alert",
  "Job listing alert",
  "Job removal alert",
  "listing wala alert",
  "hatne wala alert",
  "Pune or Goa listing",
  "Pune aur Goa wali removal",
  "Pune listing removal",
  "general watch listing",
  "not Pune removal",
  "Pune nahi listing",
  "Don’t Pune removal",
  "Pause Pune listing",
  "Show me the listing",
  "Remind me tomorrow morning to update my listing",
  "Mujhe kal subah yaad dilana ki update listing",
  "Remember I handle snow removal",
  "Draft a product listing",
  "Write a rental listing",
  "What is this listing?",
  "Check Pune removal",
  "Pune removal and stop",
  "Pune wali listing alert ka retry kab hoga?",
  "jobs.lever.co Pune listing",
  lever + " Pune listing",
  "Pune removal " + eu,
  "general watch " + link,
  "a".repeat(81) + " listing",
])("does not treat %s as a short retry choice", (text) => {
  expect(linkedJobRetryChoice(text)).toBeUndefined();
});
