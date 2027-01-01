// Offline release diagnostic. Never pass a real database or live credentials.
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  copyFileSync,
  realpathSync,
} from "node:fs";
import { spawn, execFileSync } from "node:child_process";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { digest, summarize } from "./score.mjs";
import { seed, sources, tasks, smoke } from "./schedule.mjs";
const [baseline, out, option] = process.argv.slice(2);
const test = option === "--smoke";
assert(!option || test);
const url = process.env.TEST_DATABASE_URL ?? "";
assert(
  /^postgresql:\/\/postgres@127\.0\.0\.1:\d{4,5}\/hedwigs_test_eval_[a-z0-9_]+$/.test(
    url,
  ),
  "Use new isolated loopback DB",
);
const dir = resolve(out);
const roots = { base: realpathSync(baseline), candidate: realpathSync(".") };
const git = (cwd, ...args) =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const hashPath = (cwd, file) => digest(readFileSync(resolve(cwd, file)));
function provenance() {
  const apps = Object.fromEntries(
    Object.entries(roots).map(([arm, root]) => {
      const sha = git(root, "rev-parse", "HEAD");
      if (!test) assert(!git(root, "status", "--porcelain"), "Dirty checkout");
      assert.equal(
        git(root, "rev-parse", "HEAD:bun.lock"),
        git(".", "rev-parse", "HEAD:bun.lock"),
      );
      const tree = git(root, "rev-parse", "HEAD^{tree}");
      const pin = (p) => git(root, "rev-parse", "HEAD:" + p);
      return [
        arm,
        {
          sha,
          tree,
          schema: pin("prisma"),
          prompt: pin("src/server/agent/context.ts"),
          policy: pin("src/server/agent/routing.ts"),
          tools: pin("src/server/agent/runtime.ts"),
          lock: pin("bun.lock"),
        },
      ];
    }),
  );
  assert.equal(apps.base.sha, "571f78a508e22f38d8e6aea7f6d9d57e86947586");
  return {
    version: 1,
    apps,
    sources,
    seed,
    node: process.version,
    model: "offline-abstain-v1",
    rate: "offline-zero-v1",
    mode: "compact",
    isCalibration: test,
    control: Object.fromEntries(
      [
        "capture.spec.mjs",
        "run.mjs",
        "vitest.config.mjs",
        "isolate.cjs.fixture",
        "schedule.mjs",
        "score.mjs",
      ].map((p) => [p, hashPath(".", "tests/quality/" + p)]),
    ),
  };
}
const manifest = provenance();
const workload = test ? smoke() : tasks();
mkdirSync(dir, { mode: 0o700 });
const record = (name, obj) =>
  writeFileSync(resolve(dir, name), JSON.stringify(obj, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
record("provenance.json", manifest);
assert(!/\s/.test(dir));
copyFileSync("tests/quality/isolate.cjs.fixture", resolve(dir, "isolate.cjs"));
const launch = (args, env = {}) =>
  new Promise((ok, fail) => {
    const child = spawn(process.execPath, args, {
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        TMPDIR: dir,
        TEST_DATABASE_URL: url,
        CI: "1",
        NODE_OPTIONS: "--require=" + resolve(dir, "isolate.cjs"),
        EVAL_DIR: dir,
        TZ: "UTC",
        LANG: "C.UTF-8",
        EVAL_SMOKE: test ? "1" : "0",
        ...env,
      },
      stdio: "ignore",
    });
    child.on("error", fail);
    child.on("exit", (code) =>
      code === 0
        ? ok()
        : fail(
            Error(
              "Offline process failed: " +
                (env.ARM ?? "require a new test database"),
            ),
          ),
    );
  });
await launch(["scripts/test-database.mjs"]);
await Promise.all(
  Object.entries(roots).map(([ARM, EVAL_SOURCE]) =>
    launch(
      [
        "node_modules/vitest/vitest.mjs",
        "run",
        "--config",
        "tests/quality/vitest.config.mjs",
      ],
      { ARM, EVAL_SOURCE },
    ),
  ),
);
assert.deepEqual(provenance(), manifest, "version drift");
const plan = workload.slice().sort((a, b) => a.order - b.order);
const observations = Array.from({ length: 2 * plan.length }, (_, i) => {
  const x = JSON.parse(readFileSync(resolve(dir, i + ".json"), "utf8"));
  const row = plan[Math.floor(i / 2)];
  assert.equal(x.n, row.n);
  assert.equal(x.arm === row.first, i % 2 === 0);
  return x;
});
if (test) {
  const failed = observations.filter((x) => !x.grade.pass);
  console.log({
    failures: failed.map(({ n, state, grade, arm }) => ({
      n,
      state,
      grade,
      arm,
    })),
  });
  assert(!failed.length, "Calibration failed");
} else {
  const report = summarize(observations, workload);
  record("result.json", {
    ...report,
    inputs: digest(JSON.stringify({ manifest, observations })),
  });
  console.log(report.checks);
  if (!report.offlinePass) process.exitCode = 2;
}
