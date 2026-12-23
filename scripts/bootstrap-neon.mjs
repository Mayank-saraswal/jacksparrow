// Only for an empty database. Historical migrations depend on Supabase roles
// and publications. Record their equivalents after loading the audited baseline.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import pg from "pg";

if (existsSync(".env")) loadEnvFile(".env");
const url = process.env.DIRECT_URL;
if (
  !url ||
  !/^postgres(ql)?:$/.test(new URL(url).protocol) ||
  new URL(url).hostname.includes("-pooler.")
) {
  throw Error("Set DIRECT_URL to a direct Postgres connection.");
}
const client = new pg.Client({
  connectionString: url,
  connectionTimeoutMillis: 15000,
});
await client.connect();
try {
  await client.query("BEGIN");
  const tables = await client.query(
    "SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r','p','v','m','f','S') LIMIT 1",
  );
  if (tables.rowCount)
    throw Error(
      "Refusing to bootstrap a nonempty public schema. Review migration status instead.",
    );
  await client.query(readFileSync("prisma/neon/baseline.sql", "utf8"));
  await client.query("COMMIT");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}

function migrate(...args) {
  execFileSync(
    process.execPath,
    ["node_modules/prisma/build/index.js", "migrate", ...args],
    {
      env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
      stdio: "inherit",
    },
  );
}
for (const entry of readdirSync("prisma/migrations").sort()) {
  if (
    /^\d{14}_/.test(entry) &&
    entry <= "20260618000000_add_org_backfilled_at_timestamps"
  ) {
    migrate("resolve", "--applied", entry);
  }
}
migrate("deploy");
