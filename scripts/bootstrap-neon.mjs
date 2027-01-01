// Only for an empty database. Historical migrations depend on Supabase roles
// and publications. Record their equivalents after loading the audited baseline.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { freshTarget, checkCheckout, checkManifest } from "./fresh-target.mjs";
import pg from "pg";

const hosted = freshTarget(process.env) === "hosted";
if (hosted) checkCheckout(process.env.HEDWIGS_BOOTSTRAP_SHA);
checkManifest();
const url = process.env.DIRECT_URL;
async function bootstrap() {
  const client = new pg.Client({
    connectionString: url,
    connectionTimeoutMillis: 15000,
    enableChannelBinding: hosted,
  });
  await client.connect();
  try {
    await client.query("BEGIN");
    if (hosted) {
      const {
        rows: [probe],
      } = await client.query(
        "SELECT current_database()='hedwigs' AND current_setting('server_version_num')::int / 10000=17 AND NOT pg_is_in_recovery() AND current_setting('transaction_read_only')='off' AND EXISTS(SELECT FROM pg_available_extensions WHERE name='vector') AS ready",
      );
      if (!probe.ready) throw Error("Unverified database");
    }
    const objects = await client.query(`
      SELECT 1 WHERE current_schema IS DISTINCT FROM 'public'
      OR EXISTS (SELECT FROM pg_namespace
        WHERE nspname <> 'public' AND nspname <> 'information_schema'
          AND nspname !~ '^pg_' AND has_schema_privilege(oid, 'CREATE'))
      OR EXISTS (SELECT FROM pg_depend WHERE refclassid = 'pg_namespace'::regclass
        AND refobjid = 'public'::regnamespace)
      OR EXISTS (SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace)
      OR EXISTS (SELECT FROM pg_proc WHERE pronamespace = 'public'::regnamespace)
      OR EXISTS (SELECT FROM pg_type WHERE typnamespace = 'public'::regnamespace)
    `);
    if (objects.rowCount)
      throw Error(
        "Refusing to bootstrap a nonempty or ambiguous schema. Review migration status instead.",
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
        env: {
          ...(hosted
            ? { PATH: process.env.PATH, CHECKPOINT_DISABLE: "1" }
            : process.env),
          DATABASE_URL: url,
          DIRECT_URL: url,
        },
        stdio: hosted ? "ignore" : "inherit",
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
}
try {
  await bootstrap();
} catch (error) {
  if (!hosted) throw error;
  throw Error(
    "Hosted bootstrap stopped. Quarantine and check database state before recovery.",
  );
}
