import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import {
  ashbyUpdate,
  changedJobFields,
  checkCity,
  postingUpdate,
  smartRecruitersUpdate,
} from "./job-providers";

vi.mock("server-only", () => ({}));

it("limits Lever alternatives to sorted literal qualifiers on a complete unmatched city check", () => {
  const id = "f059b275-9a09-4af6-ba5e-88490eaa518c";
  const check = (allLocations: unknown, baseline?: string) =>
    checkCity(
      { id, text: "Designer", categories: { location: "Pune", allLocations } },
      {
        jobId: id,
        company: "Orbit",
        link: "https://jobs.lever.co/Orbit/" + id,
        goal: "Watch",
        baseline,
      },
      { label: "York", mode: "removed" },
    );
  const data = [
    "Pune",
    "New York, NY",
    "York, Chile",
    "York, CA",
    "York, CA",
    "York, Foo",
    "York, OR",
    "York, UK",
    "York, Send mail",
    "York, ME, US",
  ];
  expect(check(data).choices).toEqual(["CA", "Chile", "OR"]);
  expect(check([...data].reverse())).toEqual(check(data));
  expect(
    check(["New York, NY", "Pune", "York, Unknown Region", "York, Send mail"])
      .choices,
  ).toEqual([]);
  expect(check([...data, "York"]).choices).toEqual([]);
  expect(check(data, "city:seen").choices).toEqual([]);
  expect(check(["York, CA"]).choices).toEqual([]);
  expect(check([...data, null]).choices).toEqual([]);
});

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
  ["greenhouse", "salary range"],
  ["lever", "qualifications"],
  ["lever-eu", "workplace, team"],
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

it("falls back to one generic change when a different worker advanced the posting or the snapshot is truncated", () => {
  const target = {
    company: "Orbit",
    jobId: "123",
    goal: "Watch",
    link: "https://job-boards.greenhouse.io/Orbit/jobs/123",
  };
  const job = { id: 123, title: "Designer", location: { name: "Pune" } };
  const first = postingUpdate("greenhouse", job, target);
  expect(first.message).toBeNull();
  expect(() =>
    postingUpdate("greenhouse", { ...job, id: 124 }, target),
  ).toThrow("Wrong opening");
  const renamed = { ...job, title: "Senior Designer" };
  const current = { ...target, baseline: legacyBaseline(renamed) };
  const refreshed = postingUpdate(
    "greenhouse",
    renamed,
    current,
    first.jobFields,
  );
  expect(refreshed.message).toBeNull();
  const moved = { ...renamed, location: { name: "Goa" } };
  for (const prior of [first.jobFields, refreshed.jobFields.slice(0, -1)]) {
    const generic = postingUpdate("greenhouse", moved, current, prior);
    expect(generic.message).toBe(
      "Opening updated · Watch\n\n[View opening](" + target.link + ")",
    );
    const next = postingUpdate(
      "greenhouse",
      renamed,
      { ...target, baseline: generic.baseline },
      generic.jobFields,
    );
    expect(next.message).toContain("Updated location.");
  }
});

it("ignores missing versus null Lever pay and identifies changes to optional details", () => {
  const jobId = "f059b275-9a09-4af6-ba5e-88490eaa518c";
  const target = {
    company: "Orbit",
    jobId,
    goal: "Watch",
    link: "https://jobs.lever.co/Orbit/" + jobId,
  };
  const job = { id: jobId, text: "Designer", categories: {} };
  const initial = postingUpdate("lever", job, target);
  const same = postingUpdate(
    "lever",
    { ...job, salaryRange: null },
    { ...target, baseline: initial.baseline },
    initial.jobFields,
  );
  expect(same.message).toBeNull();
  const next = postingUpdate(
    "lever",
    {
      ...job,
      categories: { team: "Studio", commitment: "FullTime" },
      lists: [{ text: "Benefits", content: "Private" }],
    },
    { ...target, baseline: same.baseline },
    same.jobFields,
  );
  expect(next.message).toContain(
    "Updated employment type, team, additional details.",
  );
  expect(next.message).not.toContain("Private");
});

function leverWatch() {
  const id = "f059b275-9a09-4af6-ba5e-88490eaa518c";
  const target = {
    company: "Orbit",
    jobId: id,
    goal: "Watch",
    link: "https://jobs.lever.co/Orbit/" + id,
  };
  let saved: ReturnType<typeof postingUpdate> | undefined;
  return (allLocations: unknown, location = "Pune", text = "Designer") => {
    saved = postingUpdate(
      "lever",
      { id, text, categories: { location, allLocations } },
      { ...target, baseline: saved?.baseline },
      saved?.jobFields,
    );
    return saved;
  };
}

it("keeps the last complete Lever locations during partial responses without suppressing other changes", () => {
  const check = leverWatch();
  const first = check(["Pune", "Montréal"]);
  expect(first.message).toBeNull();
  expect(check(["Montre\u0301al", "Pune", "Pune"])).toEqual(first);
  for (const incomplete of [
    null,
    [],
    "Pune",
    ["Goa"],
    ["Pune", null],
    ["Pune", " "],
    ["Pune", "a".repeat(301)],
    Array.from({ length: 251 }, () => "Pune"),
  ])
    expect(check(incomplete)).toEqual(first);
  expect(check([], "Pune", "Lead").message).toContain("Updated title.");
  expect(check(["Pune"], "Pune", "Lead").message).toContain(
    "Updated location.",
  );
});

it("reports location once alongside a title change and recognizes a new primary even if the set is unchanged", () => {
  const check = leverWatch();
  check(["Pune", "Goa"]);
  const both = check(["Delhi", "Goa"], "Goa", "Lead");
  expect(both.message).toContain("Updated title, location.");
  expect(check(["Goa", "Delhi"], "Delhi", "Lead").message).toContain(
    "Updated location.",
  );
  expect(check(undefined, "London", "Lead").message).toContain(
    "Updated location.",
  );
  expect(check(["London"], "London", "Lead").message).toBeNull();
});

it("upgrades v1 Lever fields without inventing changes and repairs damaged location evidence silently", () => {
  const check = leverWatch();
  const old = check(undefined);
  expect(old.jobFields).toMatch(/^v1:/);
  const current = check(["Pune", "Goa"]);
  expect(current.message).toBeNull();
  expect(current.jobFields).toMatch(/^v2:/);
  expect(current.baseline).toEqual(old.baseline);
  current.jobFields = current.jobFields.slice(0, -1);
  expect(check(["Pune"]).message).toBeNull();
  expect(check(["Pune", "Delhi"]).message).toContain("Updated location.");
});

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
