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
  expect(developerTurn(text)).toEqual({ plugin, hinglish });
});

it.each([
  "Show my GitHub repos and Vercel deployments",
  "Mere Railway projects aur Github repos dikhao",
  "Show my private GitHub repos",
  "GitHub repos mat dikhao",
  "Delete my GitHub repository",
  "Don't show my Vercel deployments",
  "Show my most recent Vercel deployment",
  "Show my failed Vercel deployments and redeploy",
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
