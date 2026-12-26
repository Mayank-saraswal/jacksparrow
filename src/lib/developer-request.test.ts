import { expect, it } from "vitest";
import { developerRequest, developerTurn } from "./developer-request";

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

it.each([
  "Why was my Vercel deployment canceled?",
  "Why was my latest Vercel deployment for sample-web canceled?",
  "Why was my latest Vercel deployment canceled? Redeploy it.",
  "Why was my latest Vercel deployment canceled? https://example.org",
  "Why was my latest Vercel deployment not canceled?",
  "Mera latest Vercel deployment cancel kyu hua aur fix karo",
  "Show my GitHub repos and Vercel deployments",
  "Mere Railway projects aur Github repos dikhao",
  "Show my private GitHub repos",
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
  "What is Railway?",
  "What is a GitHub repository?",
  "Latest news about railway projects in India",
  "Why do Vercel deployments fail?",
  "Why was the latest Vercel deployment canceled?",
  "Remind me to check why my latest Vercel deployment was canceled",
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
