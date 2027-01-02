import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { verifiedCopy } from "../scripts/verified-copy.mjs";
const source = await PGlite.create({ extensions: { vector } });
const dest = await PGlite.create({ extensions: { vector } });
try {
  for (const db of [source, dest])
    await db.exec(readFileSync("prisma/neon/baseline.sql", "utf8"));
  for (const name of [
    "20261223000000_assistant",
    "20261223000100_delivery",
    "20261224000000_scheduled_receipts",
    "20261224010000_scheduled_mail_alerts",
    "20261224020000_scheduled_mail_reviews",
    "20261225000000_quiet_hours",
    "20261225010000_quiet_summary",
    "20261225020000_latest_summary",
    "20261225030000_summary_continuation",
    "20261230000000_worker_session",
    "20261230010000_scale",
    "20261230020000_bots",
    "20261230030000_memory",
    "20261231000000_effects",
    "20261231010000_privacy",
    "20270101000000_personal_export",
    "20270101010000_recovery",
    "20270101020000_capacity",
    "20270101030000_reconcile",
    "20270101040000_calendar_recheck",
    "20270101050000_turn_hints",
    "20270101060000_temporal_memory",
    "20270101070000_worker_health",
    "20270101080000_gateway_budget",
    "20270101090000_mail_effects",
    "20270101100000_connector_events",
    "20270102000000_gmail_push",
    "20270102010000_scoped_notices",
    "20270102020000_slack_receipts",
  ])
    await dest.exec(
      readFileSync("prisma/migrations/" + name + "/migration.sql", "utf8"),
    );
  await source.exec(`INSERT INTO users (id,updated_at) SELECT 'test-'||n,'2026-05-04 03:02:01.123456+00' FROM generate_series(1,130) n;
 INSERT INTO corsair_integrations(id,updated_at,name,config,dek) VALUES('provider',now(),'gmail','{"big":9007199254740993,"a":null}','synthetic');
 INSERT INTO corsair_accounts(id,updated_at,tenant_id,integration_id) VALUES('legacy-account',now(),'test-1','provider');
 INSERT INTO corsair_entities(id,updated_at,account_id,entity_type,entity_id,version)
 VALUES('legacy-message',now(),'legacy-account','messages','old','1');
 INSERT INTO user_preferences(id,user_id) VALUES('legacy-prefs','test-1');
 INSERT INTO scheduled_emails(id,user_id,draft_payload,send_at,status)
 VALUES('legacy','test-1','{}',now(),'sending');
 INSERT INTO chat_conversations(id,user_id,updated_at) VALUES('thread','test-1',now());
 INSERT INTO chat_messages(id,conversation_id,role,content) VALUES('message','thread','user','कल 5 बजे · hello');`);
  const embedding = JSON.stringify([1, ...Array(1535).fill(0)]);
  await source.query(
    "INSERT INTO email_embeddings(id,user_id,corsair_entity_id,thread_id,subject_snippet,embedding) VALUES ('mail','test-2','entity','thread','test',$1::vector)",
    [embedding],
  );
  // This fixture deliberately populates only a budget row. Never overwrite a
  // destination that has had any financial activity, even with zero users.
  await dest.exec("INSERT INTO gateway_month(period,contract,ceiling) VALUES('2027-01-01',repeat('a',64),100)");
  await assert.rejects(verifiedCopy(source, dest), /Refusing populated/);
  assert.equal((await dest.query("SELECT ceiling::int AS n FROM gateway_month")).rows[0].n,100);
  await dest.exec("DELETE FROM gateway_month");
  await dest.exec(`CREATE FUNCTION distort_test_row() RETURNS trigger AS $$ BEGIN NEW.content='wrong'; RETURN NEW; END $$ LANGUAGE plpgsql;
 CREATE TRIGGER distort BEFORE INSERT ON chat_messages FOR EACH ROW EXECUTE FUNCTION distort_test_row();`);
  await assert.rejects(
    verifiedCopy(source, dest),
    /Verification failed for chat_messages/,
  );
  assert.equal((await dest.query("SELECT * FROM users")).rows.length, 0);
  console.log("Injected field mismatch rolled back all candidate rows");
  await dest.exec("DROP TRIGGER distort ON chat_messages");
  assert.deepEqual(await verifiedCopy(source, dest), { tables: 39, rows: 138 });
  for (const table of ["gateway_month","gateway_attempt"])
    assert.deepEqual((await dest.query("SELECT * FROM "+table)).rows, []);
  // Legacy cache imports must not activate any watch or backfill an outbox.
  assert.deepEqual((await dest.query("SELECT id FROM assistant_sync_outbox")).rows, []);
  assert.deepEqual(
    (
      await dest.query(
        "SELECT summary_after_id FROM chat_messages WHERE id='message'",
      )
    ).rows,
    [{ summary_after_id: null }],
  );
  assert.equal(
    (await dest.query("SELECT 1 FROM assistant_latest_summaries")).rows.length,
    0,
  );
  assert.deepEqual(
    (
      await dest.query(
        "SELECT scheduled_mail_alerts, quiet_start, quiet_end, quiet_zone, quiet_summary FROM user_preferences WHERE id='legacy-prefs'",
      )
    ).rows,
    [
      {
        scheduled_mail_alerts: false,
        quiet_start: null,
        quiet_end: null,
        quiet_zone: null,
        quiet_summary: null,
      },
    ],
  );
  assert.deepEqual(
    (
      await dest.query(
        "SELECT status, lease_until, reviewed_at, review_version FROM scheduled_emails WHERE id='legacy'",
      )
    ).rows,
    [
      {
        status: "sending",
        lease_until: null,
        reviewed_at: null,
        review_version: 0,
      },
    ],
  );
  assert.equal(
    (await dest.query("SELECT embedding::text AS v FROM email_embeddings"))
      .rows[0].v,
    embedding,
  );
  await assert.rejects(verifiedCopy(source, dest), /Refusing populated/);
  await source.exec("ALTER TABLE users ADD COLUMN unexpected_field text");
  await assert.rejects(verifiedCopy(source, dest), /Review legacy columns/);
  assert.equal((await source.query("SELECT * FROM users")).rows.length, 130);
  console.log(
    "39 tables, 138 synthetic rows including legacy preferences and scheduled mail, multi-page users, pgvector, JSONB, Unicode and microseconds verified. Populated destination and schema drift rejected.",
  );
} finally {
  await source.close();
  await dest.close();
}
