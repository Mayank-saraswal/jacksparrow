// Supply a fresh, empty local database. This never truncates a developer DB.
import { readFileSync } from "node:fs";
import pg from "pg";
const url = new URL(process.env.TEST_DATABASE_URL);
if (url.hostname !== "127.0.0.1" || !url.pathname.startsWith("/hedwigs_test"))
  throw Error("Use an empty loopback hedwigs_test database");
const admin = new URL(url);
admin.pathname = "/postgres";
const client = new pg.Client({ connectionString: admin.href });
await client.connect();
if (!/^\/hedwigs_test\w*$/.test(url.pathname)) throw Error("Bad database name");
await client.query("CREATE DATABASE " + url.pathname.slice(1));
await client.end();
const db = new pg.Client({ connectionString: url.href });
await db.connect();
const baseline = readFileSync("prisma/neon/baseline.sql", "utf8");
const vector = (
  await db.query("SELECT 1 FROM pg_available_extensions WHERE name='vector'")
).rowCount;
if (!vector)
  throw Error("The memory integration suite requires pgvector on the isolated test server.");
await db.query(baseline);
await db.query(
  readFileSync(
    "prisma/migrations/20261223000000_assistant/migration.sql",
    "utf8",
  ),
);
await db.query(
  readFileSync(
    "prisma/migrations/20261223000100_delivery/migration.sql",
    "utf8",
  ),
);
await db.query(
  readFileSync(
    "prisma/migrations/20261224000000_scheduled_receipts/migration.sql",
    "utf8",
  ),
);
await db.query(
  readFileSync(
    "prisma/migrations/20261224010000_scheduled_mail_alerts/migration.sql",
    "utf8",
  ),
);
await db.query(
  readFileSync(
    "prisma/migrations/20261224020000_scheduled_mail_reviews/migration.sql",
    "utf8",
  ),
);
await db.query(
  readFileSync(
    "prisma/migrations/20261225000000_quiet_hours/migration.sql",
    "utf8",
  ),
);
await db.query(
  readFileSync(
    "prisma/migrations/20261225010000_quiet_summary/migration.sql",
    "utf8",
  ),
);
await db.query(
  readFileSync(
    "prisma/migrations/20261225020000_latest_summary/migration.sql",
    "utf8",
  ),
);
await db.query(
  readFileSync(
    "prisma/migrations/20261225030000_summary_continuation/migration.sql",
    "utf8",
  ),
);
await db.query(readFileSync("prisma/migrations/20261230000000_worker_session/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20261230010000_scale/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20261230020000_bots/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20261230030000_memory/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20261231000000_effects/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20261231010000_privacy/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20270101000000_personal_export/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20270101010000_recovery/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20270101020000_capacity/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20270101030000_reconcile/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20270101040000_calendar_recheck/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20270101050000_turn_hints/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20270101060000_temporal_memory/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20270101070000_worker_health/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20270101080000_gateway_budget/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20270101090000_mail_effects/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20270101100000_connector_events/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20270102000000_gmail_push/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20270102010000_scoped_notices/migration.sql","utf8"));
await db.query(readFileSync("prisma/migrations/20270102020000_slack_receipts/migration.sql","utf8"));
await db.end();
