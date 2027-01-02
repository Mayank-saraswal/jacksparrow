import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, existsSync, lstatSync, readdirSync } from "node:fs";

// A mistaken SQL target must be rejected before opening any connection.
// The independently reviewed endpoint pins the branch. Its name alone
// cannot establish Neon project/branch provenance.
export function freshTarget(env) {
  const fail = () => {
    throw Error("Unverified bootstrap target");
  };
  if (
    env.NODE_TLS_REJECT_UNAUTHORIZED ||
    Object.keys(env).some(
      (k) =>
        env[k] &&
        /^PG(?:SSL|OPTIONS|SERVICE|HOST|PORT|USER|DATABASE|PASS|CHANNELBINDING)/.test(
          k,
        ),
    )
  )
    fail();
  let db;
  try {
    db = new URL(env.DIRECT_URL);
  } catch {
    return fail();
  }
  if (
    !["postgres:", "postgresql:"].includes(db.protocol) ||
    db.hash ||
    (db.searchParams.has("channel_binding") &&
      db.searchParams.get("channel_binding") !== "require") ||
    (db.searchParams.has("connect_timeout") &&
      !/^[1-9]\d{0,2}$/.test(db.searchParams.get("connect_timeout"))) ||
    [...db.searchParams.keys()].some(
      (k) =>
        !["sslmode", "channel_binding", "connect_timeout"].includes(k) ||
        db.searchParams.getAll(k).length !== 1,
    )
  )
    fail();
  if (
    ["127.0.0.1", "[::1]", "localhost"].includes(db.hostname) &&
    !env.HEDWIGS_BOOTSTRAP_SHA &&
    !env.HEDWIGS_NEON_DIRECT_HOST
  )
    return "local";
  if (
    !/^[0-9a-f]{40}$/.test(env.HEDWIGS_BOOTSTRAP_SHA ?? "") ||
    !/^ep-[a-z0-9-]+\.(?:c-\d+\.)?ap-southeast-1\.aws\.neon\.tech$/.test(
      db.hostname,
    ) ||
    db.hostname.includes("-pooler.") ||
    db.hostname !== env.HEDWIGS_NEON_DIRECT_HOST ||
    !db.username ||
    !db.password ||
    db.pathname !== "/hedwigs" ||
    (db.port && db.port !== "5432") ||
    !["require", "verify-full"].includes(db.searchParams.get("sslmode")) ||
    env.VERCEL ||
    env.RAILWAY_ENVIRONMENT_NAME ||
    env.CI
  )
    fail();
  return "hosted";
}

export function checkCheckout(sha) {
  const git = (...args) =>
    execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  if (
    git("rev-parse", "HEAD") !== sha ||
    git("status", "--porcelain") ||
    [".env", "prisma/.env"].some((path) => existsSync(path))
  )
    throw Error("Require clean reviewed bootstrap checkout");
}

// Prisma discovers directories, including names outside our timestamp convention.
// Refuse any path the manifest would otherwise silently skip.
export function migrationLayout(root) {
  const fail = () => {
    throw Error("Unexpected migration layout");
  };
  if (!lstatSync(root).isDirectory()) fail();
  const entries = readdirSync(root, { withFileTypes: true });
  if (!entries.some((e) => e.name === "migration_lock.toml" && e.isFile()))
    fail();
  return entries
    .filter((e) => e.name !== "migration_lock.toml")
    .map((entry) => {
      if (!entry.isDirectory() || !/^\d{14}_[a-zA-Z0-9_]+$/.test(entry.name))
        fail();
      const sql = readdirSync(root + "/" + entry.name, { withFileTypes: true });
      if (
        sql.length !== 1 ||
        sql[0].name !== "migration.sql" ||
        !sql[0].isFile()
      )
        fail();
      return root + "/" + entry.name + "/migration.sql";
    })
    .sort();
}

export function checkManifest() {
  if (
    !lstatSync("prisma").isDirectory() ||
    !lstatSync("prisma/neon").isDirectory()
  )
    throw Error("Unexpected migration layout");
  const paths = [
    "scripts/bootstrap-neon.mjs",
    "scripts/fresh-target.mjs",
    "prisma/schema.prisma",
    "prisma/neon/baseline.sql",
    "prisma/migrations/migration_lock.toml",
    ...migrationLayout("prisma/migrations"),
  ];
  if (!paths.every((p) => lstatSync(p).isFile()))
    throw Error("Unexpected bootstrap file");
  const lines = paths.map(
    (path) =>
      createHash("sha256").update(readFileSync(path)).digest("hex") +
      "  " +
      path,
  );
  if (
    lines.join("\n") + "\n" !==
    readFileSync("docs/fresh-neon.sha256", "utf8")
  )
    throw Error("Bootstrap manifest mismatch");
}

// This helper is only used for the reviewed owner test. The operator must
// independently attest project, branch, role and endpoint from the console.
export function productionPair(env) {
  const fail = () => {
    throw Error("Unverified owner-test target");
  };
  try {
    if (freshTarget(env) !== "hosted") fail();
    const direct = new URL(env.DIRECT_URL);
    const pool = new URL(env.DATABASE_URL);
    if (
      createHash("sha256").update(direct.hostname).digest("hex") !==
        "f4e587d00b071b746ce585c077707b1777ee7ff4ee1f96ea58eda29c0c52a22e" ||
      env.HEDWIGS_BOOTSTRAP_BRANCH !== "br-blue-forest-bscnn9u7" ||
      direct.username !== "hedwigs_owner" ||
      pool.username !== direct.username ||
      pool.hostname !== direct.hostname.replace(".", "-pooler.") ||
      !pool.password ||
      pool.pathname !== "/hedwigs" ||
      (pool.port && pool.port !== "5432") ||
      pool.hash ||
      !["postgres:", "postgresql:"].includes(pool.protocol) ||
      !["require", "verify-full"].includes(pool.searchParams.get("sslmode")) ||
      [...pool.searchParams].some(
        ([k, v]) =>
          pool.searchParams.getAll(k).length !== 1 ||
          !(
            k === "sslmode" ||
            (k === "channel_binding" && v === "require") ||
            (k === "pgbouncer" && v === "true") ||
            (["connect_timeout", "pool_timeout", "connection_limit"].includes(
              k,
            ) &&
              /^[1-9][0-9]{0,2}$/.test(v))
          ),
      )
    )
      fail();
    return [direct, pool].map((u) => ({
      database: "hedwigs",
      host: u.hostname,
      port: 5432,
      user: u.username,
      password: decodeURIComponent(u.password),
      ssl: { rejectUnauthorized: true },
      enableChannelBinding: true,
      connectionTimeoutMillis: 12000,
      query_timeout: 12000,
    }));
  } catch {
    return fail();
  }
}
