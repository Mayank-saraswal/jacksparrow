import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite({ extensions: { vector } });
for (const file of [
  "prisma/neon/baseline.sql",
  "prisma/migrations/20261223000000_assistant/migration.sql",
  "prisma/migrations/20261223000100_delivery/migration.sql",
  "prisma/migrations/20261224000000_scheduled_receipts/migration.sql",
  "prisma/migrations/20261224010000_scheduled_mail_alerts/migration.sql",
  "prisma/migrations/20261224020000_scheduled_mail_reviews/migration.sql",
  "prisma/migrations/20261225000000_quiet_hours/migration.sql",
  "prisma/migrations/20261225010000_quiet_summary/migration.sql",
  "prisma/migrations/20261225020000_latest_summary/migration.sql",
  "prisma/migrations/20261225030000_summary_continuation/migration.sql",
  "prisma/migrations/20261230000000_worker_session/migration.sql",
  "prisma/migrations/20261230010000_scale/migration.sql",
  "prisma/migrations/20261230020000_bots/migration.sql",
  "prisma/migrations/20261230030000_memory/migration.sql",
  "prisma/migrations/20261231000000_effects/migration.sql",
  "prisma/migrations/20261231010000_privacy/migration.sql",
]) {
  if (file.includes("20261231000000_effects")) {
    // A case-sensitive predecessor key must not be silently reusable after
    // clients start normalizing UUIDs. Keep the original history intact.
    await db.exec(`BEGIN;
      INSERT INTO users(id,updated_at) VALUES ('legacy-turn',now());
      INSERT INTO assistant_intents(id,owner_id,channel,digest,grants)
      VALUES ('CC1CEAED-5BEB-4C13-A630-204670BB10DE','legacy-turn','web','example','')`);
    await assert.rejects(db.exec(readFileSync(file, "utf8")), /web_request_key_canonical/);
    await db.exec("ROLLBACK");
    console.log("Mixed-case legacy web keys block unsafe cutover");
  }
  await db.exec(readFileSync(file, "utf8"));
  console.log("applied", file);
}
await db.exec(
  "INSERT INTO users(id,updated_at) VALUES('alice',now()),('bob',now())",
);
await db.exec(`
INSERT INTO corsair_integrations(id,updated_at,name) VALUES ('mail',now(),'gmail');
INSERT INTO corsair_accounts(id,updated_at,tenant_id,integration_id) VALUES ('a',now(),'alice','mail'), ('b',now(),'bob','mail');
INSERT INTO corsair_entities(id,updated_at,account_id,entity_id,entity_type,version)
VALUES ('hidden',now(),'b','1','messages','v1'), ('match',now(),'a','2','messages','v1'), ('other',now(),'a','3','messages','v1'), ('misfiled',now(),'b','4','messages','v1');
`);
const a = JSON.stringify([1, ...Array(1535).fill(0)]),
  b = JSON.stringify([0, 1, ...Array(1534).fill(0)]);
for (const [user, id, embedding] of [
  ["bob", "hidden", a],
  ["alice", "other", b],
  ["alice", "match", a],
  ["alice", "misfiled", a],
])
  await db.query(
    "INSERT INTO email_embeddings(id,user_id,corsair_entity_id,thread_id,subject_snippet,embedding) VALUES($1,$2,$1,$1,$1,$3::vector)",
    [id, user, embedding],
  );
// Exercise the registered tool's SQL including both the owner and current
// provider account checks. Bind the same variables as the Prisma tag.
const tools = readFileSync("src/server/agent/tools.ts", "utf8");
const query = tools
  .slice(tools.indexOf("SELECT thread_id, subject_snippet,"))
  .split("`")[0]
  .replaceAll("${literal}", "$1")
  .replaceAll("${userId}", "$2")
  .replaceAll("${limit}", "$3");
const result = await db.query(query, [a, "alice", 20]);
assert.deepEqual(
  result.rows.map((r) => r.thread_id),
  ["match", "other"],
);
console.log("pgvector cosine order and tenant/account isolation passed");
const recovery=readFileSync("prisma/migrations/20270101010000_recovery/migration.sql","utf8");
const rollbackWake=readFileSync("prisma/rollback-recovery.sql","utf8");
await db.exec(recovery);
const capacity=readFileSync("prisma/migrations/20270101020000_capacity/migration.sql","utf8");
const rollbackCapacity=readFileSync("prisma/rollback-capacity.sql","utf8");
await db.exec(capacity);
const reconcile=readFileSync("prisma/migrations/20270101030000_reconcile/migration.sql","utf8");
const rollbackMail=readFileSync("prisma/rollback-reconcile.sql","utf8");
await db.exec(reconcile);
assert.equal((await db.query("SELECT id FROM assistant_sync_outbox")).rows.length,0);
await db.exec(`INSERT INTO assistant_mail_cursor(account_id,binding,since_at,until_at,outcome,ready_at)
 VALUES ('a','fixture',now(),now(),'checking',now()+interval '90 seconds')`);
await assert.rejects(db.exec(rollbackMail),/Drain mail checks/);
await db.exec("ROLLBACK; UPDATE assistant_mail_cursor SET outcome='checked'");
await db.exec("UPDATE corsair_entities SET version='v2',updated_at=now() WHERE id='match'");
assert.deepEqual((await db.query("SELECT entity,state FROM assistant_sync_outbox")).rows,[{entity:"match",state:"cached"}]);
await assert.rejects(db.exec(rollbackMail),/Drain mail checks/);
await db.exec("ROLLBACK; UPDATE assistant_sync_outbox SET applied_at=now() WHERE entity='match'");
const calendarCheck=readFileSync("prisma/migrations/20270101040000_calendar_recheck/migration.sql","utf8");
const undoCheck=readFileSync("prisma/rollback-calendar-recheck.sql","utf8");
await db.exec(calendarCheck);
const hints=readFileSync("prisma/migrations/20270101050000_turn_hints/migration.sql","utf8");
const undoHints=readFileSync("prisma/rollback-turn-hints.sql","utf8");
for(let i=0;i<2;i++){
 await db.exec(hints);
 assert.equal((await db.query("SELECT count(*)::int AS n FROM pg_trigger WHERE tgname='turn_activity'")).rows[0].n,1);
 await db.exec(undoHints);
}
const sweeps=readFileSync("prisma/migrations/20270101070000_worker_health/migration.sql","utf8");
const rollbackSweeps=readFileSync("prisma/rollback-worker-health.sql","utf8");
for(let i=0;i<2;i++){
  await db.exec(sweeps);
  await db.exec("INSERT INTO assistant_sweeps(id,scheduled_at,outcome) VALUES ('receipt',now(),'ok')");
  await assert.rejects(db.exec(rollbackSweeps),/Archive and reconcile/);
  await db.exec("ROLLBACK; DELETE FROM assistant_sweeps");
  await db.exec(rollbackSweeps);
}
console.log("Worker telemetry upgrade, populated rollback refusal and empty rollback passed");
const dated = readFileSync("prisma/migrations/20270101060000_temporal_memory/migration.sql","utf8");
const undoDated = readFileSync("prisma/rollback-temporal-memory.sql","utf8");
for (let i=0;i<2;i++) {
  await db.exec(dated);
  await db.exec("INSERT INTO memory_sessions(id,owner_id,workspace,channel,evidence,as_of) VALUES ('past','alice','','web','[]','2025-01-01')");
  await assert.rejects(db.exec(undoDated), /Drain sessions/);
  await db.exec("ROLLBACK; DELETE FROM memory_sessions WHERE id='past'");
  await db.exec(undoDated);
}
console.log("Dated recall rollback protects active sessions and reapplies cleanly");
console.log("Turn hint migration reapplies without rewriting intent history");
assert.deepEqual((await db.query("SELECT calendar_at FROM assistant_sync_outbox WHERE entity='match'")).rows,[{calendar_at:null}]);
await db.exec("UPDATE assistant_sync_outbox SET calendar_at=now(),calendar_until=now()+interval '1 minute' WHERE entity='match'");
await assert.rejects(db.exec(undoCheck),/Drain Calendar rechecks/);
await db.exec("ROLLBACK");
await assert.rejects(db.exec(rollbackMail),/Calendar rechecks first/);
await db.exec("ROLLBACK;UPDATE assistant_sync_outbox SET calendar_at=NULL WHERE entity='match'");
await db.exec(undoCheck);
await db.exec(calendarCheck);
assert.deepEqual((await db.query("SELECT entity,calendar_at FROM assistant_sync_outbox WHERE entity='match'")).rows,[{entity:"match",calendar_at:null}]);
await db.exec(undoCheck);
console.log("Calendar rollback protects live requests, preserves existing outbox and reapplies inert");
await db.exec(rollbackMail);
await db.exec(reconcile);
assert.deepEqual((await db.query("SELECT account_id,history_id FROM assistant_mail_cursor")).rows,[{account_id:"a",history_id:null}]);
assert.equal((await db.query("SELECT id FROM assistant_sync_outbox")).rows.length,0);
await db.exec("DELETE FROM assistant_mail_cursor WHERE account_id='a'");
await db.exec(rollbackMail);
console.log("Mail migration rejects active leases and pending projections, preserves account and never backfills");
await db.exec("INSERT INTO assistant_slots(id,provider,tenant,owner_id,trace,root_key,deadline) VALUES ('probe','model','user:alice','alice','example','abc',now()+interval '90 seconds')");
await assert.rejects(db.exec(rollbackCapacity),/Drain provider reservations/);
await db.exec("ROLLBACK;UPDATE assistant_slots SET ended_at=now(),outcome='ok' WHERE id='probe'");
await db.exec(rollbackCapacity);
await db.exec(capacity);
assert.equal((await db.query("SELECT outcome FROM assistant_slots WHERE id='probe'")).rows[0].outcome,"ok");
await db.exec("DELETE FROM assistant_slots WHERE id='probe'");
await db.exec(rollbackCapacity);
console.log("Capacity rollback refused a live attempt and preserved settled outcomes");
await db.exec("INSERT INTO assistant_intents(id,owner_id,channel,digest,grants,wake_version,wake_until) VALUES ('wake','alice','web','example','',1,now()+interval '1 minute')");
await assert.rejects(db.exec(rollbackWake),/Drain active wake reservations/);
await db.exec("ROLLBACK;UPDATE assistant_intents SET wake_until=now() WHERE id='wake'");
await db.exec(rollbackWake);
assert.equal((await db.query("SELECT state FROM assistant_intents WHERE id='wake'")).rows[0].state,"queued");
await db.exec(recovery);
await db.exec("DELETE FROM assistant_intents WHERE id='wake'");
await db.exec(rollbackWake);
console.log("Recovery rollback refused active lease, preserved queued work and reapplied");
const undoPrivacy = readFileSync("prisma/rollback-privacy.sql","utf8");
const preview = readFileSync("prisma/migrations/20270101000000_personal_export/migration.sql","utf8");
const undoPreview = readFileSync("prisma/rollback-personal-export.sql","utf8");
await db.exec(preview);
await db.exec("UPDATE users SET personal_export_proof=decode(repeat('00',64),'hex'),personal_export_until=now() WHERE id='alice'");
await db.exec(undoPreview);
await db.exec(preview);
assert.equal((await db.query("SELECT personal_export_proof FROM users WHERE id='alice'")).rows[0].personal_export_proof,null);
await db.exec(undoPreview);
console.log("Personal export rollback discarded only ephemeral proofs and reapplied cleanly");
await db.exec("BEGIN; INSERT INTO privacy_erasure(subject,actor,due,stage) VALUES(privacy_subject('fiction'),'fiction',now(),'grace')");
await assert.rejects(db.exec(undoPrivacy),/Privacy rollback would remove active fences/);
await db.exec("ROLLBACK");
await db.exec(undoPrivacy);
await db.exec(readFileSync("prisma/migrations/20261231010000_privacy/migration.sql","utf8"));
await db.exec(undoPrivacy);
console.log("Privacy rollback refused an active erasure fence and reapplied cleanly");
await db.exec(readFileSync("prisma/rollback-effects.sql","utf8"));
const undoMemory=readFileSync("prisma/rollback-memory.sql","utf8");
await db.exec("INSERT INTO memory_sources(id,owner_id) VALUES ('seen','alice')");
await assert.rejects(db.exec(undoMemory),/Preserve scoped memory/);
await db.exec("ROLLBACK");
assert.equal((await db.query("SELECT id FROM memory_sources")).rows[0].id,"seen");
await db.exec("DELETE FROM memory_sources WHERE id='seen'");
await db.exec(undoMemory);
assert.equal((await db.query("SELECT to_regclass('public.memory_index') AS rel")).rows[0].rel,null);
await db.exec(readFileSync("prisma/migrations/20261230030000_memory/migration.sql","utf8"));
console.log("Scoped memory rollback refused replay guards, preserved legacy owners and reapplied cleanly");
const undo = readFileSync("prisma/rollback-scheduled-receipts.sql", "utf8");
await db.exec(
  "INSERT INTO users(id,updated_at) VALUES('sender',now()); INSERT INTO scheduled_emails(id,user_id,draft_payload,send_at,status,lease_until) VALUES ('scheduled','sender','{}',now(),'sending',now())",
);
const undoContinuation = readFileSync(
  "prisma/rollback-summary-continuation.sql",
  "utf8",
);
await db.exec(
  "INSERT INTO chat_conversations(id,user_id,updated_at) VALUES ('page','alice',now())",
);
await assert.rejects(
  db.exec(
    "INSERT INTO chat_messages(id,conversation_id,role,content,summary_after_id) VALUES ('spoof','page','user','Show more','event')",
  ),
  /assistant_only_summary_cursor/,
);
await db.exec(
  "INSERT INTO chat_messages(id,conversation_id,role,content,summary_after_id) VALUES ('reply','page','assistant','Saved page','event')",
);
await assert.rejects(db.exec(undoContinuation), /active summary continuations/);
await db.exec("ROLLBACK");
await db.exec(
  "UPDATE chat_messages SET created_at=now()-interval '16 minutes' WHERE id='reply'",
);
await db.exec(undoContinuation);
assert.equal(
  (await db.query("SELECT content FROM chat_messages WHERE id='reply'")).rows[0]
    .content,
  "Saved page",
);
console.log("Summary cursor guard and rollback preserved the transcript");
const undoLatest = readFileSync("prisma/rollback-latest-summary.sql", "utf8");
for (const invalid of [
  "ARRAY[]::text[]",
  "ARRAY[NULL]::text[]",
  "array_fill('id'::text, ARRAY[501])",
])
  await assert.rejects(
    db.exec(
      "INSERT INTO assistant_latest_summaries VALUES ('alice',now()," +
        invalid +
        ")",
    ),
    /bounded_summary_members/,
  );
await db.exec(
  "INSERT INTO users(id,updated_at) VALUES('temporary',now()); INSERT INTO assistant_latest_summaries VALUES ('temporary',now(),ARRAY['example'])",
);
await assert.rejects(db.exec(undoLatest), /Preserve latest summary receipts/);
await db.exec("ROLLBACK");
await db.exec("DELETE FROM users WHERE id='temporary'");
await db.exec(undoLatest);
console.log(
  "Summary receipt bounds, rollback guard and owner deletion cascade passed",
);
const undoQuiet = readFileSync("prisma/rollback-quiet-hours.sql", "utf8");
await assert.rejects(
  db.exec(
    "INSERT INTO user_preferences(id,user_id,quiet_start) VALUES ('invalid','sender',60)",
  ),
  /valid_quiet_hours/,
);
await db.exec(
  "INSERT INTO user_preferences(id,user_id,quiet_start,quiet_end,quiet_zone) VALUES ('hours','alice',1320,420,'Asia/Kolkata')",
);
const undoSummary = readFileSync("prisma/rollback-quiet-summary.sql", "utf8");
await assert.rejects(
  db.exec(
    "INSERT INTO user_preferences(id,user_id,quiet_summary) VALUES ('missing','sender','en')",
  ),
  /valid_quiet_summary/,
);
await db.exec(
  "UPDATE user_preferences SET quiet_summary='hi' WHERE id='hours'",
);
await assert.rejects(db.exec(undoSummary), /Preserve active or pending/);
await db.exec("ROLLBACK");
await db.exec(
  "UPDATE user_preferences SET quiet_summary=NULL WHERE id='hours'",
);
await db.exec(`
  INSERT INTO assistant_tasks(id,user_id,goal,kind,"expiresAt","updatedAt")
    VALUES ('held','alice','held','reminder',now(),now());
  INSERT INTO assistant_events(id,"taskId",key,message,delivery)
    VALUES ('summary','held','wake:1','held','summary_queued');
`);
await assert.rejects(db.exec(undoSummary), /Preserve active or pending/);
await db.exec("ROLLBACK");
await db.exec(
  "UPDATE assistant_events SET delivery='summarized' WHERE id='summary'",
);
await db.exec(undoSummary);
assert.equal(
  (await db.query("SELECT delivery FROM assistant_events WHERE id='summary'"))
    .rows[0].delivery,
  "summarized",
);
console.log(
  "Summary rollback refused active and pending summaries and retained history",
);
await assert.rejects(db.exec(undoQuiet), /Preserve active quiet hours/);
await db.exec("ROLLBACK");
await db.exec(
  "UPDATE user_preferences SET quiet_start=NULL,quiet_end=NULL,quiet_zone=NULL WHERE id='hours'",
);
await db.exec(undoQuiet);
assert.deepEqual((await db.query("SELECT id FROM user_preferences")).rows, [
  { id: "hours" },
]);
console.log(
  "Quiet hours rollback refused active hours and preserved preferences",
);
const undoReviews = readFileSync(
  "prisma/rollback-scheduled-mail-reviews.sql",
  "utf8",
);
await db.exec(
  "INSERT INTO scheduled_emails(id,user_id,draft_payload,send_at,status,reviewed_at,review_version) VALUES ('checked','sender','{}',now(),'uncertain',now(),1)",
);
await assert.rejects(db.exec(undoReviews), /Preserve scheduled mail reviews/);
await db.exec("ROLLBACK");
await db.exec(
  "UPDATE scheduled_emails SET reviewed_at=NULL,review_version=2 WHERE id='checked'",
);
await assert.rejects(db.exec(undoReviews), /Preserve scheduled mail reviews/);
await db.exec("ROLLBACK");
// Rehearse a never-used schema on synthetic data.
await db.exec(
  "UPDATE scheduled_emails SET review_version=0 WHERE id='checked'",
);
await db.exec(undoReviews);
assert.deepEqual(
  (await db.query("SELECT status FROM scheduled_emails WHERE id='checked'"))
    .rows,
  [{ status: "uncertain" }],
);
console.log(
  "Review rollback refused saved and undone reviews and preserved mail",
);
await assert.rejects(db.exec(undo), /outstanding scheduled email checks/);
await db.exec("ROLLBACK");
await db.exec(
  "UPDATE scheduled_emails SET status='sent',lease_until=NULL WHERE id='scheduled'",
);
await db.exec(undo);
assert.deepEqual(
  (
    await db.query(
      "SELECT id,status FROM scheduled_emails WHERE id='scheduled'",
    )
  ).rows,
  [{ id: "scheduled", status: "sent" }],
);
console.log(
  "Scheduled email rollback refused active recovery and preserved settled mail",
);
const undoAlerts = readFileSync(
  "prisma/rollback-scheduled-mail-alerts.sql",
  "utf8",
);
await db.exec(
  "INSERT INTO user_preferences(id,user_id,scheduled_mail_alerts) VALUES ('pref','sender',true)",
);
await assert.rejects(
  db.exec(undoAlerts),
  /Preserve active scheduled mail preferences/,
);
await db.exec("ROLLBACK");
await db.exec(
  "UPDATE user_preferences SET scheduled_mail_alerts=false WHERE id='pref'",
);
await db.exec(undoAlerts);
assert.deepEqual(
  (await db.query("SELECT id FROM user_preferences ORDER BY id")).rows,
  [{ id: "hours" }, { id: "pref" }],
);
console.log(
  "Alert rollback refused active consent and preserved the preference row",
);
await db.exec(readFileSync("prisma/rollback-assistant.sql", "utf8"));
assert.equal(
  (await db.query("SELECT id FROM email_embeddings")).rows.length,
  4,
);
console.log("rollback preserved fixture data");
await db.close();
