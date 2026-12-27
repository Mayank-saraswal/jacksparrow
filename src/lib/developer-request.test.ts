import { expect, it } from "vitest";
import {
  ciRecheckCommand,
  developerRecheck,
  developerRequest,
  developerTurn,
  isGitHubRepository,
  isVercelBranchName,
  isVercelCommitSha,
  isVercelProjectName,
  vercelDeploymentIdPattern,
} from "./developer-request";

it.each([
  ["Show my GitHub repositories", "github", false],
  ["List my GitHub repos", "github", false],
  ["Could you show me my authorized GitHub repositories?", "github", false],
  ["Mere GitHub repos dikhao", "github", true],
  ["Mujhe GitHub ki repositories dikha do", "github", true],
  ["Show my Vercel deployments", "vercel", false],
  ["PLEASE list   my Vercel deployments!", "vercel", false],
  ["Meri Vercel deployments dikhao", "vercel", true],
  ["Vercel ki deployments batao", "vercel", true],
  ["Show my Railway projects", "railway", false],
  ["Can you list Railway projects?", "railway", false],
  ["Mere Railway projects dikhao", "railway", true],
  ["Railway ke projects list karo", "railway", true],
] as const)("grants one bounded list in %s", (text, plugin, hinglish) => {
  expect(developerTurn(text)).toStrictEqual({ plugin, hinglish });
});

it.each([
  ["Show my private GitHub repos", "private", false],
  ["Could you list my GitHub public repositories?", "public", false],
  ["PLEASE show me my PUBLIC github repos!", "public", false],
  ["Mere GitHub ke private repos dikhao", "private", true],
  ["Mujhe GitHub ki public repositories dikha do", "public", true],
  ["Mere private GitHub repos list karo", "private", true],
] as const)(
  "selects only the requested GitHub visibility in %s",
  (text, visibility, hinglish) => {
    expect(developerTurn(text)).toStrictEqual({
      plugin: "github",
      hinglish,
      visibility,
    });
  },
);

it.each([
  ["Show the next 5 GitHub repos", false],
  ["Next five repos", false],
  ["Please show me the next five GitHub repositories?", false],
  ["Agle 5 GitHub repos dikhao", true],
  ["Agli 5 repos dikhao", true],
  ["Mujhe agle paanch GitHub repositories dikha do.", true],
  [" NEXT  5\trepos dikhao! ", true],
] as const)("continues a previous list in %s", (text, hinglish) => {
  expect(developerRequest(text)).toBeUndefined();
  expect(developerTurn(text)).toStrictEqual({
    moreRepositories: true,
    hinglish,
  });
});

it.each([
  "Next 5 private GitHub repos",
  "Show me the next five public repos",
  "Next 5 repos and send them",
  "Agle 5 repos mat dikhao",
  "Next 10 GitHub repos",
  "Next 5 repos https://example.org",
  "Next 5\nGitHub repos",
  "Next five repos\r\n",
])("does not grant a modified continuation in %s", (text) => {
  expect(developerTurn(text)).toHaveProperty("clarification");
});

it.each([
  ["Show the first GitHub repo", 1, false],
  ["Show the second GitHub repo", 2, false],
  ["Please show me the third GitHub repository?", 3, false],
  ["Show my fourth GitHub repo", 4, false],
  ["SHOW  THE 5th GitHub\trepo!", 5, false],
  ["Pehla GitHub repo dikhao", 1, true],
  ["Doosra GitHub repo dikhao", 2, true],
  ["Mujhe dusri GitHub repository dikha do.", 2, true],
  ["Mera teesra GitHub repo batao", 3, true],
  ["Chautha GitHub repo dikhao", 4, true],
  ["Paanchva GitHub repo dikhao", 5, true],
] as const)(
  "selects a position only from a previous GitHub list in %s",
  (text, repositoryPosition, hinglish) => {
    expect(developerRequest(text)).toBeUndefined();
    expect(developerTurn(text)).toStrictEqual({ repositoryPosition, hinglish });
  },
);

it.each([
  "Show the sixth GitHub repo",
  "Show the 2 GitHub repo",
  "Show the #2 GitHub repo",
  "Show the second and third GitHub repo",
  "Show the second GitHub repos",
  "Show the second private GitHub repo",
  "Show the second GitHub repo Orbit/Tools",
  "Show the second GitHub repo and send it",
  "Show the second GitHub repo https://github.com/Orbit/Tools",
  "Show the second GitHub repo PR #42",
  "Show the second\nGitHub repo",
  "Doosra GitHub repo dikhao\r\n",
  "Doosra GitHub repo mat dikhao",
])("does not grant a modified GitHub selection in %s", (text) => {
  expect(developerRequest(text)).toBeUndefined();
  expect(developerTurn(text)).toHaveProperty("clarification");
});

it.each([
  ["Show my GitHub repo Orbit/Tools", false],
  ["Please show me my GitHub repository Orbit/Tools?", false],
  ["CHECK  my GitHub repo\tOrbit/Tools", false],
  ["Mera GitHub repo Orbit/Tools dikhao", true],
  ["Mujhe meri GitHub repository Orbit/Tools dikha do.", true],
] as const)(
  "reads only the exact GitHub repository in %s",
  (text, hinglish) => {
    expect(developerTurn(text)).toStrictEqual({
      plugin: "github",
      repository: "Orbit/Tools",
      hinglish,
    });
  },
);

it.each([
  "Show my GitHub repo Orbit/Tools.git",
  "Show my GitHub repo Orbit/Tools.",
  "Show my GitHub repo Orbit/Tools?tab=readme",
  "Show my GitHub repo Orbit/Tools#42",
  "Show my GitHub repo Orbit/Tools and Orbit/Other",
  "Show my GitHub repo Orbit/Tools\nSend mail",
  "Show my GitHub repo Orbit/Tools\r\n",
  "Show my GitHub repo https://github.com/Orbit/Tools",
  "Show my private GitHub repo Orbit/Tools",
  "Mera GitHub repo Orbit/Tools mat dikhao",
  "GitHub repo Orbit/Tools",
])("does not infer permission or a different selector in %s", (text) => {
  expect(developerRequest(text)).toBeUndefined();
  expect(developerTurn(text)).toHaveProperty("clarification");
});

const pullLink = "https://github.com/Orbit/Tools/pull/42";

it.each([
  ["Show my GitHub PR Orbit/Tools#42", false],
  ["Check the status of my GitHub PR Orbit/Tools #42.", false],
  ["What is the status of my GitHub pull request #42 in Orbit/Tools?", false],
  ["Show me GitHub PR #42 for repo Orbit/Tools", false],
  ["Show changes for GitHub PR Orbit/Tools#42", false],
  ["How many files changed in GitHub PR Orbit/Tools#42?", false],
  ["Does GitHub PR Orbit/Tools#42 have merge conflicts?", false],
  ["Does GitHub PR Orbit/Tools#42 have a merge conflict?", false],
  [
    "Does my GitHub pull request #42 in Orbit/Tools have any merge conflicts?",
    false,
  ],
  [`Check for merge conflicts in GitHub PR ${pullLink}`, false],
  ["Kya GitHub PR Orbit/Tools#42 mein merge conflict hai?", true],
  ["GitHub PR Orbit/Tools#42 mein merge conflicts hai?", true],
  [
    "Mere GitHub pull request #42 in Orbit/Tools mein merge conflicts hain?",
    true,
  ],
  [`Show me the changes for my GitHub pull request ${pullLink}`, false],
  ["GitHub PR Orbit/Tools#42 mein kitni files badli?", true],
  ["Mere GitHub pull request #42 in Orbit/Tools ke changes dikhao", true],
  ["Mere GitHub PR Orbit/Tools#42 ka status batao", true],
  ["Mera GitHub pull request Orbit/Tools #42 dikhao", true],
  ["Mere GitHub PR #42 in Orbit/Tools ka status kya hai?", true],
  [`Show my GitHub PR ${pullLink}`, false],
  [`What is the status of my GitHub pull request ${pullLink}?`, false],
  [`Mere GitHub PR ${pullLink}/ ka status batao`, true],
  [`Check PR ${pullLink}/.`, false],
  [`Is PR ka status batao ${pullLink}`, true],
] as const)("selects just the named pull request in %s", (text, hinglish) => {
  expect(developerTurn(text)).toStrictEqual({
    plugin: "github",
    hinglish,
    pull: { repository: "Orbit/Tools", number: 42 },
  });
});

it.each([
  ["Show CI checks for GitHub PR Orbit/Tools#42", false, true],
  [
    `Please show me the CI checks for my GitHub pull request ${pullLink}.`,
    false,
    true,
  ],
  ["GitHub PR Orbit/Tools#42 ke CI checks dikhao", true, true],
  [
    "Mere GitHub pull request #42 in Orbit/Tools ke CI checks batao",
    true,
    true,
  ],
  ["Show commit statuses for GitHub PR Orbit/Tools#42", false, "statuses"],
  [`Show the commit status for my GitHub PR ${pullLink}.`, false, "statuses"],
  ["GitHub PR Orbit/Tools#42 ke commit statuses dikhao", true, "statuses"],
  [
    "Mere GitHub PR #42 in Orbit/Tools ka commit status batao",
    true,
    "statuses",
  ],
  [
    "Show CI checks and commit statuses for GitHub PR Orbit/Tools#42",
    false,
    "both",
  ],
  [
    "Show commit statuses and CI checks for GitHub PR Orbit/Tools#42",
    false,
    "both",
  ],
  [
    `Show both CI checks and commit statuses for my GitHub PR ${pullLink}.`,
    false,
    "both",
  ],
  [
    "GitHub PR Orbit/Tools#42 ke CI checks aur commit statuses dikhao",
    true,
    "both",
  ],
  [
    "Mere GitHub PR #42 in Orbit/Tools ke commit statuses aur CI checks batao",
    true,
    "both",
  ],
] as const)(
  "selects the requested CI source for the named GitHub PR in %s",
  (text, hinglish, checks) => {
    expect(developerTurn(text)).toStrictEqual({
      plugin: "github",
      hinglish,
      checks,
      pull: { repository: "Orbit/Tools", number: 42 },
    });
  },
);

it.each([
  ["Show CI checks for GitHub PR #42", false, true],
  ["GitHub PR #42 ke CI checks batao", true, true],
  ["Show commit statuses for GitHub PR #42", false, "statuses"],
  ["GitHub PR #42 ka commit status batao", true, "statuses"],
  ["Show CI checks and commit statuses for GitHub PR #42", false, "both"],
  ["GitHub PR #42 ke commit statuses aur CI checks dikhao", true, "both"],
] as const)(
  "requires a verified repository for CI in %s",
  (text, hinglish, checks) => {
    expect(developerRequest(text)).toBeUndefined();
    expect(developerTurn(text)).toStrictEqual({
      pullNumber: 42,
      hinglish,
      checks,
    });
  },
);

it.each([
  ["Show GitHub PR #42", false],
  ["Show my GitHub PR #42", false],
  ["Please CHECK the status of GitHub pull request\t#42.", false],
  ["GitHub PR #42 ka status batao", true],
  ["How many files changed in GitHub PR #42?", false],
  ["Does GitHub PR #42 have merge conflicts?", false],
  ["Kya GitHub PR #42 mein merge conflicts hain?", true],
  ["GitHub PR #42 ke changes dikhao", true],
  ["Mere GitHub pull request #42 ka status kya hai?", true],
] as const)(
  "requires a previous verified repository for %s",
  (text, hinglish) => {
    expect(developerRequest(text)).toBeUndefined();
    expect(developerTurn(text)).toStrictEqual({ pullNumber: 42, hinglish });
  },
);

it("accepts only literal GitHub owner and repository names", () => {
  for (const repository of [
    "a/.github",
    "OneDrive/Vercel",
    "my-org/UI_1.v2",
    "a".repeat(39) + "/" + "x".repeat(100),
  ]) {
    expect(isGitHubRepository(repository)).toBe(true);
    expect(developerRequest("Show my GitHub repo " + repository)).toMatchObject(
      {
        repository,
      },
    );
    expect(
      developerRequest("Show my GitHub PR " + repository + "#1"),
    ).toMatchObject({ pull: { repository, number: 1 } });
  }
  for (const repository of [
    "-x/repo",
    "x-/repo",
    "x--y/repo",
    "x_y/repo",
    "K/repo",
    "a".repeat(40) + "/x",
    "a/" + "x".repeat(101),
    "a/",
    "a/.",
    "a/..",
    "a/../repo",
    "a/x%2Fy",
    "a/www.example",
    "https://github.com/a/x",
  ]) {
    expect(isGitHubRepository(repository)).toBe(false);
    expect(developerTurn("Show my GitHub repo " + repository)).toHaveProperty(
      "clarification",
    );
    expect(
      developerTurn("Show my GitHub PR " + repository + "#1"),
    ).toHaveProperty("clarification");
  }
});

it.each([
  "Show my GitHub PR Orbit/Tools#0",
  "Show my GitHub PR Orbit/Tools#01",
  "Show my GitHub PR Orbit/Tools#-1",
  "Show my GitHub PR Orbit/Tools#1.2",
  "Show my GitHub PR Orbit/Tools#1e2",
  "Show my GitHub PR Orbit/Tools#9007199254740993",
  "Show my GitHub PR Orbit/Tools#1?repo=Other",
  "Show GitHub PR 42",
  "Show PR #42",
  "Show GitHub PR #0",
  "Show GitHub PR #042",
  "Show GitHub PR #1e2",
  "Show GitHub PR #9007199254740993",
  "Show GitHub PR #42\n",
  "Show GitHub PR #42 and #43",
  "Check GitHub PR #42 and merge it",
  "GitHub PR #42 ka status mat batao",
  "GitHub PR #42 ke changes mat dikhao",
  "GitHub PR #42 aur #43 mein kitni files badli?",
  "How many files changed in GitHub PR Orbit/Tools#42 and merge it",
  "Don't show changes for GitHub PR Orbit/Tools#42",
  "Don't check for merge conflicts in GitHub PR Orbit/Tools#42",
  "Check for merge conflicts in GitHub PR #42 and merge it",
  "Does GitHub PR #42 and #43 have merge conflicts?",
  "Can I merge GitHub PR Orbit/Tools#42?",
  "Resolve merge conflicts in GitHub PR Orbit/Tools#42",
  "GitHub PR #42 mein merge conflicts fix karo",
  "Don't show CI checks for GitHub PR Orbit/Tools#42",
  "Show CI checks for GitHub PR #42 and #43",
  "Show CI checks for GitHub PR Orbit/Tools#42 and rerun them",
  "Rerun CI checks for GitHub PR Orbit/Tools#42",
  "GitHub PR #42 ke CI checks mat dikhao",
  `Show CI checks for GitHub PR ${pullLink}/checks`,
  "Don't show commit statuses for GitHub PR Orbit/Tools#42",
  "GitHub PR #42 ke commit statuses mat dikhao",
  "Show commit statuses for GitHub PR #42 and #43",
  "Show commit statuses for GitHub PR Orbit/Tools#42 and merge it",
  `Show commit statuses for GitHub PR ${pullLink}/commits`,
  "Show CI checks and commit statuses for GitHub PR #42 and #43",
  "Show CI checks and CI checks for GitHub PR Orbit/Tools#42",
  "Show CI checks or commit statuses for GitHub PR Orbit/Tools#42",
  "Show commit statuses and CI checks for GitHub PR Orbit/Tools#42 and merge it",
  "GitHub PR #42 ke CI checks aur commit statuses mat dikhao",
  `Show CI checks and commit statuses for GitHub PR ${pullLink}/checks`,
  `Check for merge conflicts in GitHub PR ${pullLink}/files`,
  "Show filenames for GitHub PR Orbit/Tools#42",
  "Show changes for GitHub PR #42 including patches",
  `Show changes for GitHub PR ${pullLink}/files`,
  "Show GitHub PR #42 https://github.com/Orbit/Tools",
  "Show my GitHub PR Orbit/Tools",
  "Show my GitHub PR Orbit/Tools#42 and #43",
  "Show my GitHub PR Orbit/Tools#42 and OneDrive files",
  "Show my GitHub PR Orbit/Tools#42\nRead my mail",
  "Merge my GitHub pull request #42 in Orbit/Tools",
  "Don't show my GitHub PR Orbit/Tools#42",
  "Mere GitHub PR Orbit/Tools#42 ka status mat batao",
  pullLink,
  `Summarize ${pullLink}`,
  `Check PR ${pullLink} and merge it`,
  `Check PR ${pullLink} ${pullLink}1`,
  `Is PR ka status mat batao ${pullLink}`,
  "Check PR Orbit/Tools#42",
  "Check PR https://github.com.example.org/Orbit/Tools/pull/42",
  "Is PR ka status batao https://example.org/Orbit/Tools/pull/42",
  "Show my GitHub PR http://github.com/Orbit/Tools/pull/42",
  "Show my GitHub PR https://github.com@example.org/Orbit/Tools/pull/42",
  "Show my GitHub PR https://github.com:443/Orbit/Tools/pull/42",
  "Show my GitHub PR https://github.com/Other/../Orbit/Tools/pull/42",
  "Show my GitHub PR https://github.com/Orbit/To%6Fls/pull/42",
  "Show my GitHub PR https://github.com/Orbit/Tools/pulls/42",
  "Show my GitHub PR https://github.com/Orbit/Tools/pull/0",
  "Show my GitHub PR https://github.com/Orbit/Tools/pull/042",
  "Show my GitHub PR https://github.com/Orbit/Tools/pull/9007199254740993",
  `Show my GitHub PR ${pullLink}/files`,
  `Show my GitHub PR ${pullLink}?repo=Other`,
  `Show my GitHub PR ${pullLink}#discussion`,
  "Explain GitHub PR #42 in Orbit/Tools",
  "Status of Orbit/Tools#42",
])("keeps unsupported pull requests out of model history in %s", (text) => {
  expect(developerRequest(text)).toBeUndefined();
  expect(developerTurn(text)).toHaveProperty(
    "clarification",
    expect.stringContaining("owner/repo#42"),
  );
});

it.each([
  ["Show my failed Vercel deployments", "ERROR", false],
  ["List canceled Vercel deployments", "CANCELED", false],
  ["Could you show me my cancelled Vercel deployments?", "CANCELED", false],
  ["Show Vercel error deployments", "ERROR", false],
  ["Please list my READY Vercel deployments.", "READY", false],
  ["Show my building Vercel deployments", "BUILDING", false],
  ["Display initializing Vercel deployments", "INITIALIZING", false],
  ["List my queued Vercel deployments", "QUEUED", false],
  ["Show blocked Vercel deployments", "BLOCKED", false],
  ["Meri Vercel ki cancelled deployments dikhao", "CANCELED", true],
  ["Meri failed Vercel deployments dikhao", "ERROR", true],
  ["Meri canceled Vercel ki deployments dikhao", "CANCELED", true],
  ["Vercel ke blocked deployments batao", "BLOCKED", true],
  ["Mujhe Vercel ki ready deployments dikha do", "READY", true],
  ["Vercel queued deployments list karo", "QUEUED", true],
] as const)(
  "binds only the requested Vercel state in %s",
  (text, state, hinglish) => {
    expect(developerTurn(text)).toStrictEqual({
      plugin: "vercel",
      hinglish,
      state,
    });
  },
);

it.each([
  ["Why was my latest Vercel deployment canceled?", false],
  ["Why was my last Vercel deployment cancelled?", false],
  ["Why did my latest Vercel deployment get canceled?", false],
  ["Mera latest Vercel deployment cancel kyu hua?", true],
  ["Meri last Vercel deployment kyun cancel hui?", true],
  ["Mera latest Vercel deployment kyon cancel hua?", true],
] as const)(
  "checks the latest deployment across all states in %s",
  (text, hinglish) => {
    expect(developerTurn(text)).toStrictEqual({
      plugin: "vercel",
      hinglish,
      explainLatest: true,
    });
  },
);

it.each([
  ["Show my Vercel preview deployments", false, { target: "preview" }],
  [
    "Meri Vercel ki production failed deployments dikhao",
    true,
    { target: "production", state: "ERROR" },
  ],
  [
    "Why did my last Vercel production deployment get cancelled?",
    false,
    { target: "production", explainLatest: true },
  ],
  [
    "List Vercel deployments for project preview",
    false,
    { project: "preview" },
  ],
] as const)(
  "distinguishes the environment from the project in %s",
  (text, hinglish, filters) => {
    expect(developerTurn(text)).toStrictEqual({
      plugin: "vercel",
      hinglish,
      ...filters,
    });
  },
);

it.each([
  ["Show my Vercel deployments for project orchid-web", false, {}],
  [
    "Show my latest Vercel deployment for project orchid-web",
    false,
    { explainLatest: true },
  ],
  [
    "Mere project orchid-web ka latest Vercel deployment dikhao",
    true,
    { explainLatest: true },
  ],
  [
    "Show my failed production Vercel deployments for project orchid-web",
    false,
    { state: "ERROR", target: "production" },
  ],
  [
    "Mere project orchid-web ke preview Vercel deployments dikhao",
    true,
    { target: "preview" },
  ],
  [
    "Why was my latest production Vercel deployment for project orchid-web canceled?",
    false,
    { explainLatest: true, target: "production" },
  ],
  [
    "Mere project orchid-web ka latest preview Vercel deployment cancel kyu hua?",
    true,
    { explainLatest: true, target: "preview" },
  ],
  [
    "Show my failed Vercel deployments for project orchid-web?",
    false,
    { state: "ERROR" },
  ],
  [
    "Why was my latest Vercel deployment for project orchid-web canceled?",
    false,
    { explainLatest: true },
  ],
  [
    "Why did my last Vercel deployment for project orchid-web get cancelled?",
    false,
    { explainLatest: true },
  ],
  ["Mere project orchid-web ke Vercel deployments dikhao", true, {}],
  [
    "Mere project orchid-web ke failed Vercel deployments dikhao",
    true,
    { state: "ERROR" },
  ],
  [
    "Mere project orchid-web ka latest Vercel deployment cancel kyu hua?",
    true,
    { explainLatest: true },
  ],
] as const)("keeps the project scope in %s", (text, hinglish, filter) => {
  expect(developerTurn(text)).toStrictEqual({
    plugin: "vercel",
    project: "orchid-web",
    hinglish,
    ...filter,
  });
});

it("accepts only unambiguous project names and never drops a malformed selector", () => {
  for (const name of ["x", "app_1-web", "x".repeat(100)]) {
    expect(isVercelProjectName(name)).toBe(true);
    expect(
      developerRequest("List Vercel deployments for project " + name)?.project,
    ).toBe(name);
  }
  for (const name of [
    "",
    "x".repeat(101),
    "MixedCase",
    "K",
    "prj_app",
    "a.b",
    "a.",
    "-a",
    "a_",
    "a--b",
    "a&state=READY",
    "https://app.test",
  ]) {
    expect(isVercelProjectName(name)).toBe(false);
    expect(
      developerRequest("List Vercel deployments for project " + name),
    ).toBeUndefined();
  }
});

it.each([
  [
    "Show my failed preview Vercel deployments for project orchid-web on branch feat/Fix-42",
    false,
    {
      project: "orchid-web",
      branch: "feat/Fix-42",
      target: "preview",
      state: "ERROR",
    },
  ],
  ["List Vercel deployments on branch preview?", false, { branch: "preview" }],
  [
    "List Vercel deployments on branch deployments",
    false,
    { branch: "deployments" },
  ],
  [
    "Why was my latest Vercel deployment on branch deployment canceled?",
    false,
    { branch: "deployment", explainLatest: true },
  ],
  [
    "Why was my latest Vercel deployment on branch main canceled?",
    false,
    { branch: "main", explainLatest: true },
  ],
  [
    "Why did my last production Vercel deployment for project orchid-web on branch Release/v2.0 get cancelled?",
    false,
    {
      project: "orchid-web",
      branch: "Release/v2.0",
      target: "production",
      explainLatest: true,
    },
  ],
  ["Meri branch main ke Vercel deployments dikhao", true, { branch: "main" }],
  [
    "Mere project orchid-web ki branch feat/Fix-42 ke preview Vercel deployments dikhao",
    true,
    { project: "orchid-web", branch: "feat/Fix-42", target: "preview" },
  ],
  [
    "Mere project orchid-web ki branch feat/Fix-42 ka latest preview Vercel deployment cancel kyu hua?",
    true,
    {
      project: "orchid-web",
      branch: "feat/Fix-42",
      target: "preview",
      explainLatest: true,
    },
  ],
  [
    "Mere project orchid-web ki branch feat/Fix-42 ka latest preview Vercel deployment ka status batao",
    true,
    {
      project: "orchid-web",
      branch: "feat/Fix-42",
      target: "preview",
      explainLatest: true,
    },
  ],
  [
    "Meri branch failed ki last Vercel deployment kyun cancel hui?",
    true,
    { branch: "failed", explainLatest: true },
  ],
] as const)("preserves the exact branch in %s", (text, hinglish, filters) => {
  expect(developerTurn(text)).toStrictEqual({
    plugin: "vercel",
    hinglish,
    ...filters,
  });
});

it.each([
  ["Show my Vercel deployment dpl_R9aDy for project orchid-web", false, true],
  ["What is the status of my Vercel deployment dpl_R9aDy?", false, false],
  [
    "Why was my Vercel deployment dpl_R9aDy for project orchid-web canceled?",
    false,
    true,
  ],
  ["Why did my Vercel deployment dpl_R9aDy get cancelled?", false, false],
  ["Mera Vercel deployment dpl_R9aDy ka status batao", true, false],
  [
    "Mere project orchid-web ke Vercel deployment dpl_R9aDy ka status dikhao",
    true,
    true,
  ],
  [
    "Mere project orchid-web ka Vercel deployment dpl_R9aDy cancel kyu hua?",
    true,
    true,
  ],
  ["Meri Vercel deployment dpl_R9aDy kyun cancel hui?", true, false],
] as const)("selects one exact deployment in %s", (text, hinglish, scoped) => {
  expect(developerTurn(text)).toStrictEqual({
    plugin: "vercel",
    hinglish,
    deploymentId: "dpl_R9aDy",
    ...(scoped && { project: "orchid-web" }),
  });
});

it.each([
  [
    "Was my Vercel deployment dpl_R9aDy for project orchid-web promoted to production?",
    false,
    true,
  ],
  ["Is my Vercel deployment dpl_R9aDy promoted to production?", false, false],
  [
    "Kya mera Vercel deployment dpl_R9aDy production pe promote hua hai?",
    true,
    false,
  ],
  [
    "Kya mere project orchid-web ka Vercel deployment dpl_R9aDy production par promote hua?",
    true,
    true,
  ],
] as const)("checks one build's promotion in %s", (text, hinglish, scoped) => {
  expect(developerTurn(text)).toStrictEqual({
    plugin: "vercel",
    hinglish,
    deploymentId: "dpl_R9aDy",
    checkPromotion: true,
    ...(scoped && { project: "orchid-web" }),
  });
});

it.each([
  ["Check again", false, undefined],
  [" PLEASE  check\tagain! ", false, undefined],
  ["Dobara check karo", true, undefined],
  ["Dobara check kro.", true, undefined],
  ["Please phir se check karo?", true, undefined],
  ["Check that Vercel deployment again", false, "vercel"],
  ["Please check the same Vercel deployment again.", false, "vercel"],
  ["Wahi Vercel deployment dobara check karo", true, "vercel"],
  ["Us Vercel deployment ko phir se check kro!", true, "vercel"],
  ["Check that GitHub PR again", false, "github"],
  ["PLEASE check the same GitHub\tpull request again.", false, "github"],
  ["Wahi GitHub PR dobara check karo", true, "github"],
  ["Us GitHub pull request ko phir se check kro!", true, "github"],
] as const)("recognizes a follow-up only in %s", (text, hinglish, explicit) => {
  expect(developerRecheck(text)).toStrictEqual({ hinglish, explicit });
  expect(developerRequest(text)).toBeUndefined();
  if (explicit === "github")
    expect(developerTurn(text)).toHaveProperty("clarification");
});

it.each([
  ["Is it still failing?", false, "stillFailing"],
  ["Still failing?", false, "stillFailing"],
  ["  PLEASE  is it\tstill failing! ", false, "stillFailing"],
  ["Ab bhi fail ho raha hai?", true, "stillFailing"],
  ["Kya ab bhi fail ho raha hai", true, "stillFailing"],
  ["Abhi bhi fail ho raha hai?", true, "stillFailing"],
  ["Did they all pass?", false, "allPassed"],
  ["Have they all passed now?", false, "allPassed"],
  ["Are they all passing now?", false, "allPassed"],
  ["Did everything pass?", false, "allPassed"],
  ["  PLEASE  did they\tall pass now! ", false, "allPassed"],
  ["Kya ab sab pass ho gaye?", true, "allPassed"],
  ["Ab sab pass ho gaye", true, "allPassed"],
  ["Abhi sab pass ho gae hain?", true, "allPassed"],
] as const)(
  "requires prior CI context for %s",
  (text, hinglish, ciQuestion) => {
    expect(developerRecheck(text)).toStrictEqual({
      hinglish,
      explicit: undefined,
      ciQuestion,
    });
    expect(developerRequest(text)).toBeUndefined();
    expect(developerTurn(text)).toBeUndefined();
  },
);

it.each([
  ["Recheck CI on this commit in 5 minutes", { hinglish: false, minutes: 5 }],
  ["Isi commit ka CI 5 minute baad check karo", { hinglish: true, minutes: 5 }],
  ["Cancel CI recheck", { hinglish: false, cancel: true }],
  ["CI recheck cancel karo", { hinglish: true, cancel: true }],
  ["CI recheck status", { hinglish: false, status: true }],
  ["ci RECHECK status?", { hinglish: false, status: true }],
  ["What’s the status of my CI recheck?", { hinglish: false, status: true }],
  ["What's the status of my CI recheck?", { hinglish: false, status: true }],
  ["What is the status of my CI recheck", { hinglish: false, status: true }],
  ["CI recheck ka status batao", { hinglish: true, status: true }],
  ["CI recheck ka status kya hai?", { hinglish: true, status: true }],
] as const)(
  "keeps timed CI commands separate from immediate reads in %s",
  (text, command) => {
    expect(ciRecheckCommand(text)).toStrictEqual(command);
    expect(developerRecheck(text)).toBeUndefined();
    expect(developerRequest(text)).toBeUndefined();
    expect(developerTurn(text)).toBeUndefined();
  },
);

it.each([
  "Did they all pass on that commit?",
  "Recheck CI on the latest commit in 5 minutes",
  "Recheck CI on this commit in 10 minutes",
  "Recheck CI on this commit every 5 minutes",
  "Recheck CI on this commit in 5 minutes and merge",
  "Recheck CI on this commit in 5 minutes for Orbit/Tools#42",
  "Don't recheck CI on this commit in 5 minutes",
  "Recheck CI on this\ncommit in 5 minutes",
  "Isi commit ka CI 5 minute baad check mat karo",
  "Isi commit ka CI 5 minute baad check karo aur deploy karo",
  "Cancel CI recheck and rerun",
  "CI recheck cancel mat karo",
  "Cancel CI recheck\u2028",
  "CI status",
  "CI recheck status for Orbit/Tools#42",
  "CI recheck status and rerun",
  "CI recheck ka status batao aur cancel karo",
  "CI recheck status??",
  "CI recheck status!",
  "CI recheck\nstatus",
  "CI recheck ka status kya hai?\u2029",
])("rejects unsafe or unrelated timed CI commands in %s", (text) => {
  expect(ciRecheckCommand(text)).toBeUndefined();
});

it.each([
  ["Did they all pass on that commit?", false, "allPassed"],
  ["Did they all pass on the same commit?", false, "allPassed"],
  ["  PLEASE  have they\tall passed on that commit! ", false, "allPassed"],
  ["Did everything pass on the same commit?", false, "allPassed"],
  ["Ussi commit par sab pass hue?", true, "allPassed"],
  ["Usi commit par sab pass ho gaye?", true, "allPassed"],
  ["Kya usi commit pe ab sab pass ho gae hain?", true, "allPassed"],
  ["Is it still failing on that commit?", false, "stillFailing"],
  ["Still failing on the same commit?", false, "stillFailing"],
  ["Kya ussi commit par ab bhi fail ho raha hai?", true, "stillFailing"],
  ["Usi commit pe abhi bhi fail ho raha hai?", true, "stillFailing"],
] as const)(
  "restricts the prior CI question to the same commit in %s",
  (text, hinglish, ciQuestion) => {
    expect(developerRecheck(text)).toStrictEqual({
      hinglish,
      explicit: undefined,
      ciQuestion,
      sameCommit: true,
    });
    expect(developerRequest(text)).toBeUndefined();
    expect(developerTurn(text)).toBeUndefined();
  },
);

it.each([
  "Did they all pass on that commit for GitHub PR Orbit/Tools#99?",
  "Did they all pass on that commit abc1234?",
  "Did they all pass on the latest commit?",
  "Did they all pass on that commit? Merge it",
  "Did they all not pass on that commit?",
  "Did they all pass on that\ncommit?",
  "Did they all pass on that commit?\u2028",
  "Ussi commit par sab pass nahi hue?",
  "Usi commit par sab pass ho gaye toh deploy karo",
  "Ussi commit par sab pass hue?\r\n",
  "Is it still failing on that commit? Rerun CI",
  "Is it still failing on the same commit for my Vercel deployment?",
  "Usi commit par ab bhi fail nahi ho raha hai?",
  "Check again on that commit",
  "Ussi commit par dobara check karo",
  "Is it still failing for GitHub PR Orbit/Tools#99?",
  "Is my Vercel deployment still failing?",
  "Is it still failing? Merge it",
  "Ab bhi fail ho raha hai toh retry karo",
  "Ab bhi fail nahi ho raha hai?",
  "Still\nfailing?",
  "Ab bhi fail ho raha hai?\u2028",
  "Did they all pass for GitHub PR Orbit/Tools#99?",
  "Did they all pass? Merge it",
  "Did they all pass the exam?",
  "Have they all not passed now?",
  "Ab sab pass ho gaye toh deploy karo",
  "Kya ab sab pass nahi ho gaye?",
  "Did they all\npass?",
  "Kya ab sab pass ho gaye?\u2029",
  "Check\nagain",
  "Check again\r\n",
  "Don't check again",
  "Dobara check mat karo",
  "Check again and redeploy",
  "Wahi Vercel deployment dobara check karo aur promote karo",
  "Check my latest Vercel deployment again",
  "Check that Vercel deployment dpl_New again",
  "Check my Vercel deployments again",
  "Check my sent email again",
  "Booking dobara check karo",
  "Check my Railway deployment again",
  "Check my PR again",
  "Check those GitHub PRs again",
  "Check that GitHub PR Orbit/Tools#99 again",
  "Check GitHub PR https://github.com/Orbit/Tools/pull/99 again",
  "Check that GitHub PR again and merge it",
  "Check GitHub PR and Vercel deployment again",
  "Wahi GitHub PR dobara check mat karo",
  "Us GitHub PR ko phir se check karo aur approve karo",
  "Check that GitHub PR\nagain",
])("does not reuse a previous read for %s", (text) => {
  expect(developerRecheck(text)).toBeUndefined();
});

it("requires a bare deployment ID without reinterpreting a branch", () => {
  expect(
    developerRequest("List Vercel deployments on branch dpl_Fix"),
  ).toStrictEqual({
    plugin: "vercel",
    hinglish: false,
    branch: "dpl_Fix",
  });
  for (const id of ["dpl_A", "dpl_" + "A".repeat(100)])
    expect(
      developerRequest("Show my Vercel deployment " + id)?.deploymentId,
    ).toBe(id);
  for (const id of [
    "dpl_",
    "dpl_" + "A".repeat(101),
    "DPL_ABC",
    "dpl_K",
    "dpl_A_B",
    "dpl_A/B",
    "dpl_A?teamId=team_other",
    "dpl_A%2Flogs",
    "dpl_A.vercel.app",
    "https://vercel.com/team/project/dpl_A",
  ]) {
    expect(vercelDeploymentIdPattern.test(id)).toBe(false);
    expect(developerTurn("Show my Vercel deployment " + id)).toHaveProperty(
      "clarification",
      expect.stringContaining("dpl_"),
    );
  }
  const hi = developerTurn("Mera Vercel deployment dpl_ ka status batao");
  expect(hi?.hinglish).toBe(true);
  expect(hi).toHaveProperty("clarification", expect.stringContaining("dpl_"));
});

const commitSha = "0123456789abcdef0123456789abcdef01234567";
it.each([
  [`List Vercel deployments for commit ${commitSha}?`, false, {}],
  [`Show my Vercel deployments for commit ${commitSha}.`, false, {}],
  [
    `Show my latest preview Vercel deployment for project orchid-web on branch feat/Fix-42 for commit ${commitSha.toUpperCase()}`,
    false,
    {
      project: "orchid-web",
      branch: "feat/Fix-42",
      target: "preview",
      explainLatest: true,
    },
  ],
  [
    `Show my failed preview Vercel deployments for project orchid-web on branch feat/Fix-42 for commit SHA ${commitSha.toUpperCase()}`,
    false,
    {
      project: "orchid-web",
      branch: "feat/Fix-42",
      target: "preview",
      state: "ERROR",
    },
  ],
  [
    `Why did my last Vercel deployment on branch main for commit ${commitSha} get cancelled?`,
    false,
    { branch: "main", explainLatest: true },
  ],
  [`Mere commit ${commitSha} ke Vercel deployments dikhao`, true, {}],
  [
    `Mere project orchid-web ke commit ${commitSha} ka latest Vercel deployment cancel kyu hua?`,
    true,
    { project: "orchid-web", explainLatest: true },
  ],
  [
    `Mere project orchid-web ki branch feat/Fix-42 ke commit ${commitSha} ka latest preview Vercel deployment cancel kyu hua?`,
    true,
    {
      project: "orchid-web",
      branch: "feat/Fix-42",
      target: "preview",
      explainLatest: true,
    },
  ],
] as const)(
  "scopes the read to one commit in %s",
  (text, hinglish, filters) => {
    expect(developerTurn(text)).toStrictEqual({
      plugin: "vercel",
      hinglish,
      commitSha,
      ...filters,
    });
  },
);

it("requires a full commit ID and never infers one from the branch", () => {
  expect(isVercelCommitSha(commitSha)).toBe(true);
  expect(isVercelCommitSha(commitSha.toUpperCase())).toBe(false);
  expect(
    developerTurn("List Vercel deployments on branch feat/commit..bad"),
  ).toHaveProperty("clarification", expect.stringContaining("one branch"));
  expect(
    developerRequest(`List Vercel deployments on branch ${commitSha}`),
  ).toStrictEqual({ plugin: "vercel", hinglish: false, branch: commitSha });
  for (const invalid of [
    "",
    commitSha.slice(0, 7),
    commitSha.slice(1),
    commitSha + "a",
    "0".repeat(40),
    "g" + commitSha.slice(1),
    `https://example.org/commit/${commitSha}`,
    `${commitSha}&state=READY`,
  ]) {
    expect(isVercelCommitSha(invalid)).toBe(false);
    expect(
      developerTurn(
        `List Vercel deployments on branch main for commit ${invalid}`,
      ),
    ).toHaveProperty("clarification", expect.stringContaining("40-character"));
  }
});

it("accepts short branch names without folding case or stripping invalid characters", () => {
  const ask = (name: string) =>
    developerRequest(
      "List Vercel deployments for project app on branch " + name,
    );
  for (const name of ["x", "Feat/UI_1/v2.3-rc", "x".repeat(100)]) {
    expect(isVercelBranchName(name)).toBe(true);
    expect(ask(name)?.branch).toBe(name);
  }
  for (const name of [
    "",
    "x".repeat(101),
    "K",
    "HEAD",
    "refs/heads/main",
    "refs/tags/v1",
    "feat//fix",
    "/main",
    "main/",
    "feat/./fix",
    "feat/../fix",
    "feat/.hidden",
    "main..next",
    "main.",
    "-main",
    "main.lock",
    "feat/old.lock/fix",
    "main!",
    "main~1",
    "main@{1}",
    "feat/*",
    "feat%2Fmain",
    "main&state=READY",
    "main?target=preview",
    "https://example.org/branch",
    "github.com/owner/repo",
    "www.example.org",
    "two words",
  ]) {
    expect(isVercelBranchName(name)).toBe(false);
    expect(ask(name)).toBeUndefined();
  }
});

it.each([
  ["Show my preview Vercel deployments on branch bad..ref", "on branch main"],
  [
    "Mere project app ki branch a//b ka latest Vercel deployment cancel kyu hua?",
    "ki branch main",
  ],
])("keeps branch scope in the clarification for %s", (text, example) => {
  expect(developerTurn(text)).toHaveProperty(
    "clarification",
    expect.stringContaining(example),
  );
});

it.each([
  [
    "Why was my latest Vercel deployment for my-app canceled?",
    "for project sample-web",
  ],
  [
    "Mere project app.test ka latest Vercel deployment cancel kyu hua?",
    "Mere project sample-web",
  ],
])("keeps project scope in the clarification for %s", (text, example) => {
  expect(developerTurn(text)).toHaveProperty(
    "clarification",
    expect.stringContaining(example),
  );
});

it("clarifies a Hinglish cancellation and fix request without granting a read", () => {
  const text = "Vercel deployment cancel Kyu kar rha hai fix kro";
  expect(developerRequest(text)).toBeUndefined();
  const turn = developerTurn(text);
  expect(turn?.hinglish).toBe(true);
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining("Mera latest Vercel deployment cancel kyu hua?"),
  );
});

it("asks for a single environment without widening a mixed request", () => {
  expect(
    developerTurn("Show my production and preview Vercel deployments"),
  ).toHaveProperty(
    "clarification",
    expect.stringContaining("production or preview"),
  );
});

it.each([
  "Show my Vercel deployment dpl_A dpl_B",
  "Why was Vercel deployment dpl_A canceled?",
  "Explain why my Vercel deployment dpl_A was canceled",
  "How do I check Vercel deployment dpl_A?",
  "Status of Vercel deployment dpl_A",
  "Vercel deployment dpl_A ka status kya hai?",
  "Show my Vercel deployment dpl_A for project one for project two",
  "Show my Vercel deployment dpl_A for project MixedCase",
  "Show my Vercel deployment dpl_A for project one and redeploy",
  "Show my Vercel deployment dpl_A and OneDrive files",
  "Show my Vercel deployment dpl_A on branch main",
  `Show my Vercel deployment dpl_A for commit ${commitSha}`,
  "Show my failed preview Vercel deployment dpl_A",
  "Show my latest Vercel deployment",
  "Show my latest Vercel deployment on branch main",
  `Show my latest Vercel deployment for commit ${commitSha}`,
  "Mera latest Vercel deployment dikhao",
  "Meri branch main ka latest Vercel deployment ka status batao",
  "Show my latest Vercel deployment for project MixedCase",
  "Show my latest Vercel deployment for project app on branch main!",
  "Show my latest Vercel deployment for project app for commit 1234567",
  "Show my latest canceled Vercel deployment for project app",
  "Show my latest Vercel deployment for project app and redeploy",
  "Show my latest Vercel deployment for project app and GitHub repos",
  "Mere project app ka latest Vercel deployment ka status mat batao",
  "Mere project app ka latest Vercel deployment dikhao aur promote karo",
  "Why was my latest Vercel deployment dpl_A canceled?",
  "Why was my Vercel deployment dpl_A not canceled?",
  "Cancel my Vercel deployment dpl_A",
  "Promote my Vercel deployment dpl_A to production",
  "Was my Vercel deployment dpl_A promoted to production? If not, promote it.",
  "Mera Vercel deployment dpl_A production pe promote karo",
  "Kya mera Vercel deployment dpl_A production par promote hua aur redeploy karo",
  "Mera Vercel deployment dpl_A ka status mat batao",
  "Mere project app.test ka Vercel deployment dpl_A cancel kyu hua?",
  "Mera Vercel deployment dpl_A cancel kyu hua aur fix karo",
  `Show my Vercel deployments for commit ${commitSha} for commit ${commitSha}`,
  `Show my Vercel deployments for commit ${commitSha} and redeploy`,
  `Why was my latest canceled Vercel deployment for commit ${commitSha} canceled?`,
  `Mere commit ${commitSha} ke Vercel deployments mat dikhao`,
  `Mere commit ${commitSha} ke GitHub repos dikhao`,
  "Show my Vercel deployments on branch main and branch fix",
  "Show my Vercel deployments on branch main on branch main",
  "Show my Vercel deployments for project app for project app on branch main",
  "Show my Vercel deployments for project Invalid on branch main",
  "Show my Vercel deployments on branch main and redeploy",
  "Show my failed and canceled Vercel deployments on branch main",
  "Why was my latest canceled Vercel deployment on branch main canceled?",
  "Why was my latest Vercel deployment on branch main not canceled?",
  "Meri branch main ki branch fix ke Vercel deployments dikhao",
  "Meri branch main ke Vercel deployments mat dikhao",
  "Meri branch main ka latest Vercel deployment cancel kyu hua aur fix karo",
  "Meri branch main ke GitHub repos dikhao",
  "Meri branch main ke Railway projects dikhao",
  "Show my staging Vercel deployments",
  "Show my production preview Vercel deployments",
  "Show my production Vercel production deployments for project one",
  "Show my failed production Vercel deployments and redeploy",
  "Meri Vercel ki preview deployments mat dikhao",
  "Why was my latest canceled production Vercel deployment canceled?",
  "Mere project one ka latest preview production Vercel deployment cancel kyu hua?",
  "Show my failed Vercel deployments for project one and project two",
  "Show my Vercel deployments for project one and redeploy",
  "Show failed and canceled Vercel deployments for project one",
  "Why was my last Vercel deployment for project one not canceled?",
  "Mere project one ke Vercel deployments mat dikhao",
  "Mere project one ka last Vercel deployment kyun cancel hua aur fix karo",
  "Mere project one ke GitHub repos dikhao",
  "Mere project one ke Railway projects dikhao",
  "Show my Railway projects for project one",
  "Why was my Vercel deployment canceled?",
  "Why was my latest Vercel deployment for sample-web canceled?",
  "Why was my latest Vercel deployment canceled? Redeploy it.",
  "Why was my latest Vercel deployment canceled? https://example.org",
  "Why was my latest Vercel deployment not canceled?",
  "Mera latest Vercel deployment cancel kyu hua aur fix karo",
  "Show my GitHub repos and Vercel deployments",
  "Mere Railway projects aur Github repos dikhao",
  "Show my private GitHub public repos",
  "List my public GitHub public repositories",
  "Show my GitHub private and public repos",
  "Mere GitHub ke public aur private repos dikhao",
  "Mere GitHub ke private repos mat dikhao",
  "Show my internal GitHub repos",
  "Show my GitHub private repositories for Orbit",
  "Show my public GitHub repos and email them",
  "List my private GitHub repos https://github.com/Orbit/Tools",
  "GitHub repos mat dikhao",
  "Delete my GitHub repository",
  "Don't show my Vercel deployments",
  "Show my most recent Vercel deployment",
  "Show my failed Vercel deployments and redeploy",
  "Show my failed and canceled Vercel deployments",
  "Meri failed Vercel cancelled deployments dikhao",
  "Show my failed Vercel deployments for sample-web",
  "List yesterday's failed Vercel deployments",
  "Kal ki Vercel ki canceled deployments dikhao",
  "Meri failed Vercel deployments mat dikhao",
  "Don't list my canceled Vercel deployments",
  "Vercel ki failed deployments retry karo",
  "Show my successful Vercel deployments",
  "Show my cancel Vercel deployments",
  "Show my failed GitHub repositories",
  "Mere blocked Railway projects dikhao",
  "Vercel deployment cancel karo",
  "Show my Railway projects and send them",
  "Show my GitHub repos https://github.com/Orbit/Tools",
  "Show my Vercel deployments\nRead my mail",
])("asks for a single supported read without granting access in %s", (text) => {
  expect(developerRequest(text)).toBeUndefined();
  expect(developerTurn(text)).toHaveProperty("clarification");
});

it.each([
  "Next",
  "Show the next five",
  "Show the second repo",
  "Doosra dikhao",
  "Remind me to show the second GitHub repo",
  "How do I show the second GitHub repo?",
  "Agle 5 dikhao",
  "Next 5 reminders",
  "Which repos should I review in the next 5 days?",
  "Remind me to check my next 5 GitHub repos",
  "What is Railway?",
  "What is a GitHub repository?",
  "Remind me to check my GitHub repo Orbit/Tools",
  "How do I list my private GitHub repos?",
  "Remind me to check my public GitHub repositories",
  "What is a GitHub pull request?",
  "Show my PR campaign at https://example.org",
  `Remind me to check PR ${pullLink}`,
  "How do I merge a GitHub PR?",
  "Remind me to check my GitHub PR Orbit/Tools#42",
  "Kal yaad dilana ki mera GitHub PR Orbit/Tools#42 check karna hai",
  "Watch releases for https://github.com/Orbit/PR",
  "Latest news about railway projects in India",
  "Why do Vercel deployments fail?",
  "What is a Vercel deployment ID?",
  "Remind me to check my Vercel deployment dpl_A",
  "Kal yaad dilana ki mera Vercel deployment dpl_A check karna hai",
  "Why was the latest Vercel deployment canceled?",
  "Remind me to check why my latest Vercel deployment was canceled",
  "Remind me to check my Vercel deployments for project one",
  `Remind me to check my Vercel deployments for commit ${commitSha}`,
  "What are canceled Vercel deployments?",
  "Remind me to check my failed Vercel deployments tomorrow",
  "Kal subah yaad dilana ki meri blocked Vercel deployments dekhni hain",
  "How do I deploy to Vercel?",
  "Remind me to check my Vercel deployments tomorrow",
  "Mujhe yaad dilana ki Railway projects dekhne hain",
  "Kal subah yaad dilana ki mere GitHub repos dekhne hain",
  "Mujhe 30 minute ke baad remind karna ki meri Vercel deployments check karun",
  "Watch releases for https://github.com/Orbit/Tools",
  "Is GitHub repo ki releases track karo https://github.com/Orbit/Tools",
  "Is repo ka GitHub release retry pending hai? https://github.com/Orbit/Tools",
  "Meri pending GitHub release retries dikhao",
  "Show me today's brief with GitHub releases",
  "Summarize https://github.com/Vercel/projects",
  "Show my OneDrive files",
  "Show my projects",
])("leaves unrelated requests and release watches alone in %s", (text) => {
  expect(developerTurn(text)).toBeUndefined();
});
