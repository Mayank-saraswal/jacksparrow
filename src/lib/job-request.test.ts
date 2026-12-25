import { expect, it } from "vitest";
import { parseJobRequest, jobLink } from "./goal";

const url = "https://jobs.smartrecruiters.com/Example/744000168168919";

it.each([
  ["Is job pe nazar rakhna " + url + "-designer?ref=camp", true],
  [url + " ye job track kro", true],
  ["Monitor this job:\n" + url, false],
  ["Track the job opening " + url + "?search=karo", false],
] as const)("tracks a single explicit job from %s", (text, hinglish) => {
  const intent = parseJobRequest(text);
  expect(intent?.hinglish).toBe(hinglish);
  const job = intent?.job;
  expect(jobLink(job?.board, job?.company, job?.jobId)).toBe(url);
});

it.each([
  "Don't track this job " + url,
  "Is job ko track mat karo " + url,
  "Monitor job " + url + " until Friday",
  url + " watch job " + url,
  "Summarize " + url,
])(
  "leaves conditional, ambiguous and negative instructions outside the shortcut",
  (text) => {
    expect(parseJobRequest(text)).toBeUndefined();
  },
);
it("asks for a missing job URL instead of guessing", () => {
  expect(parseJobRequest("Track this job")).toEqual({
    hinglish: false,
    job: undefined,
  });
});

const lever =
  "https://jobs.lever.co/Orbit/f059b275-9a09-4af6-ba5e-88490eaa518c";
it.each([
  ["Tell me when this job is listed in Portland, OR", "Portland, OR", "listed"],
  [
    "Alert me if the opening becomes available in São Paulo",
    "São Paulo",
    "listed",
  ],
  ["New Delhi mein yeh job available ho to bata dena", "New Delhi", "listed"],
  [
    "Notify me when this job is no longer available in New York",
    "New York",
    "removed",
  ],
  ["Pune se ye job hat jaaye toh mujhe batana", "Pune", "removed"],
])("extracts one exact location alert from %s", (command, label, mode) => {
  expect(
    parseJobRequest(command + " " + lever + "?location=Goa")?.cityAlert,
  ).toEqual({ label, mode });
});

it.each([
  "Goa or Pune",
  "Bengaluru until Friday",
  "Pune by tomorrow",
  "Delhi aur Jaipur",
  "[Pune](https://invalid.test)",
  "a".repeat(81),
])("never drops an invalid location condition for %s", (label) => {
  expect(
    parseJobRequest(
      "Notify me when this job is available in " + label + " " + lever,
    )?.cityAlert,
  ).toBeNull();
});
