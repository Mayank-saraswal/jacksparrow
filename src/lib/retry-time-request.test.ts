import { expect, it } from "vitest";
import { retryTimeRequest } from "./retry-time-request";

it.each([
  ["When will the first job watch retry?", "job", 1, false],
  ["When will the second job retry?", "job", 2, false],
  ["  WHEN will  the 3RD job\nalert retry! ", "job", 3, false],
  ["When will fourth job retry?", "job", 4, false],
  ["When will the 5th job retry?", "job", 5, false],
  ["Pahli job watch ka agla retry kab hai?", "job", 1, true],
  ["Doosri wali job ka retry kab hoga?", "job", 2, true],
  ["Tisri wali job alert ka next retry kab hai?", "job", 3, true],
  ["Chauthi job ka retry kab hoga?", "job", 4, true],
  ["Panchvi wali job watch ka retry kab hai?", "job", 5, true],
  ["When will the second one retry?", "either", 2, false],
  ["Doosri wali ka retry kab hoga?", "either", 2, true],
  ["Pehli ka agla retry kab hai?", "either", 1, true],
  ["When will the 1st release watch retry?", "release", 1, false],
  ["When will the 2nd repo retry?", "release", 2, false],
  ["Teesri wali repo ka retry kab hoga?", "release", 3, true],
  ["Dusri repo ka next retry kab hai?", "release", 2, true],
] as const)(
  "identifies the list and position in %s",
  (text, kind, ordinal, hinglish) => {
    expect(retryTimeRequest(text)).toEqual({ kind, ordinal, hinglish });
  },
);

const link = "https://jobs.example.test/first/job/retry";
it.each([
  [link + " When will the first job retry?", "job", false],
  ["When will the second job for " + link + " retry?", "job", false],
  ["When will the third job alert retry? [job](" + link + ")", "job", false],
  ["When will the 4th one retry? " + link + " or " + link, "either", false],
  ["Paanchvi wali ka retry kab hai? example.test/job", "either", true],
  ["Doosri " + link + " wali job ka retry kab hoga?", "job", true],
  ["Teesri repo ka retry kab hai? " + link + " aur " + link, "release", true],
] as const)(
  "never selects a position alongside a link in %s",
  (text, kind, hinglish) => {
    expect(retryTimeRequest(text)).toStrictEqual({
      kind,
      ordinal: undefined,
      hinglish,
    });
  },
);

it.each([
  "When will the 0th job retry?",
  "When will the 2 job retry?",
  "When will the 6th job watch retry?",
  "When will the first or second job retry?",
  "Doosri ya teesri wali job ka retry kab hoga?",
  "When will the second job or repo retry?",
  "When will the second payment retry?",
  "When will my release watch retry? " + link,
  "When did the second one last succeed?",
  "Show my pending job retries",
  "Retry the second job now",
  "Doosri wali job ka retry abhi karo",
  "When will the first job retry and notify me?",
  "Doosri wali job ka retry kab hoga? Aur abhi chalao",
  "When will the first job retry? " + link + " and pause it",
  link + "?q=when+will+the+first+job+retry",
])("leaves other or ambiguous requests alone in %s", (text) => {
  expect(retryTimeRequest(text)).toBeUndefined();
});
