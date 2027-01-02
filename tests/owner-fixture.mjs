import { productionPair } from "../scripts/fresh-target.mjs";
import { ownerSource } from "../scripts/owner-source.mjs";
// Run only in the isolated runner. No credentials or hosted databases are used.
import { hash, issuer, settings } from "../src/owner/policy.mjs";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  cpSync,
  appendFileSync,
  rmSync,
} from "node:fs";
import assert from "node:assert/strict";
import { join } from "node:path";
const [dir, revision] = process.argv.slice(2);
const endpoint = process.env.OFFLINE_DIRECT_HOST;
const project = process.env.OFFLINE_PROJECT_ID;
const password = randomBytes(24).toString("hex");
const db = (h) =>
  "postgresql://hedwigs_owner:" +
  password +
  "@" +
  h +
  "/hedwigs?sslmode=require";
const env = {
  HEDWIGS_TEST_SOURCE_SHA256: ownerSource(),
  NODE_ENV: "production",
  NEXT_TELEMETRY_DISABLED: "1",
  CHECKPOINT_DISABLE: "1",
  TZ: "UTC",
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_TARGET_ENV: "production",
  VERCEL_PROJECT_ID: project,
  VERCEL_GIT_COMMIT_REF: "main",
  VERCEL_GIT_REPO_SLUG: "jacksparrow",
  VERCEL_GIT_REPO_OWNER: "Mayank-saraswal",
  VERCEL_GIT_PROVIDER: "github",
  VERCEL_GIT_COMMIT_SHA: revision,
  APP_URL: "https://www.hedwigs.site",
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
    "pk_live_" + Buffer.from("clerk.hedwigs.site$").toString("base64url"),
  CLERK_SECRET_KEY: "sk_live_" + randomBytes(20).toString("hex"),
  HEDWIGS_RELEASE_STAGE: "owner-test",
  HEDWIGS_DRAIN: "1",
  HEDWIGS_TEST_GUARDS: "sso-all+restricted+sync-off",
  HEDWIGS_TEST_UNTIL: new Date(Date.now() + 7200000).toISOString(),
  HEDWIGS_TEST_OWNER_SHA256: hash(issuer + "\nuser_FictionalTester14"),
  DIRECT_URL: db(endpoint),
  DATABASE_URL: db(endpoint.replace(".", "-pooler.")),
  ...Object.fromEntries(
    [
      "OPENAI_API_KEY",
      "LITELLM_API_KEY",
      "CORSAIR_KEK",
      "INNGEST_EVENT_KEY",
      "INNGEST_SIGNING_KEY",
      "GOOGLE_CLIENT_SECRET",
      "SUPABASE_SERVICE_ROLE_KEY",
      "SLACK_SIGNING_SECRET",
      "DAYTONA_API_KEY",
    ].map((k) => [k, "canary-" + randomBytes(20).toString("hex")]),
  ),
};
settings(env);
const operator = {
  DIRECT_URL: env.DIRECT_URL,
  DATABASE_URL: env.DATABASE_URL,
  HEDWIGS_BOOTSTRAP_SHA: revision,
  HEDWIGS_NEON_DIRECT_HOST: endpoint,
  HEDWIGS_BOOTSTRAP_BRANCH: "br-blue-forest-bscnn9u7",
};
assert.equal(productionPair(operator).length, 2);
for (const bad of [
  { CI: "1" },
  { VERCEL: "1" },
  { HEDWIGS_BOOTSTRAP_BRANCH: "other" },
  { DATABASE_URL: env.DIRECT_URL },
  { DATABASE_URL: env.DATABASE_URL + "&host=other.invalid" },
  {
    DIRECT_URL: db("ep-mismatch.c-7.ap-southeast-1.aws.neon.tech"),
    HEDWIGS_NEON_DIRECT_HOST: "ep-mismatch.c-7.ap-southeast-1.aws.neon.tech",
  },
  { DATABASE_URL: env.DATABASE_URL.replace("hedwigs_owner", "wrong") },
])
  assert.throws(() => productionPair({ ...operator, ...bad }));
console.log(
  "Pinned operator pair accepted and seven unsafe operator settings refused.",
);
// A disposable clean copy exercises ignored-build logic before installation.
const copy = join(dir, "inputs");
mkdirSync(copy);
for (const path of [
  "src",
  "scripts",
  "prisma",
  "public",
  "docs/fresh-neon.sha256",
  "package.json",
  "bun.lock",
  "tsconfig.json",
  "next.config.js",
  "postcss.config.js",
  "eslint.config.js",
  "vercel.json",
  "patches",
  ".gitignore",
  ".github/workflows",
])
  cpSync(path, join(copy, path), { recursive: true });
function admission() {
  return execFileSync(process.execPath, ["scripts/owner-ignore.mjs"], {
    env,
    cwd: copy,
    encoding: "utf8",
  });
}
assert.equal(admission(), "owner-test");
for (const path of [
  "api/function.js",
  "bunfig.toml",
  "middleware.ts",
  "app/route.ts",
  "next.config.mjs",
  ".npmrc",
  "vercel.ts",
]) {
  if (path.includes("/")) mkdirSync(join(copy, path.split("/")[0]));
  writeFileSync(join(copy, path), "synthetic");
  assert.equal(admission(), "");
  rmSync(join(copy, path.split("/")[0]), { recursive: true });
}
appendFileSync(
  join(copy, "patches/@corsair-dev+zoom@0.1.3.patch"),
  "synthetic",
);
assert.equal(admission(), "");
console.log(
  "Reviewed copy accepted. Dependency patch and seven alternate entrypoints refused.",
);
const cfg = JSON.parse(readFileSync("vercel.json", "utf8"));
assert.equal(cfg.git.deploymentEnabled.main, true);
assert.equal(cfg.buildCommand, "npm run build");
const run = (variables) => {
  try {
    execFileSync("/bin/sh", ["-c", cfg.ignoreCommand], {
      env: { ...variables, PATH: process.env.PATH },
      stdio: "ignore",
    });
    return 0;
  } catch (e) {
    return e.status;
  }
};
for (const ref of ["main", "refs/heads/main"])
  assert.equal(run({ ...env, VERCEL_GIT_COMMIT_REF: ref }), 1);
assert.equal(run({ ...env, HEDWIGS_TEST_SOURCE_SHA256: "0".repeat(64) }), 0);
const invalid = [
  { HEDWIGS_TEST_SOURCE_SHA256: "" },
  { VERCEL: "" },
  { VERCEL_TARGET_ENV: "preview" },
  { VERCEL_GIT_COMMIT_REF: "local/hedwigs-production-owner" },
  { VERCEL_ENV: "preview" },
  { VERCEL_PROJECT_ID: project + "x" },
  { VERCEL_GIT_PROVIDER: "other" },
  { VERCEL_GIT_REPO_OWNER: "other" },
  { VERCEL_GIT_REPO_SLUG: "copy" },
  { VERCEL_GIT_COMMIT_SHA: "" },
  { VERCEL_GIT_PULL_REQUEST_ID: "12" },
  { HEDWIGS_RELEASE_STAGE: "active" },
  { HEDWIGS_TEST_GUARDS: "" },
  { HEDWIGS_PRODUCTION_READY: "1" },
  { HEDWIGS_RELEASE_SHA: "f".repeat(40) },
  { HEDWIGS_PUBLIC_ONLY: "1" },
  { HEDWIGS_CONTEXT_MODE: "on" },
  { HEDWIGS_DRAIN: "0" },
  { HEDWIGS_TEST_OWNER_SHA256: "" },
  { HEDWIGS_TEST_UNTIL: new Date(0).toISOString() },
  { HEDWIGS_TEST_UNTIL: new Date(Date.now() + 8 * 86400000).toISOString() },
  { APP_URL: "https://hedwigs.site" },
  { NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_other" },
  { CLERK_SECRET_KEY: "sk_test_other" },
  { CLERK_PROXY_URL: "https://example.test" },
  { DIRECT_URL: db("other.invalid") },
  { DATABASE_URL: db(endpoint) },
  { DATABASE_URL: env.DATABASE_URL + "&host=other.invalid" },
  {
    DATABASE_URL: env.DATABASE_URL.replace(
      "sslmode=require",
      "sslmode=disable",
    ),
  },
  { NODE_TLS_REJECT_UNAUTHORIZED: "0" },
  { HEDWIGS_SIGNED_EVENTS: "1" },
  { HEDWIGS_GMAIL_RECONCILE: "1" },
];
for (const change of invalid) {
  const v = { ...env, ...change };
  assert.throws(() => settings(v));
  assert.equal(run(v), 0);
}
console.log(
  "Main Git triggers accepted 2, unsafe configurations rejected",
  invalid.length,
);
writeFileSync(join(dir, "fixture.json"), JSON.stringify(env), { mode: 0o600 });
execFileSync("npm", ["run", "build"], {
  env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
  stdio: "inherit",
});
