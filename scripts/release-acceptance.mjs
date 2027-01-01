// Local acceptance only. Requires a reviewed checkout, installed dependencies,
// generated Prisma client, Chromium, and disposable loopback Postgres + pgvector.
// RELEASE_SHA=<full sha> TEST_DATABASE_URL=<unused local db> npm run release:acceptance
// RELEASE_DIR may name a NEW directory outside the checkout. Never reuse a run.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { stripVTControlCharacters } from "node:util";

const root = realpathSync(resolve(import.meta.dirname, ".."));
const mobile = join(root, "mobile");
const nodeBin = dirname(process.execPath);
const sha = process.env.RELEASE_SHA ?? "";
const db = process.env.TEST_DATABASE_URL ?? "";
const now = () => new Date().toISOString();
const manifest = {
  version: 1,
  scope: "offline synthetic acceptance",
  status: "running",
  started: now(),
  node: process.version,
  platform: process.platform,
  stages: [],
};
let out, stage, reason, interrupted;
function requireGate(ok, message) {
  if (!ok) {
    reason = message;
    throw Error(message);
  }
}
function save() {
  const file = join(out, "manifest.json");
  writeFileSync(file + ".tmp", JSON.stringify(manifest, null, 2) + "\n");
  renameSync(file + ".tmp", file);
}
function preflight() {
  requireGate(
    process.argv.length === 2 && process.cwd() === root,
    "Run at repository root with no arguments. No partial gates.",
  );
  requireGate(
    /^[0-9a-f]{40}$/.test(sha),
    "Set RELEASE_SHA to the full lowercase checkout SHA.",
  );
  // Match the original string before URL parsing. Never normalize aliases,
  // credentials, query parameters or traversal into a permitted database.
  const match =
    /^postgresql:\/\/postgres@127\.0\.0\.1:([1-9]\d{0,4})\/(hedwigs_test\w+)$/.exec(
      db,
    );
  requireGate(
    match &&
      +match[1] <= 65535 &&
      match[2].length <= 63 &&
      match[2] === match[2].toLowerCase(),
    "Set TEST_DATABASE_URL to postgresql://postgres@127.0.0.1:<port>/hedwigs_test<unused_lowercase_suffix>.",
  );
  requireGate(
    process.platform !== "win32" && existsSync("/usr/bin/chromium"),
    "Use a POSIX fixture host with /usr/bin/chromium.",
  );
  const requested = process.env.RELEASE_DIR;
  if (requested !== undefined) {
    const path = resolve(requested);
    const dest = join(realpathSync(dirname(path)), basename(path));
    requireGate(
      dest !== root && !dest.startsWith(root + sep) && !existsSync(dest),
      "RELEASE_DIR must be new and outside the checkout.",
    );
    mkdirSync(dest, { mode: 0o700 });
    out = dest;
  } else {
    out = mkdtempSync("/tmp/hedwigs-acceptance-");
  }
  manifest.commit = sha;
  save();
  console.log("Private local evidence", out);
  mkdirSync(join(out, "tmp"));
  mkdirSync(join(out, "home"));
}

function versions() {
  const version = (cwd, name) =>
    JSON.parse(
      readFileSync(join(cwd, "node_modules", name, "package.json"), "utf8"),
    ).version;
  return {
    next: version(root, "next"),
    vitest: version(root, "vitest"),
    typescript: version(root, "typescript"),
    playwright: version(root, "playwright"),
    prisma: version(root, "prisma"),
    expo: version(mobile, "expo"),
  };
}

// No inherited PG*, API credentials, cloud profiles, NODE_OPTIONS or npm
// configuration. Browser fixtures intercept requests, provider calls are
// mocked by the suites. Run on an egress-restricted host for OS-level isolation.
function environment() {
  return {
    PATH: [nodeBin, "/usr/local/bin", "/usr/bin", "/bin"].join(":"),
    HOME: join(out, "home"),
    TMPDIR: join(out, "tmp"),
    LANG: "C.UTF-8",
    TZ: "UTC",
    CI: "1",
    NO_COLOR: "1",
    NODE_OPTIONS: "--max-old-space-size=6144",
    NEXT_TELEMETRY_DISABLED: "1",
    CHECKPOINT_DISABLE: "1",
    EXPO_NO_TELEMETRY: "1",
    EXPO_OFFLINE: "1",
    EXPO_NO_DOTENV: "1",
    npm_config_offline: "true",
    npm_config_audit: "false",
    npm_config_ignore_scripts: "true",
    npm_config_update_notifier: "false",
    npm_config_userconfig: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_OPTIONAL_LOCKS: "0",
    GIT_TERMINAL_PROMPT: "0",
  };
}
function verifyCheckout() {
  const git = (...args) =>
    execFileSync(
      "git",
      ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", ...args],
      {
        cwd: root,
        encoding: "utf8",
        env: environment(),
        stdio: ["ignore", "pipe", "ignore"],
      },
    ).trim();
  requireGate(!interrupted, "Interrupted.");
  requireGate(
    git("rev-parse", "--show-toplevel") === root &&
      git("rev-parse", "HEAD") === sha &&
      !git(
        "status",
        "--porcelain=v1",
        "--untracked-files=all",
        "--ignore-submodules=none",
      ),
    "Checkout SHA changed or checkout is dirty.",
  );
  for (const dir of [
    root,
    mobile,
    join(root, "prisma"),
    join(root, ".next/standalone"),
  ]) {
    if (!existsSync(dir)) continue;
    requireGate(
      !readdirSync(dir).some(
        (name) =>
          name === ".npmrc" ||
          (name !== ".env.example" && /^\.env(?:\.|$)/.test(name)),
      ),
      "Use a checkout without dotenv files or project npm configuration.",
    );
  }
}
function safeLine(text) {
  return stripVTControlCharacters(text)
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "[database]")
    .replace(
      /\b(?:Bearer\s+|sk[_-]|pk_(?:live|test)_)[\w.\-+/=]+/gi,
      "[redacted]",
    )
    .replace(
      /(["']?(?:authorization|cookie|password|[\w-]*(?:secret|token|api[_-]?key))["']?\s*[:=]\s*).*/gi,
      "$1[redacted]",
    );
}
function stages() {
  const database = { TEST_DATABASE_URL: db };
  const skip = { SKIP_ENV_VALIDATION: "1" };
  const build = {
    ...skip,
    DATABASE_URL: db,
    DIRECT_URL: db,
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
      "pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk",
  };
  const test = (name) => [name, ["tests/" + name + ".mjs"]];
  const screens = (name) => ({ SCREEN_DIR: join(out, "screens", name) });
  const browser = (name) => [name, ["tests/" + name + ".mjs"], screens(name)];
  const npm = join(nodeBin, "npm");
  // scripts/test-database performs exclusive CREATE DATABASE. No DROP,
  // truncation, retry, or fallback to a previously provisioned database.
  return [
    ["database", ["scripts/test-database.mjs"], database],
    ["unit", ["node_modules/.bin/vitest", "run", "--maxWorkers=1"]],
    [
      "integration",
      [
        "node_modules/.bin/vitest",
        "run",
        "--config",
        "vitest.integration.ts",
        "--reporter",
        "verbose",
        "--no-file-parallelism",
        "--testTimeout=180000",
        "--hookTimeout=60000",
      ],
      database,
    ],
    [
      "typecheck",
      ["node_modules/.bin/tsc", "--noEmit", "--incremental", "false"],
    ],
    ["lint", ["node_modules/.bin/next", "lint", "--no-cache"], skip],
    ["build", ["node_modules/.bin/next", "build"], build],
    test("standalone"),
    test("release-hold"),
    ["cold-ipv4", ["tests/release-cold.mjs", "--ipv4"], database],
    ["cold-default", ["tests/release-cold.mjs"], database],
    test("bootstrap"),
    test("vector"),
    test("verified-copy"),
    browser("browser"),
    browser("bot-ui"),
    browser("responsive"),
    [
      "expo-browser",
      ["mobile/test/report-routines.browser.mjs"],
      screens("expo-browser"),
    ],
    ["expo-test", [npm, "test"], {}, mobile],
    ["expo-typecheck", [npm, "run", "typecheck"], {}, mobile],
    [
      "expo-export",
      [npm, "run", "export", "--", "--output-dir", join(out, "export")],
      {},
      mobile,
    ],
  ];
}
async function run([name, args, env = {}, cwd = root]) {
  verifyCheckout();
  const log = name + ".log";
  const file = join(out, log);
  const hash = createHash("sha256");
  writeFileSync(file, "", { flag: "wx" });
  stage = { name, started: now(), log, status: "running" };
  manifest.stages.push(stage);
  save();
  console.log(stage.started, name, "started");
  const proc = spawn(process.execPath, args, {
    cwd,
    env: { ...environment(), ...env },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  const stop = (signal) => {
    interrupted = true;
    if (proc.pid) {
      try {
        process.kill(-proc.pid, signal);
      } catch {
        /* Already stopped. */
      }
    }
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  const done = new Promise((res, rej) => {
    proc.once("error", rej);
    proc.once("close", (code, signal) => res({ code, signal }));
  });
  async function copy(stream) {
    for await (const line of createInterface({
      input: stream,
      crlfDelay: Infinity,
    })) {
      const safe = safeLine(line) + "\n";
      appendFileSync(file, safe);
      hash.update(safe);
      if (name === "unit" || name === "integration") {
        const total = /^\s*Tests\s+(\d+) passed \((\d+)\)\s*$/.exec(
          safe.trim(),
        );
        if (total && total[1] === total[2]) stage.passed = Number(total[1]);
      } else if (name === "expo-test") {
        // Node supports both the TAP (#) and spec (ℹ) reporters.
        const summary = /^(?:#|ℹ)\s+(tests|pass)\s+(\d+)$/.exec(safe.trim());
        if (summary)
          stage[summary[1] === "tests" ? "total" : "passed"] = Number(
            summary[2],
          );
      }
    }
  }
  try {
    const [exit] = await Promise.all([
      done,
      copy(proc.stdout),
      copy(proc.stderr),
    ]);
    Object.assign(stage, exit, { sha256: hash.digest("hex"), finished: now() });
    requireGate(
      exit.code === 0 && !exit.signal && !interrupted,
      name + " failed. Review " + log,
    );
    if (name === "unit" || name === "integration" || name === "expo-test")
      requireGate(
        stage.passed > 0 &&
          (name !== "expo-test" || stage.total === stage.passed),
        name + " did not report a complete passing suite.",
      );
    if (name === "expo-export") {
      const folder = join(out, "export");
      const { fileMetadata } = JSON.parse(
        readFileSync(join(folder, "metadata.json"), "utf8"),
      );
      for (const os of ["ios", "android"]) {
        const bundle = resolve(folder, fileMetadata[os].bundle);
        requireGate(
          bundle.startsWith(folder + sep) && statSync(bundle).size > 0,
          "Missing " + os + " export.",
        );
      }
    }
    verifyCheckout();
    stage.status = "passed";
    save();
    console.log(stage.finished, name, "passed", stage.passed ?? "");
    stage = undefined;
  } catch (error) {
    if (proc.exitCode === null && !proc.signalCode) stop("SIGTERM");
    throw error;
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}
try {
  process.umask(0o077);
  preflight();
  verifyCheckout();
  manifest.versions = versions();
  const plan = stages();
  for (const [name, [script], , cwd = root] of plan) {
    requireGate(
      existsSync(resolve(cwd, script)),
      "Missing local dependency or test for " + name,
    );
  }
  for (const step of plan) await run(step);
  verifyCheckout();
  manifest.status = "passed";
  manifest.finished = now();
  save();
  console.log("Local synthetic gate passed", sha);
} catch {
  process.exitCode = 1;
  const error =
    reason ?? "Local runner failed. Verify prerequisites and private logs.";
  console.error(error);
  if (out) {
    if (stage) stage.status = "failed";
    Object.assign(manifest, { status: "failed", finished: now(), error });
    save();
  }
}
