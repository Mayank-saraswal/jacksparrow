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
  expect(cloudTurn(text)).toStrictEqual({ plugin, hinglish });
});

it.each([
  ["Show my Supabase projects page 2", false, { page: 2 }],
  ["Show page 2 of my Supabase projects", false, { page: 2 }],
  ["Supabase projects ka page 2 dikhao", true, { page: 2 }],
  ["Mujhe Supabase ke projects page 9999 dikha do!", true, { page: 9999 }],
  ["Show my Supabase project statuses", false, { statuses: true }],
  ["Check my Supabase projects status", false, { statuses: true }],
  ["Mere Supabase projects ka status dikhao", true, { statuses: true }],
  [
    "Show my Supabase project statuses page 2",
    false,
    { statuses: true, page: 2 },
  ],
  [
    "Show page 1 of my Supabase project statuses",
    false,
    { statuses: true, page: 1 },
  ],
  [
    "Supabase projects ka status page 2 dikhao",
    true,
    { statuses: true, page: 2 },
  ],
  [
    "Supabase ke projects ka status page 9999 batao",
    true,
    { statuses: true, page: 9999 },
  ],
] as const)(
  "binds the requested Supabase fields and page for %s",
  (text, hinglish, options) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "supabase",
      hinglish,
      ...options,
    });
  },
);

it.each([
  ["Show my Cloudflare zones page 2", 2, false],
  ["Show page 2 of my Cloudflare zones", 2, false],
  ["  Could you please list page 1 of CLOUDFLARE zones? ", 1, false],
  ["Cloudflare ke zones ka page 2 dikhao", 2, true],
  ["Mere Cloudflare zones page 2 batao", 2, true],
  ["Mujhe Cloudflare ke zones page 9999 dikha do!", 9999, true],
] as const)("binds one Cloudflare zone page for %s", (text, page, hinglish) => {
  expect(cloudTurn(text)).toEqual({ plugin: "cloudflare", page, hinglish });
});

it.each([
  ["Show my Supabase projects page 0", "Show my Supabase projects page 2"],
  [
    "Supabase projects ka page 10000 dikhao",
    "Supabase projects ka page 2 dikhao",
  ],
  [
    "Show my Supabase project statuses page 10000",
    "Show my Supabase project statuses page 2",
  ],
  [
    "Supabase projects ka status page 0 dikhao",
    "Supabase projects ka status page 2 dikhao",
  ],
  ["Show my Cloudflare zones page 0", "Show my Cloudflare zones page 2"],
  [
    "Cloudflare ke zones ka page 10000 dikhao",
    "Cloudflare ke zones ka page 2 dikhao",
  ],
])("suggests a valid page without reading for %s", (text, example) => {
  const turn = cloudTurn(text);
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining(example),
  );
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
  "Show my Supabase project statuses and restart them",
  "Show my paused Supabase projects page 2",
  "Show my Supabase project statuses for acme",
  "Show my Supabase projects page 2 and Neon projects",
  "Don't check my Supabase project statuses",
  "Mere Supabase projects ka status page 2 mat dikhao",
  "Supabase projects ka page 2 dikhao aur email karo",
  "Show page 02 of my Supabase projects",
  "Show my Supabase project statuses page -1",
  "Show my Supabase project statuses page +2",
  "Show my Supabase project statuses page 1.5",
  "Show my Supabase projects page 1e2",
  "Show my Supabase projects page 2&limit=100",
  "Show page 2 of my Supabase project statuses page 3",
  "Show my Supabase projects next page",
  "Show my Neon project statuses page 2",
  "Don't show my Neon projects",
  "Mere Neon projects mat dikhao",
  "Show my Neon projects\nDelete my account",
  "Show my Cloudflare zones and edit my DNS",
  "Show page 02 of my Cloudflare zones",
  "Show my Cloudflare zones page -1",
  "Show my Cloudflare zones page +2",
  "Show my Cloudflare zones page 1.5",
  "Show my Cloudflare zones page 1e2",
  "Show my Cloudflare zones page 2&per_page=100",
  "Show my Cloudflare zones page 2 https://example.test",
  "Show page 2 of my Cloudflare zones page 3",
  "Show my active Cloudflare zones page 2",
  "Show my Cloudflare zones page 2 and edit DNS",
  "Mere Cloudflare zones page 2 mat dikhao",
  "Cloudflare ke zones ka page 2 dikhao aur email karo",
  "Show my Neon projects page 2",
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
