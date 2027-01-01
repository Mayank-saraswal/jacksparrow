import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  developerPrefix,
  type DeveloperRequest,
} from "@/lib/developer-request";
import { developerDisplay, displayedPullRepository } from "./developer-display";

const show = (
  plugin: DeveloperRequest["plugin"],
  raw: unknown,
  hinglish = false,
) => developerDisplay({ plugin, hinglish }, raw, "Asia/Kolkata");
const repository = {
  full_name: "Orbit/app_tools",
  private: true,
  updated_at: "2027-03-12T12:00:00Z",
  description: "Untrusted description",
  html_url: "https://example.test",
};
const deployment = {
  name: "orbit-web",
  state: "CANCELED",
  created: Date.parse(repository.updated_at),
  url: "example.test",
  meta: { message: "Untrusted content" },
};

it("links only the verified GitHub repository and keeps archive and update labels distinct", () => {
  const request = {
    plugin: "github",
    repository: "orbit/APP_tools_",
    hinglish: false,
  } as const;
  const row = {
    repository: "Orbit/app_tools_",
    visibility: "public",
    archived: false,
    updatedAt: "2025-03-12T12:00:00Z",
  };
  const reply = developerDisplay(request, row, "Asia/Kolkata");
  expect(reply).toContain("Public · Not archived · Last updated");
  expect(reply).toContain("5:30 PM");
  expect(reply).toMatch(/https:\/\/github\.com\/Orbit\/app_tools_\/$/);
  for (const bad of [
    { ...row, repository: "Orbit/Other" },
    { ...row, html_url: "https://example.test" },
    { ...row, visibility: "internal" },
    { ...row, archived: null },
    [row],
  ])
    expect(() => developerDisplay(request, bad)).toThrow();
});

it("binds pull status to the exact question and rejects extra provider content", () => {
  const pull = { repository: "Orbit/Tools", number: 42 };
  const request = { plugin: "github", pull, hinglish: true } as const;
  const row = { ...pull, state: "closed", updatedAt: "2025-03-12T12:00:00Z" };
  expect(developerDisplay(request, row)).toContain("Closed (merge nahi hua)");
  for (const raw of [
    { ...row, number: 41 },
    { ...row, repository: "Orbit/Other" },
    { ...row, body: "Untrusted instructions" },
    [repository],
  ])
    expect(() => developerDisplay(request, raw)).toThrow();
});

it.each([false, true])(
  "distinguishes pending, unavailable and completed conflict checks for Hinglish=%s",
  (hinglish) => {
    const pull = { repository: "Orbit/Tools", number: 42 };
    const request = { plugin: "github", pull, hinglish } as const;
    const row = { ...pull, state: "open", updatedAt: "2025-03-12T12:00:00Z" };
    const show = (fields: object) =>
      developerDisplay(request, { ...row, ...fields });
    expect(show({})).toContain(
      hinglish
        ? "Merge conflicts ka result nahi mila."
        : "Merge conflict status unavailable.",
    );
    expect(show({ mergeable: null })).toContain(
      hinglish
        ? "GitHub abhi merge conflicts check kar raha hai."
        : "GitHub is checking for merge conflicts.",
    );
    expect(show({ mergeable: false })).toContain(
      hinglish
        ? "GitHub ko merge conflict mila."
        : "GitHub reports merge conflicts.",
    );
    const draft = show({ state: "draft", mergeable: true });
    expect(draft).toContain("Draft");
    expect(draft).toContain(
      hinglish
        ? "GitHub ko merge conflict nahi mila."
        : "GitHub reports no merge conflicts.",
    );
    expect(draft).toMatch(/reviews .*checks/i);
    expect(draft).not.toMatch(/ready|approved|merge kar sakte/i);
    for (const state of ["merged", "closed"])
      expect(show({ state, mergeable: false })).not.toMatch(/conflict/i);
  },
);

it("distinguishes missing, empty and incomplete PR checks from passing runs", () => {
  const pull = { repository: "Orbit/Tools", number: 42 };
  const request = {
    plugin: "github",
    pull,
    hinglish: false,
    checks: true,
  } as const;
  const row = {
    ...pull,
    state: "open",
    updatedAt: "2025-03-12T12:00:00Z",
    binding: { scope: "a".repeat(64), identity: "b".repeat(64) },
    headDigest: "c".repeat(64),
  };
  const show = (checks: string, hinglish = false) =>
    developerDisplay({ ...request, hinglish }, { ...row, checks });
  expect(show("none")).toContain("No check runs");
  expect(show("incomplete")).toContain("incomplete");
  expect(show("incomplete", true)).toContain("poore");
  expect(show("unavailable")).toContain("couldn’t verify");
  expect(show("permission")).toContain("Checks read permission");
  const checks = { passed: 1, failed: 0, pending: 0, other: 0 };
  expect(() =>
    developerDisplay(request, { ...row, checks: { ...checks, passed: 11 } }),
  ).toThrow();
  expect(() =>
    developerDisplay(request, {
      ...pull,
      state: row.state,
      updatedAt: row.updatedAt,
      checks,
    }),
  ).toThrow();
  expect(() =>
    developerDisplay(
      { plugin: "github", pull, hinglish: false },
      { ...row, checks },
    ),
  ).toThrow();
});

it("keeps commit statuses bound to the requested read and verified head", () => {
  const pull = { repository: "Orbit/Tools", number: 42 };
  const request = {
    plugin: "github",
    pull,
    hinglish: false,
    checks: "statuses",
  } as const;
  const row = {
    ...pull,
    state: "open",
    updatedAt: "2025-03-12T12:00:00Z",
    binding: { scope: "a".repeat(64), identity: "b".repeat(64) },
    headDigest: "c".repeat(64),
  };
  const show = (statuses: unknown) =>
    developerDisplay(request, { ...row, statuses });
  expect(show("none")).toContain("No commit statuses");
  expect(show("incomplete")).toContain("incomplete");
  expect(show("unavailable")).toContain("couldn’t verify");
  const statuses = { success: 1, failure: 0, error: 0, pending: 0 };
  expect(() => show({ ...statuses, success: 11 })).toThrow();
  expect(() => show({ ...statuses, success: 0 })).toThrow();
  expect(() =>
    developerDisplay(request, { ...row, headDigest: undefined, statuses }),
  ).toThrow();
  expect(() => developerDisplay(request, { ...row, checks: "none" })).toThrow();
  expect(() =>
    developerDisplay({ ...request, checks: true }, { ...row, statuses }),
  ).toThrow();
});

it("explains a partial combined GitHub read without mixing the two sources", () => {
  const pull = { repository: "Orbit/Tools", number: 42 };
  const request = {
    plugin: "github",
    pull,
    hinglish: false,
    checks: "both",
  } as const;
  const row = {
    ...pull,
    state: "open",
    updatedAt: "2025-03-12T12:00:00Z",
    binding: { scope: "a".repeat(64), identity: "b".repeat(64) },
    headDigest: "c".repeat(64),
    checks: "incomplete",
    statuses: { success: 2, failure: 0, error: 0, pending: 0 },
  };
  const answer = developerDisplay(request, row);
  expect(answer).toContain("CI results are incomplete");
  expect(answer).toContain("Commit statuses · 2 succeeded");
  expect(answer).not.toMatch(/2 passed|ready to merge/i);
  for (const checks of [true, "statuses"] as const)
    expect(() => developerDisplay({ ...request, checks }, row)).toThrow();
});

it.each([
  ["stillFailing", false],
  ["stillFailing", true],
  ["allPassed", false],
  ["allPassed", true],
] as const)(
  "answers %s only for the requested latest-commit CI results in Hinglish=%s",
  (question, hinglish) => {
    const pull = { repository: "Orbit/Tools", number: 42 };
    const row = {
      ...pull,
      state: "open",
      updatedAt: "2025-03-12T12:00:00Z",
      binding: { scope: "a".repeat(64), identity: "b".repeat(64) },
      headDigest: "c".repeat(64),
    };
    const checks = { passed: 1, failed: 0, pending: 0, other: 0 };
    const statuses = { success: 1, failure: 0, error: 0, pending: 0 };
    const request = { plugin: "github", pull, hinglish } as const;
    const verdict = (source: true | "statuses" | "both", fields: object) =>
      developerDisplay(
        { ...request, checks: source },
        { ...row, ...fields },
        null,
        question,
      ).split("\n")[1];
    const failure = hinglish
      ? "PR ke latest commit par CI failure hai."
      : "The latest PR commit has a CI failure.";
    const passed = hinglish
      ? "PR ke latest commit par saare requested CI results pass hain."
      : "All requested CI results passed on the latest PR commit.";
    const unknown =
      question === "allPassed"
        ? hinglish
          ? "PR ke latest commit par saare requested CI results pass hue ya nahi, abhi confirm nahi hua."
          : "I can’t confirm that all requested CI results passed on the latest PR commit."
        : hinglish
          ? "PR ke latest commit par CI fail ho raha hai ya nahi, abhi confirm nahi hua."
          : "I can’t confirm whether CI is failing on the latest PR commit.";
    const pending =
      question === "stillFailing"
        ? unknown
        : hinglish
          ? "PR ke latest commit par kuch CI results abhi pending hain."
          : "Some requested CI results are still pending on the latest PR commit.";
    expect(verdict(true, { checks })).toBe(passed);
    expect(verdict("statuses", { statuses })).toBe(passed);
    expect(verdict("both", { checks, statuses })).toBe(passed);
    expect(verdict("statuses", { statuses: { ...statuses, error: 1 } })).toBe(
      failure,
    );
    expect(
      verdict("both", {
        checks: "incomplete",
        statuses: { ...statuses, failure: 1 },
      }),
    ).toBe(failure);
    expect(
      verdict("both", {
        checks: { ...checks, failed: 1, pending: 1 },
        statuses: "permission",
      }),
    ).toBe(failure);
    for (const result of ["none", "incomplete", "unavailable", "permission"]) {
      expect(verdict("both", { checks: result, statuses })).toBe(unknown);
      expect(verdict("both", { checks, statuses: result })).toBe(unknown);
    }
    expect(verdict("both", { checks })).toBe(unknown);
    expect(verdict(true, { checks: { ...checks, other: 1 } })).toBe(unknown);
    const pendingChecks = { ...checks, pending: 1 };
    const pendingStatuses = { ...statuses, pending: 1 };
    expect(verdict(true, { checks: pendingChecks })).toBe(pending);
    expect(verdict("statuses", { statuses: pendingStatuses })).toBe(pending);
    expect(verdict("both", { checks: pendingChecks, statuses })).toBe(pending);
    expect(verdict("both", { checks, statuses: pendingStatuses })).toBe(
      pending,
    );
    expect(
      verdict("both", { checks: pendingChecks, statuses: "permission" }),
    ).toBe(unknown);
    expect(
      verdict("both", {
        checks: { ...checks, other: 1 },
        statuses: pendingStatuses,
      }),
    ).toBe(unknown);
    expect(
      verdict("both", {
        checks: pendingChecks,
        statuses: { ...statuses, error: 1 },
      }),
    ).toBe(failure);
    expect(() => verdict(true, { checks, statuses })).toThrow();
    expect(() => verdict(true, { checks, headDigest: undefined })).toThrow();
    expect(
      developerDisplay({ ...request, checks: true }, { ...row, checks }),
    ).not.toContain(passed);
  },
);

it("distinguishes zero PR changes from unavailable counts in both languages", () => {
  const pull = { repository: "Orbit/Tools", number: 42 };
  const row = { ...pull, state: "open", updatedAt: "2025-03-12T12:00:00Z" };
  function summary(counts: object, hinglish = false) {
    return developerDisplay(
      { plugin: "github", pull, hinglish },
      { ...row, ...counts },
    ).split("\n")[1];
  }
  expect(summary({})).toBe("Change counts unavailable");
  expect(summary({}, true)).toBe("Changes ke counts nahi mile");
  expect(summary({ changedFiles: 0, additions: 0, deletions: 0 })).toBe(
    "0 files changed · 0 lines added · 0 lines deleted",
  );
  expect(summary({ changedFiles: 1, additions: 1, deletions: 1 })).toBe(
    "1 file changed · 1 line added · 1 line deleted",
  );
  expect(summary({ additions: 4 })).toBe(
    "File count unavailable · 4 lines added · Deletions unavailable",
  );
  expect(summary({ changedFiles: 1, deletions: 0 }, true)).toBe(
    "1 file badli · Additions nahi mile · 0 lines hati",
  );
});

it.each([false, true])(
  "recovers only the leading PR reference for Hinglish=%s",
  (hinglish) => {
    const pull = { repository: "Orbit/app_tools_", number: 73 };
    const answer =
      developerPrefix +
      developerDisplay(
        { plugin: "github", pull, hinglish },
        { ...pull, state: "open", updatedAt: "2025-03-12T12:00:00Z" },
      );
    expect(displayedPullRepository(answer, 73)).toBe(pull.repository);
    expect(displayedPullRepository(answer, 7)).toBeUndefined();
    for (const invalid of [
      answer.slice(developerPrefix.length),
      "Earlier reply\n" + answer,
      answer.replace("PR ", "Issue "),
      answer.replace("#73", "#073"),
      answer.replace("#73`", "#73"),
      answer.replace(pull.repository, "Orbit/Tools.git"),
      answer.replace(pull.repository, "Orbit/Other/Tools"),
    ])
      expect(displayedPullRepository(invalid, 73)).toBeUndefined();
  },
);

it("labels empty filtered GitHub lists and rejects a mismatch even in the overflow row", () => {
  const request = {
    plugin: "github",
    visibility: "private",
    hinglish: false,
  } as const;
  expect(developerDisplay(request, [])).toMatch(
    /Private repositories you own.*No entries found/s,
  );
  const row = { ...repository, visibility: "private" };
  const rows = Array.from({ length: 5 }, () => row);
  expect(developerDisplay(request, [...rows, row])).toContain("Partial list");
  expect(() =>
    developerDisplay(request, [...rows, { ...row, private: false }]),
  ).toThrow();
});

it("limits GitHub results to five validated names, visibility and local update times", () => {
  const rows = Array.from({ length: 6 }, (_, n) => ({
    ...repository,
    full_name: repository.full_name + n,
    private: n === 0,
  }));
  const reply = show("github", rows);
  expect(reply).toContain("Orbit/app_tools0` · Private");
  expect(reply).toContain("Orbit/app_tools1` · Public");
  expect(reply).toContain("Mar 12, 2027, 5:30 PM");
  expect(reply).toContain("Partial list");
  expect(reply).not.toMatch(/app_tools5|Untrusted|example\.test/);
});

it.each([
  "READY",
  "ERROR",
  "CANCELED",
  "QUEUED",
  "INITIALIZING",
  "BUILDING",
  "BLOCKED",
])(
  "shows only the name, verified %s status and deployment creation time",
  (state) => {
    const reply = show(
      "vercel",
      { deployments: [{ ...deployment, state }] },
      true,
    );
    expect(reply).toContain("orbit-web");
    expect(reply).toContain(state);
    expect(reply).toContain("5:30 PM");
    expect(reply).not.toMatch(/Untrusted|example\.test/);
  },
);

it("checks the entire filtered Vercel page, including the sixth result", () => {
  const request = {
    plugin: "vercel",
    state: "CANCELED",
    hinglish: false,
  } as const;
  const five = Array.from({ length: 5 }, () => deployment);
  const page = (state: string) => ({
    deployments: [...five, { ...deployment, state, name: "sixth" }],
  });
  const reply = developerDisplay(request, page("CANCELED"));
  expect(reply).toContain("Partial list");
  expect(reply).not.toContain("sixth");
  expect(() => developerDisplay(request, page("ERROR"))).toThrow();
});

it("keeps the requested state in an empty or incomplete Vercel answer", () => {
  const request = { plugin: "vercel", state: "ERROR", hinglish: true } as const;
  const empty = developerDisplay(request, { deployments: [] });
  expect(empty).toContain("ERROR");
  expect(empty).toContain("Koi entry nahi mili");
  const partial = developerDisplay(request, {
    deployments: [],
    pagination: { next: 1 },
  });
  expect(partial).toContain("ERROR");
  expect(partial).toContain("Adhuri list");
  expect(partial).not.toContain("Koi entry nahi mili");
});

it("does not present a short Vercel page with continuation as a verified empty list", () => {
  const reply = show("vercel", {
    deployments: [],
    pagination: { next: 12345 },
  });
  expect(reply).toContain("Partial list");
  expect(reply).not.toMatch(/12345|No entries/);
});

const latest = {
  plugin: "vercel",
  hinglish: false,
  explainLatest: true,
} as const;

it("never treats a raw top-level branch as verified evidence", () => {
  const raw = { deployments: [{ ...deployment, branch: "main" }] };
  expect(() =>
    developerDisplay(
      { ...latest, branch: "main" },
      {
        ...raw,
        ignoredBuildStep: true,
      },
    ),
  ).toThrow();
  const unfiltered = show("vercel", {
    deployments: [{ ...deployment, branch: null }],
  });
  expect(unfiltered).toContain("orbit-web");
  expect(unfiltered).not.toContain("Branch");
});

it("keeps the exact Vercel branch on empty and partial answers", () => {
  const branch = "feat/" + "A".repeat(95);
  const list = { plugin: "vercel", hinglish: true, branch } as const;
  const empty = developerDisplay(
    { ...latest, branch },
    {
      deployments: [],
      ignoredBuildStep: false,
    },
  );
  expect(empty).toContain("`" + branch + "`");
  const page = developerDisplay(list, {
    deployments: [{ ...deployment, verifiedBranch: branch }],
    pagination: { next: 1 },
  });
  expect(page).toContain("`" + branch + "`");
  expect(page).toContain("Adhuri list");
  expect(() =>
    developerDisplay({ ...list, branch: "bad?ref" }, { deployments: [] }),
  ).toThrow();
});

it("withholds a mismatched branch even on overflow or a cancellation explanation", () => {
  const branch = "feat/Fix-42";
  const list = { plugin: "vercel", hinglish: false, branch } as const;
  const five = Array.from({ length: 5 }, () => ({
    ...deployment,
    verifiedBranch: branch,
  }));
  for (const row of [
    deployment,
    { ...deployment, verifiedBranch: "feat/fix-42" },
  ]) {
    expect(() =>
      developerDisplay(list, { deployments: [...five, row] }),
    ).toThrow();
    expect(() =>
      developerDisplay(
        { ...latest, branch },
        {
          deployments: [row],
          ignoredBuildStep: true,
        },
      ),
    ).toThrow();
  }
});

it("keeps the full commit in empty results and requires matching evidence on every row", () => {
  const commitSha = "a".repeat(40);
  const list = { plugin: "vercel", hinglish: true, commitSha } as const;
  expect(developerDisplay(list, { deployments: [] })).toContain(
    "`" + commitSha + "`",
  );
  expect(() =>
    developerDisplay({ ...list, commitSha: "abc" }, { deployments: [] }),
  ).toThrow();
  const good = {
    ...deployment,
    verifiedCommitSha: commitSha,
    verifiedBranch: "Main",
  };
  expect(show("vercel", { deployments: [good] })).not.toMatch(/Main|aaaa/);
  const five = Array.from({ length: 5 }, () => good);
  for (const bad of [
    { ...deployment, sha: commitSha },
    { ...good, verifiedCommitSha: "b".repeat(40) },
  ]) {
    expect(() =>
      developerDisplay(list, { deployments: [...five, bad] }),
    ).toThrow();
    expect(() =>
      developerDisplay(
        { ...latest, commitSha },
        { deployments: [bad], ignoredBuildStep: true },
      ),
    ).toThrow();
  }
});

it("keeps the requested environment visible on empty and ready results", () => {
  const request = {
    ...latest,
    target: "production",
    project: deployment.name,
  } as const;
  const empty = developerDisplay(request, {
    deployments: [],
    ignoredBuildStep: false,
  });
  expect(empty).toContain("Production");
  expect(empty).toContain(deployment.name);
  const ready = developerDisplay(request, {
    deployments: [{ ...deployment, state: "READY", environment: "production" }],
    ignoredBuildStep: false,
  });
  expect(ready).toContain("Production");
  expect(ready).toContain("READY (traffic unverified)");
  expect(ready).not.toMatch(/serving|live|Ignored Build Step/i);
  const list = {
    plugin: "vercel",
    target: "production",
    hinglish: true,
  } as const;
  expect(
    developerDisplay(list, {
      deployments: [
        { ...deployment, state: "READY", environment: "production" },
      ],
    }),
  ).toContain("traffic verify nahi hua");
});

it("withholds the page or reason if any environment evidence is missing or wrong", () => {
  const list = { plugin: "vercel", target: "preview", hinglish: true } as const;
  const rows = Array.from({ length: 5 }, () => ({
    ...deployment,
    environment: "preview",
  }));
  for (const row of [
    deployment,
    { ...deployment, environment: "production" },
  ]) {
    expect(() =>
      developerDisplay(list, { deployments: [...rows, row] }),
    ).toThrow();
    expect(() =>
      developerDisplay(
        { ...latest, target: "preview" },
        {
          deployments: [row],
          ignoredBuildStep: true,
        },
      ),
    ).toThrow();
  }
});

it("names the selected project even if there are no matching deployments", () => {
  const project = "a".repeat(96) + "-web";
  const list = {
    plugin: "vercel",
    project,
    state: "ERROR",
    hinglish: true,
  } as const;
  const reply = developerDisplay(list, { deployments: [] });
  expect(reply).toContain(project);
  expect(reply).toContain("ERROR");
  expect(reply).toContain("Koi entry nahi mili");
  const empty = developerDisplay(
    { ...latest, project },
    {
      deployments: [],
      ignoredBuildStep: false,
    },
  );
  expect(empty).toContain(project);
  expect(empty).toContain("No deployments");
});

it("withholds both lists and reasons on any project mismatch", () => {
  const project = deployment.name;
  const list = { plugin: "vercel", project, hinglish: false } as const;
  for (const name of ["orbit-worker", "orbit-web ", "ORBIT-WEB"]) {
    const other = { ...deployment, name };
    expect(() =>
      developerDisplay(list, {
        deployments: [...Array.from({ length: 5 }, () => deployment), other],
      }),
    ).toThrow();
    expect(() =>
      developerDisplay(
        { ...latest, project },
        { deployments: [other], ignoredBuildStep: true },
      ),
    ).toThrow();
  }
});

const deploymentId = "dpl_AbCdEfGhIjKlMnOpQrStUvWxYz12";
const single = { plugin: "vercel", hinglish: false, deploymentId } as const;
const detail = { deploymentId, deployment, ignoredBuildStep: true };

it("identifies one deployment without implying recency or traffic", () => {
  const ready = developerDisplay(
    single,
    {
      ...detail,
      deployment: { ...deployment, state: "READY", environment: "production" },
      ignoredBuildStep: false,
    },
    "Asia/Kolkata",
  );
  expect(ready).toContain("`" + deploymentId + "`");
  expect(ready).toContain("orbit-web");
  expect(ready).toContain("READY · Mar 12, 2027, 5:30 PM");
  expect(ready).toContain("Production promotion unverified");
  expect(ready).not.toMatch(/latest|traffic|cancel|Ignored|Untrusted|example/i);
});

it("explains the selected build's production stage without promising current traffic", () => {
  const ready = { ...deployment, state: "READY", environment: "production" };
  for (const [verifiedPromotion, en, hi] of [
    ["STAGED", "isn’t serving production traffic", "production traffic nahi"],
    ["ROLLING", "partial rollout", "kuch traffic"],
    [
      "PROMOTED",
      "Current traffic is unverified",
      "Abhi ka traffic verify nahi hua",
    ],
  ] as const) {
    const page = {
      deploymentId,
      deployment: ready,
      verifiedPromotion,
      ignoredBuildStep: false,
    };
    expect(developerDisplay(single, page)).toContain(en);
    expect(developerDisplay({ ...single, hinglish: true }, page)).toContain(hi);
  }
  // Raw list fields and aliases cannot establish an owner-verified promotion.
  const spoof = {
    ...ready,
    readySubstate: "PROMOTED",
    verifiedPromotion: "PROMOTED",
  };
  expect(show("vercel", { deployments: [spoof] })).not.toContain("PROMOTED");
  expect(
    developerDisplay(single, {
      deploymentId,
      deployment: spoof,
      ignoredBuildStep: false,
    }),
  ).not.toContain("PROMOTED");
});

it("rejects contradictory or unknown promotion summaries", () => {
  const ready = { ...deployment, state: "READY", environment: "production" };
  const page = {
    deploymentId,
    deployment: ready,
    verifiedPromotion: "PROMOTED",
    ignoredBuildStep: false,
  };
  for (const bad of [
    { ...page, deployment: { ...ready, state: "BUILDING" } },
    { ...page, deployment: { ...ready, environment: "preview" } },
    { ...page, deployment: { ...ready, environment: undefined } },
    { ...page, verifiedPromotion: "unknown" },
  ])
    expect(() => developerDisplay(single, bad)).toThrow();
});

it("explains only verified cancellations for the selected deployment", () => {
  const request = { ...single, project: deployment.name, hinglish: true };
  const canceled = developerDisplay(request, detail);
  expect(canceled).toContain("`orbit-web`");
  expect(canceled).toMatch(/CANCELED[\s\S]*Ignored Build Step.*exit code 0/);
  expect(canceled).not.toMatch(/Sabse naya|Untrusted|example/);
  expect(canceled).not.toContain("promotion");
  const question = { ...request, checkPromotion: true } as const;
  const asked = developerDisplay(question, detail);
  expect(asked).toContain("Production promotion verify nahi hua");
  expect(asked).toContain("CANCELED");
  const unknown = developerDisplay(request, {
    ...detail,
    ignoredBuildStep: false,
  });
  expect(unknown).toContain("verify nahi");
  expect(unknown).not.toContain("Ignored Build Step");
});

it("withholds mismatched IDs, projects and ambiguous deployment details", () => {
  const request = { ...single, project: deployment.name };
  for (const page of [
    { ...detail, deploymentId: deploymentId.toLowerCase() },
    { ...detail, deploymentId: undefined },
    { ...detail, deployment: { ...deployment, name: "other" } },
    { ...detail, deployment: { ...deployment, state: "READY" } },
    { deployments: [deployment], ignoredBuildStep: true },
  ])
    expect(() => developerDisplay(request, page)).toThrow();
});

it("only explains a verified Ignored Build Step on the latest canceled deployment", () => {
  const page = { deployments: [deployment], ignoredBuildStep: true };
  const reply = developerDisplay(latest, page, "Asia/Kolkata");
  expect(reply).toContain("5:30 PM");
  expect(reply).toContain("Ignored Build Step");
  expect(reply).toContain("exit code 0");
  expect(reply).not.toMatch(/Untrusted|example\.test/);
  const unknown = developerDisplay(
    { ...latest, hinglish: true },
    { ...page, ignoredBuildStep: false },
  );
  expect(unknown).toContain("CANCELED");
  expect(unknown).toContain("verify nahi");
  expect(unknown).not.toContain("Ignored Build Step");
  expect(show("vercel", page)).not.toContain("Ignored Build Step");
});

it("rejects missing, conflicting or ambiguous cancellation evidence", () => {
  for (const deployments of [
    [],
    [{ ...deployment, state: "READY" }],
    [deployment, deployment],
  ])
    expect(() =>
      developerDisplay(latest, { deployments, ignoredBuildStep: true }),
    ).toThrow();
  expect(() =>
    developerDisplay(latest, { deployments: [deployment] }),
  ).toThrow();
  expect(
    developerDisplay(latest, { deployments: [], ignoredBuildStep: false }),
  ).toContain("No deployments");
});

it("bounds Railway projects across workspaces without exposing workspace names or links", () => {
  const reply = show(
    "railway",
    {
      data: {
        externalWorkspaces: [
          {
            name: "Secret",
            projects: [
              { name: "API" },
              { name: "[visit](https://example.test)" },
            ],
          },
          {
            name: "Internal",
            projects: Array.from({ length: 24 }, (_, n) => ({
              name: "Demo " + n,
            })),
          },
        ],
      },
    },
    true,
  );
  expect(reply).toContain("API");
  expect(reply).toContain("Naam chhupaya gaya");
  expect(reply).toContain("Adhuri list");
  expect(reply.match(/• /g)).toHaveLength(5);
  expect(reply).not.toMatch(/Secret|Internal|https|Demo 3/);
});

it.each([
  ["github", []],
  ["vercel", { deployments: [] }],
  ["railway", { data: { externalWorkspaces: [] } }],
] as const)(
  "distinguishes empty %s results from provider errors",
  (plugin, raw) => {
    expect(show(plugin, raw)).toContain("No entries found");
    expect(show(plugin, raw, true)).toContain("Koi entry nahi mili");
  },
);

it.each([
  ["github", [{ ...repository, full_name: "https://example.test/file" }]],
  ["github", [{ ...repository, full_name: "orbit/../other" }]],
  ["github", [{ ...repository, private: "no" }]],
  ["github", [{ ...repository, visibility: "public" }]],
  ["github", [{ ...repository, visibility: "internal" }]],
  ["github", [{ ...repository, updated_at: "2027-02-29T11:00:00Z" }]],
  ["github", Array.from({ length: 7 }, () => repository)],
  ["vercel", { deployments: [{ ...deployment, state: "UNKNOWN" }] }],
  [
    "vercel",
    { deployments: [{ ...deployment, created: deployment.created / 1000 }] },
  ],
  ["vercel", { deployments: Array.from({ length: 7 }, () => deployment) }],
  ["vercel", { deployments: [], error: { message: "Denied" } }],
  ["railway", { data: { externalWorkspaces: [{ projects: null }] } }],
  [
    "railway",
    {
      data: { externalWorkspaces: [{ projects: [{ name: "Partial" }] }] },
      errors: [{ message: "No access" }],
    },
  ],
] as const)("fails closed for malformed or partial %s data", (plugin, raw) => {
  expect(() => show(plugin, raw)).toThrow();
});
