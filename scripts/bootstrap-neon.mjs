// Only for an empty database. Historical migrations depend on Supabase roles
// and publications. Record their equivalents after loading the audited baseline.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import {
  freshTarget,
  checkCheckout,
  checkManifest,
  productionPair,
} from "./fresh-target.mjs";
import pg from "pg";

const hosted = freshTarget(process.env) === "hosted";
if (hosted) checkCheckout(process.env.HEDWIGS_BOOTSTRAP_SHA);
checkManifest();
const url = process.env.DIRECT_URL;
async function bootstrap() {
  const pair = hosted ? productionPair(process.env) : null;
  const client = new pg.Client(
    pair?.[0] ?? {
      connectionString: url,
      connectionTimeoutMillis: 15000,
      enableChannelBinding: hosted,
    },
  );
  await client.connect();
  try {
    await client.query("BEGIN");
    if (hosted) {
      // A configured pool URL is not proof that the pool works. Verify both
      // authenticated sessions can see the same transaction lock before DDL.
      const direct = (
        await client.query(
          "SELECT pg_backend_pid() AS pid, pg_try_advisory_xact_lock(176325,79121) AS acquired",
        )
      ).rows[0];
      if (!direct.acquired) throw Error("Concurrent bootstrap");
      const pooled = new pg.Client(pair[1]);
      try {
        await pooled.connect();
        const same = await pooled.query(
          `SELECT 1 WHERE current_database()='hedwigs' AND current_user='hedwigs_owner'
          AND EXISTS (SELECT FROM pg_catalog.pg_locks WHERE pid=$1 AND locktype='advisory'
          AND classid=176325 AND objid=79121 AND objsubid=2 AND granted
          AND database=(SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database()))`,
          [direct.pid],
        );
        if (same.rowCount !== 1) throw Error("Unverified pool");
      } finally {
        await pooled.end();
      }
      const {
        rows: [probe],
      } = await client.query(
        "SELECT current_database()='hedwigs' AND current_setting('server_version_num')::int / 10000=17 AND NOT pg_is_in_recovery() AND current_setting('transaction_read_only')='off' AND EXISTS(SELECT FROM pg_available_extensions WHERE name='vector') AS ready",
      );
      if (!probe.ready) throw Error("Unverified database");
    }
    // PostgreSQL 17 Neon creates precisely these two schema dependencies.
    // Never delete provider grants or exempt a partial, extra or altered ACL.
    const dependencies = await client.query(`
      SELECT CASE WHEN d.classid='pg_default_acl'::regclass AND d.deptype='a'
        AND d.objsubid=0 AND d.refobjsubid=0 AND a.defaclnamespace=d.refobjid
        AND pg_get_userbyid(a.defaclrole)='cloud_admin'
        THEN a.defaclobjtype::text || ':' || a.defaclacl::text END AS shape
      FROM pg_catalog.pg_depend d LEFT JOIN pg_catalog.pg_default_acl a ON a.oid=d.objid
      WHERE d.refclassid='pg_namespace'::regclass AND d.refobjid='public'::regnamespace
      ORDER BY a.defaclobjtype::text COLLATE "C" LIMIT 3`);
    if (
      (hosted || dependencies.rowCount) &&
      !(
        dependencies.rowCount === 2 &&
        dependencies.rows[0].shape ===
          "S:{neon_superuser=r*w*U*/cloud_admin}" &&
        dependencies.rows[1].shape ===
          "r:{neon_superuser=a*r*w*d*D*m*/cloud_admin}"
      )
    )
      throw Error(
        "Refusing to bootstrap a nonempty or ambiguous schema. Unexpected dependencies.",
      );
    const objects = await client.query(`
      SELECT 1 WHERE current_schema IS DISTINCT FROM 'public'
      OR EXISTS (SELECT FROM pg_namespace
        WHERE nspname <> 'public' AND nspname <> 'information_schema'
          AND nspname !~ '^pg_' AND has_schema_privilege(oid, 'CREATE'))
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
  const verify = new pg.Client(
    pair?.[0] ?? { connectionString: url, connectionTimeoutMillis: 15000 },
  );
  try {
    await verify.connect();
    const rows = await verify.query(
      "SELECT migration_name,checksum,finished_at,rolled_back_at FROM public._prisma_migrations",
    );
    const manifest = readFileSync("docs/fresh-neon.sha256", "utf8");
    if (
      rows.rowCount !== 49 ||
      new Set(rows.rows.map((r) => r.migration_name)).size !== 49 ||
      rows.rows.some(
        (r) =>
          !r.finished_at ||
          r.rolled_back_at ||
          !/^[a-f0-9]{64}$/.test(r.checksum) ||
          !/^\d{14}_[a-zA-Z0-9_]+$/.test(r.migration_name) ||
          !manifest.includes(
            r.checksum +
              "  prisma/migrations/" +
              r.migration_name +
              "/migration.sql\n",
          ),
      )
    )
      throw Error("Unverified migration ledger");
    console.log("Verified 49 completed Prisma migration checksums.");
  } finally {
    await verify.end();
  }
}
try {
  await bootstrap();
} catch (error) {
  if (!hosted) throw error;
  throw Error(
    "Hosted bootstrap stopped. Quarantine and check database state before recovery.",
  );
}
