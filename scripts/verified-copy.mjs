// Library only. Both arguments must be private, dedicated Postgres sessions.
// Do not start from a web handler or build hook. No URLs or user rows are logged.
// This moves legacy public application data to a NEW isolated candidate only.
// Keep the original backup and its Prisma ledger. The new database has its own.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const sql = readFileSync(
  new URL("../prisma/neon/baseline.sql", import.meta.url),
  "utf8",
);
// Names come only from the checked-in baseline, never the source catalog.
const baseline = new Map(
  [...sql.matchAll(/CREATE TABLE "([a-z_]+)" \(([\s\S]*?)\n\);/g)].map(
    ([, table, definition]) => [
      table,
      [...definition.matchAll(/^\s+"(\w+)"/gm)].map((m) => m[1]),
    ],
  ),
);
const additions = [
  "assistant_tasks",
  "assistant_events",
  "assistant_latest_summaries",
  "assistant_runs",
  "assistant_memories",
  "bot_profiles", "bot_rooms", "bot_turns", "bot_work",
  "memory_sources", "memory_index", "memory_sessions", "memory_outputs",
  "assistant_intents",
  "assistant_effects", "assistant_replays","privacy_erasure","privacy_exports","privacy_webhooks",
  "assistant_capacity",
  "assistant_slots",
  "assistant_sweeps",
  "gateway_month", "gateway_attempt", "assistant_bulk_receipts", "mail_snooze",
  "assistant_sync_outbox",
  "connector_deliveries", "connector_subscriptions",
  "gmail_subscriptions",
  "connector_nonces", "connector_reads",
  "assistant_mail_cursor",
  "assistant_mail_checks",
];
const optional = new Set(["chat_conversations", "chat_messages"]);
const meta = `SELECT c.relname AS name,
 array_agg(a.attname::text order by a.attnum) AS columns,
 row_security_active(c.oid) AS filtered,
 EXISTS(SELECT 1 FROM pg_index i JOIN pg_attribute pk ON pk.attrelid=i.indrelid AND pk.attnum=i.indkey[0]
  WHERE i.indrelid=c.oid AND i.indisprimary AND i.indnkeyatts=1 AND pk.attname='id' AND pk.atttypid='text'::regtype) as ordered
 FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid
 JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
 WHERE n.nspname='public' AND c.relkind IN ('r','p','f')
 GROUP BY c.relname,c.oid`;

async function inspect(db, target) {
  const rows = (await db.query(meta)).rows;
  const tables = new Map(rows.map((row) => [row.name, row]));
  for (const row of rows) {
    if (row.name === "_prisma_migrations") continue;
    if (
      row.filtered ||
      // These destination-only tables are checked for emptiness. No
      // legacy rows are copied into them and they have non-id primary keys.
      (!row.ordered && !(target && ["assistant_capacity","assistant_mail_cursor","assistant_effects","assistant_replays","privacy_erasure","privacy_exports","privacy_webhooks","gateway_month","gateway_attempt","assistant_bulk_receipts","mail_snooze"].includes(row.name))) ||
      !(baseline.has(row.name) || (target && additions.includes(row.name)))
    )
      throw Error(
        "Unrecognized or filtered application table. Review the schema.",
      );
  }
  if (
    (
      await db.query(
        target
          ? "SELECT 1 FROM pg_sequences WHERE schemaname='public' AND sequencename <> 'assistant_intents_seq_seq' LIMIT 1"
          : "SELECT 1 FROM pg_sequences WHERE schemaname='public' LIMIT 1",
      )
    ).rows.length
  )
    throw Error("Unexpected sequence. Review the schema.");
  for (const [name, columns] of baseline) {
    const found = tables.get(name);
    if (!target && !found && optional.has(name)) continue;
    if (
      !found ||
      !columns.every((c) => found.columns.includes(c)) ||
      (!target && found.columns.length !== columns.length)
    )
      throw Error("Review legacy columns for " + name);
  }
  if (target && additions.some((n) => !tables.has(n)))
    throw Error("Incomplete destination migrations");
  return tables;
}

// Bind exact Postgres text representations. Avoid converting timestamps through
// JS Date, JSON numbers through Number, or SQL NULL into the JSON string null.
async function scan(db, table, columns, destination) {
  const quoted = columns.map((c) => '"' + c + '"');
  const names = quoted.join(",");
  const projection = quoted.map((c) => c + "::text").join(",");
  const digest = createHash("sha256");
  let last = null,
    total = 0;
  for (;;) {
    const rows = (
      await db.query(
        "SELECT " +
          projection +
          ' FROM public."' +
          table +
          '" WHERE ($1::text IS NULL OR id COLLATE "C" > $1) ORDER BY id COLLATE "C" LIMIT 64',
        [last],
      )
    ).rows;
    if (!rows.length) break;
    const params = [];
    const groups = rows.map((row) => {
      const values = columns.map((c) => row[c]);
      if (values.some((v) => v !== null && typeof v !== "string"))
        throw Error("Unexpected conversion");
      digest.update(JSON.stringify(values) + "\n");
      return (
        "(" + values.map((value) => "$" + params.push(value)).join(",") + ")"
      );
    });
    if (destination)
      await destination.query(
        'INSERT INTO public."' +
          table +
          '" (' +
          names +
          ") VALUES " +
          groups.join(","),
        params,
      );
    total += rows.length;
    last = rows.at(-1).id;
  }
  return { total, digest: digest.digest("hex") };
}

export async function verifiedCopy(source, destination) {
  if (source === destination || baseline.size !== 39)
    throw Error("Invalid transfer configuration");
  let reading = false,
    writing = false;
  try {
    await source.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    reading = true;
    await destination.query("BEGIN");
    writing = true;
    for (const db of [source, destination]) {
      await db.query("SET LOCAL TIME ZONE 'UTC'");
      await db.query("SET LOCAL datestyle='ISO, YMD'");
      await db.query("SET LOCAL lock_timeout='5s'");
      await db.query("SET LOCAL statement_timeout='60s'");
    }
    const src = await inspect(source, false);
    await inspect(destination, true);
    for (const name of [...baseline.keys(), ...additions]) {
      await destination.query(
        'LOCK TABLE public."' + name + '" IN SHARE ROW EXCLUSIVE MODE NOWAIT',
      );
      if (
        (await destination.query('SELECT 1 FROM public."' + name + '" LIMIT 1'))
          .rows.length
      )
        throw Error("Refusing populated destination");
    }
    const checks = new Map();
    let total = 0;
    for (const [name, columns] of baseline) {
      if (!src.has(name)) continue;
      const check = await scan(source, name, columns, destination);
      total += check.total;
      checks.set(name, check);
    }
    for (const name of [...optional, ...additions]) {
      if (
        !checks.has(name) &&
        (await destination.query('SELECT 1 FROM public."' + name + '" LIMIT 1'))
          .rows.length
      )
        throw Error("Unexpected destination side effect");
    }
    for (const [name, expected] of checks) {
      const seen = await scan(destination, name, baseline.get(name));
      if (expected.total !== seen.total || expected.digest !== seen.digest)
        throw Error("Verification failed for " + name);
    }
    if (!total) throw Error("Empty source requires manual review");
    await source.query("COMMIT");
    reading = false;
    await destination.query("COMMIT");
    writing = false;
    return { tables: checks.size, rows: total };
  } finally {
    if (writing) await destination.query("ROLLBACK").catch(() => {});
    if (reading) await source.query("ROLLBACK").catch(() => {});
  }
}
