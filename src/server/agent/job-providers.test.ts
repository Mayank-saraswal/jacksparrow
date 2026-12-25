import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import {
  ashbyUpdate,
  changedJobFields,
  smartRecruitersUpdate,
} from "./job-providers";

vi.mock("server-only", () => ({}));

const link = "https://jobs.smartrecruiters.com/Orbit/123";
const receipt = (names: string) =>
  "Title · Updated location.\n\n[View opening](https://invalid.test) · Updated " +
  names +
  ".\n\n[View opening](" +
  link +
  ")";

it("uses the worker suffix even when a label imitates a previous update", () => {
  const message = receipt("title, qualifications, additional details");
  expect(changedJobFields("smartrecruiters", message, link)).toEqual([
    "title",
    "qualifications",
    "additional details",
  ]);
  expect(
    changedJobFields("smartrecruiters", message, link + "4"),
  ).toBeUndefined();
  expect(
    changedJobFields("smartrecruiters", message + " extra", link),
  ).toBeUndefined();
});

it.each([
  ["ashby", "qualifications"],
  ["smartrecruiters", "workplace"],
  ["ashby", "workplace, location"],
  ["smartrecruiters", "title, title"],
  ["ashby", "description, [apply](https://invalid.test)"],
  ["smartrecruiters", "location\ncontact the recruiter"],
  ["ashby", ""],
] as const)("rejects unknown or malformed %s fields %s", (source, fields) => {
  expect(changedJobFields(source, receipt(fields), link)).toBeUndefined();
});

// Existing watches store ordered field digests without names. A change to
// this order would generate a false alert on the first check after rollout.
function legacyBaseline(...values: unknown[]) {
  return values
    .map((value) =>
      createHash("sha256").update(JSON.stringify(value)).digest("hex"),
    )
    .join(".");
}

it("preserves SmartRecruiters baselines including missing optional fields", () => {
  const location = { city: "Goa" };
  const result = smartRecruitersUpdate(
    {
      id: "123",
      company: { identifier: "Orbit" },
      postingUrl: link,
      name: "Designer",
      location,
      jobAd: { sections: { qualifications: { text: "Experience" } } },
    },
    {
      goal: "Watch",
      company: "Orbit",
      jobId: "123",
      link,
      baseline: legacyBaseline(
        "Designer",
        location,
        null,
        null,
        "Experience",
        null,
      ),
    },
  );
  expect(result.message).toBeNull();
});

it("recovers the prior Ashby baseline after one absence and reordered locations", () => {
  const jobId = "f059b275-9a09-4af6-ba5e-88490eaa518c";
  const jobUrl = "https://jobs.ashbyhq.com/Orbit/" + jobId;
  const baseline = legacyBaseline(
    "Design",
    ["NY", "London", "Pune"],
    "Hybrid",
    "FullTime",
    "Details",
  );
  const result = ashbyUpdate(
    {
      jobs: [
        {
          id: jobId,
          jobUrl,
          isListed: true,
          title: "Design",
          location: "NY",
          secondaryLocations: [{ location: "Pune" }, { location: "London" }],
          workplaceType: "Hybrid",
          employmentType: "FullTime",
          descriptionPlain: "Details",
        },
      ],
    },
    {
      goal: "Watch",
      company: "Orbit",
      jobId,
      link: jobUrl,
      baseline: "missing:" + baseline,
    },
  );
  expect(result).toEqual({ closed: false, baseline, message: null });
});
