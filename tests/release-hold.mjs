// Exercise both interlocks offline. Do not call a deployment CLI or workflow.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  symlinkSync,
  rmSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { parse } from "yaml";
const config = JSON.parse(readFileSync("vercel.json", "utf8"));
const reviewBranches = [
  "local/hedwigs-production-owner",
  "hedwigs-review-9b038ba-c41e",
  "local/hedwigs-reviewed-eval",
  "local/hedwigs-protected-review",
  "local/hedwigs-reviewed-fix",
  "hedwigs-review-20270101-core",
  "local/hedwigs-combined-review",
  "local/hedwigs-production-budget",
  "local/hedwigs-effect-recovery",
];
const reviewRefs = reviewBranches.flatMap((name) => [
  name,
  "refs/heads/" + name,
]);
assert.equal(config.git.deploymentEnabled.main, true);
for (const branch of [
  "local/hedwigs-production-candidate",
  ...reviewBranches,
])
  assert.equal(config.git.deploymentEnabled[branch], false, branch);
assert.deepEqual(readdirSync(".github/workflows"), ["deploy.yml"]);
assert.deepEqual(
  parse(readFileSync(".github/workflows/deploy.yml", "utf8")).on,
  { workflow_dispatch: null },
);
process.env.SKIP_ENV_VALIDATION = "1";
let n = 0;
for (const [branch, env, blocked] of [
  ["main", "preview", true],
  ["refs/heads/main", "preview", true],
  ...reviewRefs.flatMap((ref) => [
    [ref, "preview", true],
    [ref, "production", true],
  ]),
  ["", "preview", true],
  ["refs/heads/", "preview", true],
  ["local/hedwigs-production-candidate", "preview", true],
  ["refs/heads/local/hedwigs-production-candidate", "preview", true],
  ["unrelated", "production", true],
  ["unrelated", "preview", false],
]) {
  for (const ready of ["0", "1"])
    for (const planner of ["0", "1"]) {
      const flags = {
        VERCEL: "1",
        VERCEL_ENV: env,
        VERCEL_GIT_COMMIT_REF: branch,
        HEDWIGS_PRODUCTION_READY: ready,
        HEDWIGS_PUBLIC_ONLY: planner,
      };
      const test = spawnSync("/bin/sh", ["-c", config.ignoreCommand], {
        env: flags,
      });
      assert.equal(test.status, blocked ? 0 : 1);
      Object.assign(process.env, flags);
      const load = () => import("../next.config.js?hold=" + ++n);
      if (blocked) await assert.rejects(load, /Hedwigs release hold/);
      else
        assert.equal((await load()).default.env.HEDWIGS_PUBLIC_ONLY, planner);
    }
}
console.log(
  n +
    " Vercel ignore + Next build checks and manual workflow passed. Remote settings remain unverified.",
);

const railway = JSON.parse(readFileSync("railway.json", "utf8"));
assert.deepEqual(railway.build, {
  builder: "DOCKERFILE",
  dockerfilePath: "Dockerfile",
});
const docker = readFileSync(railway.build.dockerfilePath, "utf8");
const guard = docker
  .split("\n")
  .find((line) => line.startsWith("RUN "))
  ?.slice(4);
assert.ok(guard && guard.includes("HEDWIGS_LOCAL_REHEARSAL"));
let dockerChecks = 0;
for (const branch of ["", "main", ...reviewRefs])
  for (const env of ["", "production"])
    for (const optIn of ["", "offline-only"]) {
      const test = spawnSync("/bin/sh", ["-c", guard], {
        env: {
          RAILWAY_GIT_BRANCH: branch,
          RAILWAY_ENVIRONMENT_NAME: env,
          HEDWIGS_LOCAL_REHEARSAL: optIn,
        },
      });
      assert.equal(test.status, !branch && !env && optIn ? 0 : 1);
      dockerChecks++;
    }
console.log(dockerChecks, "Docker guard checks passed. No image built.");

// Production is manual, revision-pinned and staged. All fixture values are
// fabricated. Never send them to a service or load a production environment.
const { releasePolicy } = await import("../scripts/release-policy.mjs");
const { binding, reviewIdentity } =
  await import("../scripts/production-binding.mjs");
const { freshTarget, checkManifest, migrationLayout } =
  await import("../scripts/fresh-target.mjs");
const sha = "a".repeat(40);
const verify = {
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_GIT_COMMIT_REF: "main",
  VERCEL_GIT_COMMIT_SHA: sha,
  HEDWIGS_RELEASE_SHA: sha,
  HEDWIGS_RELEASE_STAGE: "verify",
  HEDWIGS_CLERK_INSTANCE_ID: "ins_TestOnly",
  HEDWIGS_NEON_DIRECT_HOST: "ep-fictional.c-2.ap-southeast-1.aws.neon.tech",
  HEDWIGS_DRAIN: "1",
  CLERK_SECRET_KEY: "sk_live_" + "fictional",
  CLERK_WEBHOOK_SIGNING_SECRET: "whsec_" + "fictional",
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
    "pk_live_" + Buffer.from("clerk.hedwigs.site$").toString("base64"),
  APP_URL: "https://www.hedwigs.site",
  CORSAIR_KEK: Buffer.alloc(32, 42).toString("base64"),
  DATABASE_URL:
    "postgresql://fake:fixture@ep-fictional-pooler.c-2.ap-southeast-1.aws.neon.tech/hedwigs?sslmode=require",
  DIRECT_URL:
    "postgresql://fake:fixture@ep-fictional.c-2.ap-southeast-1.aws.neon.tech/hedwigs?sslmode=require",
};
const active = {
  ...verify,
  HEDWIGS_RELEASE_STAGE: "active",
  HEDWIGS_DRAIN: "0",
  HEDWIGS_PRODUCTION_READY: "1",
  INNGEST_EVENT_KEY: "offline",
  INNGEST_SIGNING_KEY: "signkey-prod-" + "offline",
  LITELLM_API_KEY: "offline",
  HEDWIGS_FAST_MODEL: "test-model",
  HEDWIGS_REASONING_MODEL: "test-model",
};
for (const f of [verify, active]) {
  const fake = {
    id: f.HEDWIGS_CLERK_INSTANCE_ID,
    environment_type: "production",
  };
  const mock = async (url, opts) => {
    assert.equal(url, "https://api.clerk.com/v1/instance");
    assert.equal(opts.redirect, "error");
    assert.equal(opts.method, "GET");
    assert.equal(opts.cache, "no-store");
    return Response.json(fake);
  };
  f.HEDWIGS_RELEASE_BINDING = await reviewIdentity(f, mock);
  assert.equal(f.HEDWIGS_RELEASE_BINDING, binding(f));
  for (const response of [
    Response.json({ ...fake, id: "ins_Legacy" }),
    Response.json({ ...fake, environment_type: "development" }),
    new Response(null, { status: 401 }),
    new Response(null, { status: 302 }),
    new Response("invalid"),
  ])
    await assert.rejects(
      reviewIdentity(f, async () => response),
      /unverified/,
    );
}
let called = false;
await assert.rejects(
  reviewIdentity({ ...verify, NODE_TLS_REJECT_UNAUTHORIZED: "0" }, async () => {
    called = true;
  }),
  /unverified/,
);
assert.equal(called, false);
checkManifest();
const layout = mkdtempSync(tmpdir() + "/hedwigs-layout-");
try {
  writeFileSync(layout + "/migration_lock.toml", "");
  const base = layout + "/20270101000000_test";
  mkdirSync(base);
  writeFileSync(base + "/migration.sql", "");
  assert.deepEqual(migrationLayout(layout), [base + "/migration.sql"]);
  for (const name of [".stale", "noversion"]) {
    mkdirSync(layout + "/" + name);
    assert.throws(() => migrationLayout(layout), /layout/);
    rmSync(layout + "/" + name, { recursive: true });
  }
  symlinkSync(base, layout + "/20270101000001_other");
  assert.throws(() => migrationLayout(layout), /layout/);
  rmSync(layout + "/20270101000001_other");
  writeFileSync(base + "/extra.sql", "");
  assert.throws(() => migrationLayout(layout), /layout/);
  rmSync(base + "/extra.sql");
  rmSync(base + "/migration.sql");
  symlinkSync(layout + "/migration_lock.toml", base + "/migration.sql");
  assert.throws(() => migrationLayout(layout), /layout/);
} finally {
  rmSync(layout, { recursive: true });
}

const boot = {
  DIRECT_URL: verify.DIRECT_URL,
  HEDWIGS_NEON_DIRECT_HOST: verify.HEDWIGS_NEON_DIRECT_HOST,
  HEDWIGS_BOOTSTRAP_SHA: sha,
};
assert.equal(freshTarget(boot), "hosted");
assert.equal(
  freshTarget({ DIRECT_URL: "postgresql://localhost/test" }),
  "local",
);
for (const patch of [
  { HEDWIGS_BOOTSTRAP_SHA: "" },
  { NODE_TLS_REJECT_UNAUTHORIZED: "0" },
  { PGSSLMODE: "disable" },
  { DIRECT_URL: verify.DIRECT_URL + "&channel_binding=disable" },
  { HEDWIGS_NEON_DIRECT_HOST: "other" },
  { DIRECT_URL: verify.DATABASE_URL },
  { DIRECT_URL: verify.DIRECT_URL.replace("/hedwigs", "/legacy") },
  { DIRECT_URL: verify.DIRECT_URL.replace("fictional", "preview") },
  { DIRECT_URL: verify.DIRECT_URL.replace("require", "disable") },
  { DIRECT_URL: verify.DIRECT_URL + "&sslmode=require" },
  { DIRECT_URL: verify.DIRECT_URL + "&host=localhost" },
  { DIRECT_URL: "postgresql://localhost/test?host=elsewhere" },
  { VERCEL: "1" },
  { CI: "1" },
  { RAILWAY_ENVIRONMENT_NAME: "production" },
])
  assert.throws(() => freshTarget({ ...boot, ...patch }), /Unverified/);
let refused = 0;
function reject(flags) {
  assert.throws(() => releasePolicy(flags), /Hedwigs release hold/);
  refused++;
}
for (const flags of [verify, active]) {
  assert.deepEqual(releasePolicy(flags), {
    stage: flags.HEDWIGS_RELEASE_STAGE,
    revision: sha,
  });
  for (const key of Object.keys(flags)) reject({ ...flags, [key]: "" });
  for (const toggle of [
    "HEDWIGS_DRAIN",
    "HEDWIGS_PRODUCTION_READY",
    "HEDWIGS_CONTEXT_MODE",
    "HEDWIGS_SIGNED_EVENTS",
    "HEDWIGS_GMAIL_RECONCILE",
    "VERCEL_GIT_COMMIT_REF",
    "VERCEL_GIT_COMMIT_SHA",
  ])
    assert.notEqual(binding({ ...flags, [toggle]: "changed" }), binding(flags));
  for (const field of [
    "CLERK_SECRET_KEY",
    "CLERK_WEBHOOK_SIGNING_SECRET",
    "CORSAIR_KEK",
    "HEDWIGS_CLERK_INSTANCE_ID",
    "DIRECT_URL",
    "DATABASE_URL",
    "HEDWIGS_RELEASE_BINDING",
    ...(flags === active
      ? [
          "LITELLM_API_KEY",
          "INNGEST_SIGNING_KEY",
          "INNGEST_EVENT_KEY",
          "HEDWIGS_FAST_MODEL",
        ]
      : []),
  ])
    reject({ ...flags, [field]: flags[field] + "old" });
  for (const change of [
    { HEDWIGS_NEON_DIRECT_HOST: "ep-preview.c-2.ap-southeast-1.aws.neon.tech" },
    { NODE_TLS_REJECT_UNAUTHORIZED: "0" },
    { DATABASE_URL: verify.DATABASE_URL + "&channel_binding=disable" },
    { DIRECT_URL: verify.DIRECT_URL + "&connect_timeout=3&connect_timeout=4" },
    { VERCEL_TARGET_ENV: "preview" },
    { DEMO_EMAILS: "test" },
    { CLERK_API_URL: "https://invalid.test" },
    { WHATSAPP_TOKEN: "legacy" },
    { TELEGRAM_BOT_TOKEN: "legacy" },
    { NEXT_PUBLIC_SUPABASE_URL: "https://legacy.invalid" },
    { GOOGLE_CLIENT_SECRET: "old" },
    { DODO_PAYMENTS_WEBHOOK_KEY: "old" },
    { VERCEL_ENV: "preview" },
    // Even a correctly bound verify or active environment cannot release a review ref.
    ...reviewRefs.map((ref) => ({ VERCEL_GIT_COMMIT_REF: ref })),
    { HEDWIGS_RELEASE_SHA: "b".repeat(40) },
    { HEDWIGS_PUBLIC_ONLY: "1" },
    { SKIP_ENV_VALIDATION: "1" },
    { CLERK_SECRET_KEY: "sk_test_bad" },
    { CORSAIR_KEK: Buffer.alloc(31, 42).toString("base64") },
    { NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_bad" },
    { APP_URL: "https://hedwigs.site" },
    { DIRECT_URL: verify.DATABASE_URL },
    { DATABASE_URL: verify.DATABASE_URL.replace("fictional", "other") },
    { DATABASE_URL: verify.DATABASE_URL.replace("require", "disable") },
    { DIRECT_URL: verify.DIRECT_URL.replace("/hedwigs", "/old") },
    { DIRECT_URL: verify.DIRECT_URL + "&host=other.invalid" },
    { INNGEST_DEV: "1" },
    { VERCEL_GIT_COMMIT_REF: "unreviewed" },
    { HEDWIGS_CONTEXT_MODE: "compact" },
    { HEDWIGS_CONTEXT_MODE: "shadow" },
    { HEDWIGS_SIGNED_EVENTS: "1" },
    { HEDWIGS_GMAIL_RECONCILE: "1" },
    { INNGEST_ENABLE_UNAUTHED_SYNC: "1" },
    { INNGEST_SIGNING_KEY_FALLBACK: "old" },
    { INNGEST_EVENT_API_BASE_URL: "https://other.invalid" },
    { OPENAI_API_KEY: "direct" },
  ])
    reject({
      ...flags,
      ...change,
      HEDWIGS_RELEASE_BINDING: binding({ ...flags, ...change }),
    });
}
for (const key of [
  "INNGEST_EVENT_KEY",
  "INNGEST_SIGNING_KEY",
  "LITELLM_API_KEY",
  "HEDWIGS_PRODUCTION_READY",
  "HEDWIGS_DRAIN",
])
  reject({ ...verify, [key]: active[key] });
reject({ ...active, INNGEST_SIGNING_KEY: "signkey-test-not-live" });
reject({ ...active, HEDWIGS_DRAIN: "1" });
reject({ ...active, HEDWIGS_PRODUCTION_READY: "0" });
console.log(
  "2 isolated stages accepted,",
  refused,
  "unsafe release configurations refused.",
);

// Check Next's frozen runtime values in the health-only build.
// The last denied-branch probe left the readiness flag set.
delete process.env.HEDWIGS_PRODUCTION_READY;
Object.assign(process.env, verify);
delete process.env.SKIP_ENV_VALIDATION;
delete process.env.HEDWIGS_PUBLIC_ONLY;
const staged = (await import("../next.config.js?verify=" + ++n)).default;
assert.equal(staged.env.HEDWIGS_BUILD_STAGE, "verify");
assert.equal(staged.env.HEDWIGS_BUILD_SHA, sha);
assert.equal(staged.env.HEDWIGS_CONTEXT_MODE, "off");
assert.equal(staged.env.HEDWIGS_SIGNED_EVENTS, "0");
assert.equal(staged.env.HEDWIGS_GMAIL_RECONCILE, "0");

// The legacy manual command must fail before loading configuration or an SDK.
const watch = readFileSync("scripts/gmail-watch.ts", "utf8");
assert.doesNotMatch(watch, /import|require\(|process\.env|fetch\(/);
const held = spawnSync(process.execPath, ["--input-type=module", "-e", watch], {
  env: {},
});
assert.equal(held.status, 1);
assert.match(held.stderr.toString(), /registration is held/);

// Exercise Next itself with an otherwise valid active binding. Neither a key
// nor a release binding can approve a provider contract.
for (const contract of ["", '{"approved":true}']) {
  const flags = { ...active, HEDWIGS_GATEWAY_CONTRACT: contract };
  Object.assign(process.env, flags, {
    HEDWIGS_RELEASE_BINDING: binding(flags),
  });
  delete process.env.SKIP_ENV_VALIDATION;
  delete process.env.HEDWIGS_PUBLIC_ONLY;
  await assert.rejects(
    import("../next.config.js?budget=" + ++n),
    /gateway contract unverified/,
  );
}
console.log("Missing and self-asserted production budgets refused at build");
