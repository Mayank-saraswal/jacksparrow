// Exercise both interlocks offline. Do not call a deployment CLI or workflow.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { parse } from "yaml";
const config = JSON.parse(readFileSync("vercel.json", "utf8"));
const review = "hedwigs-review-9b038ba-c41e";
for (const branch of ["main", review])
  assert.equal(config.git.deploymentEnabled[branch], false);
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
  [review, "preview", true],
  ["refs/heads/" + review, "preview", true],
  ["", "preview", true],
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

const docker = readFileSync("Dockerfile", "utf8");
const guard = docker
  .split("\n")
  .find((line) => line.startsWith("RUN "))
  ?.slice(4);
assert.ok(guard && guard.includes("HEDWIGS_LOCAL_REHEARSAL"));
for (const branch of ["", "main", review])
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
    }
console.log("12 Docker guard checks passed. No image built.");
