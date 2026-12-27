import { expect, it } from "vitest";
import { cloudPlugins, cloudTurn, isCloudPlugin } from "./cloud-request";

const id = "89d6c110-7c69-46ce-b5f7-30b797262ab0";

it("accepts only the exact registered connector keys", () => {
  expect(cloudPlugins).toHaveLength(7);
  expect(cloudPlugins.every(isCloudPlugin)).toBe(true);
  for (const key of ["Stripe", " stripe", "neon/", "__proto__", "github"])
    expect(isCloudPlugin(key)).toBe(false);
});

it.each([
  ["Show my Supabase projects", "supabase", false],
  ["Mere Supabase projects dikhao", "supabase", true],
  ["  Could you please list  my NEON projects? ", "neon", false],
  ["Mujhe Neon ke projects dikha do", "neon", true],
  ["Show me my Cloudflare zones!", "cloudflare", false],
  ["Cloudflare ke zones list kro", "cloudflare", true],
  ["Cloudflare ke zones batao", "cloudflare", true],
  ["List Sentry organizations", "sentry", false],
  ["Meri Sentry organizations dikhao", "sentry", true],
  ["Show my PagerDuty incidents", "pagerduty", false],
  ["Mere PagerDuty incidents dikhao", "pagerduty", true],
  ["Show my active Stripe products", "stripe", false],
  ["List Stripe active products", "stripe", false],
  ["Stripe ke active products list karo", "stripe", true],
] as const)("allows one named read for %s", (text, plugin, hinglish) => {
  expect(cloudTurn(text)).toEqual({ plugin, hinglish });
});

it.each([
  ["Show my Higgsfield request " + id + " status", false],
  ["Check Higgsfield status " + id.toUpperCase(), false],
  ["Show the status of my Higgsfield request " + id, false],
  ["Mere Higgsfield request " + id + " ka status dikhao", true],
] as const)("binds the full Higgsfield request for %s", (text, hinglish) => {
  expect(cloudTurn(text)).toEqual({
    plugin: "higgsfield",
    requestId: id,
    hinglish,
  });
});

it.each([
  "Supabase projects",
  "Show Supabase projects except private ones",
  "Show my Supabase and Neon projects",
  "Don't show my Neon projects",
  "Mere Neon projects mat dikhao",
  "Show my Neon projects\nDelete my account",
  "Show my Cloudflare zones and edit my DNS",
  "Create a Cloudflare zone",
  "Show my Sentry organizations https://example.test",
  "Show my Sentry issues",
  "PagerDuty incidents resolve karo",
  "Show my PagerDuty incident titles",
  "Show my Stripe products",
  "Refund my Stripe payment",
  "Show my active Stripe products and email them",
  "Higgsfield status",
  "Show my Higgsfield request " + id.slice(1) + " status",
  "Check Higgsfield status https://example.test/" + id,
  "Check Higgsfield status " + id + "/cancel",
  "Check Higgsfield status " + id + " and " + id,
  "Generate a Higgsfield video",
])("clarifies without authorizing a read for %s", (text) => {
  const turn = cloudTurn(text);
  expect(turn).toHaveProperty("clarification");
  expect(turn).not.toHaveProperty("plugin");
  expect(JSON.stringify(turn)).not.toContain(id);
});

it.each([
  "What is Supabase?",
  "How do I create a Neon project?",
  "Remind me to check my Stripe products tomorrow",
  "Watch this job https://jobs.lever.co/stripe/" + id,
  "Is job ko track karo https://jobs.lever.co/sentry/" + id,
  "Show my release watch status for https://github.com/supabase/supabase",
  "Show my GitHub PR https://github.com/cloudflare/example/pull/5",
  "Show my Railway projects",
])("preserves unrelated workflows for %s", (text) => {
  expect(cloudTurn(text)).toBeUndefined();
});
