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
