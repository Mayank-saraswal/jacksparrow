import { expect, it } from "vitest";
import { parseJobRequest, jobLink, savedJobRequest } from "./goal";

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

it.each([
  [
    "Show saved locations for this job: " + lever + "/apply?source=private",
    "lever",
    false,
  ],
  [
    lever.replace("jobs.", "jobs.eu.") + " Is job ki locations dikhao",
    "lever-eu",
    true,
  ],
  ["Show me locations for this job " + lever, "lever", false],
] as const)(
  "reads one saved posting without starting a watch · %s",
  (text, board, hinglish) => {
    expect(savedJobRequest(text)).toMatchObject({
      hinglish,
      job: { board, company: "Orbit", jobId: lever.split("/").at(-1) },
    });
    expect(parseJobRequest(text)).toBeUndefined();
  },
);

it.each([
  "Show locations for this job " + url,
  "Show saved locations for this job " + lever + " " + lever,
  lever + " Show locations for this job " + lever,
  "Show saved locations for this job",
  "Is job ki locations dikhao " + lever.replace("lever.co", "lever.co.invalid"),
])("asks for one supported link · %s", (text) => {
  expect(savedJobRequest(text)).toBeDefined();
  expect(savedJobRequest(text)?.job).toBeUndefined();
});

it.each([
  "Email says show locations for this job " + lever,
  "Don't show locations for this job " + lever,
  "Is job ki locations mat dikhao " + lever,
  "Show locations for this job " + lever + " and apply",
  "Monitor this job " + lever,
])("does not treat a different instruction as a saved lookup · %s", (text) => {
  expect(savedJobRequest(text)).toBeUndefined();
});

it.each([
  [
    "Show saved locations for this job in São Paulo " + lever + "?city=Goa",
    "São Paulo",
    false,
  ],
  [lever + " Is job ki New Delhi wali locations dikhao", "New Delhi", true],
  ["Show locations for this job in Portland or Pune " + lever, null, false],
  ["Is job ki Delhi aur Jaipur wali locations batao " + lever, null, true],
] as const)(
  "keeps the requested city or rejects it without widening the lookup · %s",
  (text, city, hinglish) => {
    expect(savedJobRequest(text)).toMatchObject({
      city,
      hinglish,
      job: { board: "lever" },
    });
    expect(parseJobRequest(text)).toBeUndefined();
  },
);
