import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

// Run after building with the public fixture key from the verification guide.
// Neither parent credentials nor a remote DSN enter the server process.
const db = await PGlite.create({ extensions: { vector } });
const server = new PGLiteSocketServer({ db, port: 55448, host: "127.0.0.1" });
const origin = "http://localhost:31477";
const url = "postgresql://postgres@127.0.0.1:55448/postgres?connection_limit=1";
let child;
try {
  for (const file of [
    "prisma/neon/baseline.sql",
    "prisma/migrations/20261223000000_assistant/migration.sql",
    "prisma/migrations/20261223000100_delivery/migration.sql",
    "prisma/migrations/20261224000000_scheduled_receipts/migration.sql",
    "prisma/migrations/20261224010000_scheduled_mail_alerts/migration.sql",
  ])
    await db.exec(readFileSync(file, "utf8"));
  await server.start();
  child = spawn(process.execPath, [".next/standalone/server.js"], {
    env: {
      NODE_ENV: "production",
      PORT: "31477",
      HOSTNAME: "localhost",
      NEXT_TELEMETRY_DISABLED: "1",
      DATABASE_URL: url,
      DIRECT_URL: url,
      APP_URL: origin,
      CORSAIR_KEK: randomBytes(32).toString("base64"),
      CLERK_SECRET_KEY: "sk_test_fixture",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
        "pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk",
    },
    stdio: "inherit",
  });
  let response;
  for (let attempt = 0; attempt < 10; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null)
      throw Error("Server exited");
    response = await fetch(origin + "/api/health", {
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    }).catch((error) => {
      if (error.name === "TimeoutError") throw error;
      return undefined;
    });
    if (response) break;
    await delay(300);
  }
  if (process.argv.includes("--planner")) {
    assert.equal(response?.status, 503);
    assert.deepEqual(await response.json(), { ok: false, mode: "planner" });
    const landing = await fetch(origin + "/");
    assert.equal(landing.status, 200);
    assert.match(await landing.text(), /Chat and account sync are paused/);
    for (const path of [
      "/api/chat",
      "/api/inngest",
      "/api/webhooks/corsair",
      "/api/webhooks/gmail",
      "/api/webhooks/calendar",
      "/api/webhooks/github",
      "/api/webhooks/outlook",
      "/api/trpc/assistant.add",
    ]) {
      const blocked = await fetch(origin + path, {
        method: "POST",
        redirect: "manual",
      });
      assert.equal(blocked.status, 503, path);
      assert.equal(blocked.headers.get("cache-control"), "no-store");
      assert.equal(blocked.headers.get("retry-after"), "3600");
    }
    const dashboard = await fetch(origin + "/dashboard", {
      redirect: "manual",
    });
    assert.equal(dashboard.status, 307);
    assert.equal(
      new URL(dashboard.headers.get("location"), origin).pathname,
      "/",
    );
    console.log(
      "Planner landing returned HTTP 200 and account writes and webhook acknowledgements stayed closed.",
    );
  } else {
    assert.equal(response?.status, 503);
    assert.deepEqual(await response.json(), { ok: false });
    console.log(
      "Readiness correctly refused a database missing scheduled mail review columns.",
    );
    await db.exec(
      readFileSync(
        "prisma/migrations/20261224020000_scheduled_mail_reviews/migration.sql",
        "utf8",
      ),
    );
    await delay(5100); // Allow the five-second readiness cache to expire.
    const incomplete = await fetch(origin + "/api/health", {
      signal: AbortSignal.timeout(8000),
    });
    assert.equal(incomplete.status, 503);
    console.log("Readiness correctly refused missing quiet hours.");
    await db.exec(
      readFileSync(
        "prisma/migrations/20261225000000_quiet_hours/migration.sql",
        "utf8",
      ),
    );
    await delay(5100);
    const noSummary = await fetch(origin + "/api/health", {
      signal: AbortSignal.timeout(8000),
    });
    assert.equal(noSummary.status, 503);
    console.log(
      "Readiness correctly refused missing quiet summary preference.",
    );
    await db.exec(
      readFileSync(
        "prisma/migrations/20261225010000_quiet_summary/migration.sql",
        "utf8",
      ),
    );
    await delay(5100);
    const noReceipt = await fetch(origin + "/api/health", {
      signal: AbortSignal.timeout(8000),
    });
    assert.equal(noReceipt.status, 503);
    console.log("Readiness correctly refused missing latest summary receipts.");
    await db.exec(
      readFileSync(
        "prisma/migrations/20261225020000_latest_summary/migration.sql",
        "utf8",
      ),
    );
    await delay(5100);
    const noContinuation = await fetch(origin + "/api/health", {
      signal: AbortSignal.timeout(8000),
    });
    assert.equal(noContinuation.status, 503);
    console.log("Readiness correctly refused missing summary continuation.");
    await db.exec(
      readFileSync(
        "prisma/migrations/20261225030000_summary_continuation/migration.sql",
        "utf8",
      ),
    );
    await delay(5100);
    const noSession = await fetch(origin + "/api/health", {
      signal: AbortSignal.timeout(8000),
    });
    assert.equal(noSession.status, 503);
    console.log("Readiness correctly refused missing worker sessions.");
    await db.exec(
      readFileSync(
        "prisma/migrations/20261230000000_worker_session/migration.sql",
        "utf8",
      ),
    );
    await delay(5100);
    const noIntent = await fetch(origin + "/api/health");
    assert.equal(noIntent.status,503);
    console.log("Readiness refused missing scale tables.");
    await db.exec(readFileSync("prisma/migrations/20261230010000_scale/migration.sql","utf8"));
    await delay(5100);
    response = await fetch(origin + "/api/health", { redirect: "manual", signal: AbortSignal.timeout(8000) });
    assert.equal(response.status,503);
    console.log("Readiness refused missing Bot tables.");
    const bots=readFileSync("prisma/migrations/20261230020000_bots/migration.sql","utf8");
    await db.exec("BEGIN; INSERT INTO users(id,updated_at) VALUES('legacy-bot',now()); INSERT INTO chat_conversations(id,user_id,title,updated_at) VALUES('tg-legacy','legacy-bot','channel:telegram',now()); INSERT INTO chat_messages(id,conversation_id,role,content) VALUES('legacy-msg','tg-legacy','user','hello')");
    await db.exec(bots);
    await db.exec("SELECT backfill_bot_owners('',500); SELECT backfill_bot_owners('',500)");
    assert.equal((await db.query("SELECT 1 FROM bot_legacy_threads t JOIN bot_profiles b ON b.id=t.bot_id JOIN chat_messages m ON m.conversation_id=t.id WHERE t.user_id='legacy-bot' AND m.content='hello'")).rows.length,1);
    await db.exec("ROLLBACK");
    assert.equal((await db.query("SELECT to_regclass('public.bot_rooms') AS rel")).rows[0].rel,null);
    console.log("Repeated primary backfill, linked history and migration rollback passed.");
    await db.exec(bots);
    await delay(5100);
    assert.equal((await fetch(origin+"/api/health",{signal:AbortSignal.timeout(8000)})).status,503);
    const memory=readFileSync("prisma/migrations/20261230030000_memory/migration.sql","utf8");
    await db.exec("BEGIN");
    await db.exec(memory);
    await db.exec("ROLLBACK");
    assert.equal((await db.query("SELECT to_regclass('public.memory_index') AS rel")).rows[0].rel,null);
    console.log("Missing memory schema refused and memory rollback passed.");
    await db.exec(memory);
    await delay(5100);
    assert.equal((await fetch(origin+"/api/health")).status,503);
    const effects = readFileSync("prisma/migrations/20261231000000_effects/migration.sql","utf8");
    await db.exec(effects);
    await db.exec(readFileSync("prisma/rollback-effects.sql","utf8"));
    assert.equal((await db.query("SELECT to_regclass('public.assistant_effects') AS rel")).rows[0].rel,null);
    await db.exec(effects);
    await delay(5100);
    assert.equal((await fetch(origin+"/api/health")).status,503);
    const privacy=readFileSync("prisma/migrations/20261231010000_privacy/migration.sql","utf8");
    await db.exec(privacy);
    await db.exec(readFileSync("prisma/rollback-privacy.sql","utf8"));
    await db.exec(privacy);
    console.log("Missing privacy fences refused and empty rollback passed.");
    await delay(5100);
    assert.equal((await fetch(origin+"/api/health")).status,503);
    await db.exec(readFileSync("prisma/migrations/20270101000000_personal_export/migration.sql","utf8"));
    console.log("Missing personal export proof refused.");
    await delay(5100);
    assert.equal((await fetch(origin+"/api/health")).status,503);
    await db.exec(readFileSync("prisma/migrations/20270101010000_recovery/migration.sql","utf8"));
    console.log("Missing recovery schema refused.");
    await delay(5100);
    assert.equal((await fetch(origin+"/api/health")).status,503);
    await db.exec(readFileSync("prisma/migrations/20270101020000_capacity/migration.sql","utf8"));
    console.log("Missing capacity ledger refused.");
    await delay(5100);
    assert.equal((await fetch(origin+"/api/health")).status,503);
    const repair=readFileSync("prisma/migrations/20270101030000_reconcile/migration.sql","utf8");
    await db.exec(repair);
    await db.exec(readFileSync("prisma/rollback-reconcile.sql","utf8"));
    await db.exec(repair);
    console.log("Missing reconciliation schema refused. Reconciliation rollback and reapply passed.");
    await delay(5100);
    assert.equal((await fetch(origin+"/api/health")).status,503);
    const calendar=readFileSync("prisma/migrations/20270101040000_calendar_recheck/migration.sql","utf8");
    await db.exec(calendar);
    await db.exec(readFileSync("prisma/rollback-calendar-recheck.sql","utf8"));
    await db.exec(calendar);
    console.log("Missing Calendar recheck schema refused. Rollback and reapply passed.");
    const hints=readFileSync("prisma/migrations/20270101050000_turn_hints/migration.sql","utf8");
    await db.exec(hints);
    await db.exec(readFileSync("prisma/rollback-turn-hints.sql","utf8"));
    await db.exec(hints);
    console.log("Turn hint rollback and reapply passed.");
    const budget=readFileSync("prisma/migrations/20270101080000_gateway_budget/migration.sql","utf8");
    await db.exec(budget);
    const events=readFileSync("prisma/migrations/20270101100000_connector_events/migration.sql","utf8");
    await db.exec(events);
    await db.exec(readFileSync("prisma/rollback-connector-events.sql","utf8"));
    await db.exec(events);
    const notices=readFileSync("prisma/migrations/20270102010000_scoped_notices/migration.sql","utf8");
    await db.exec(notices);
    const slackReceipts=readFileSync("prisma/migrations/20270102020000_slack_receipts/migration.sql","utf8");
    await db.exec(slackReceipts);
    const gmailPush=readFileSync("prisma/migrations/20270102000000_gmail_push/migration.sql","utf8");
    await db.exec(gmailPush);
    await db.exec(readFileSync("prisma/rollback-gmail-push.sql","utf8"));
    await db.exec(gmailPush);
    console.log("Scoped push rollback and reapply passed.");
    const mailEffects=readFileSync("prisma/migrations/20270101090000_mail_effects/migration.sql","utf8");
    await db.exec(mailEffects);
    await db.exec(readFileSync("prisma/rollback-mail-effects.sql","utf8"));
    await db.exec(mailEffects);
    await db.exec(`INSERT INTO users(id,updated_at) VALUES ('mail-rehearsal',now());
      INSERT INTO snoozed_threads(id,user_id,thread_id,corsair_entity_id,snooze_until,status)
      VALUES ('mail-timer','mail-rehearsal','abc','abc',now(),'archiving');
      INSERT INTO mail_snooze(revision,snooze_id,due,grant_stamp,intent,op,fence,dispatched_at)
      VALUES (gen_random_uuid(),'mail-timer',now(),'fake','fake','archive',gen_random_uuid(),now())`);
    await assert.rejects(db.exec(readFileSync("prisma/rollback-mail-effects.sql","utf8")),/Retain mail effect history/);
    await db.exec("ROLLBACK");
    assert.equal((await db.query("SELECT count(*)::int n FROM mail_snooze")).rows[0].n,1);
    await db.exec("DELETE FROM users WHERE id='mail-rehearsal'");
    console.log("Mail rollback, reapply and populated refusal passed.");
    const temporal=readFileSync("prisma/migrations/20270101060000_temporal_memory/migration.sql","utf8");
    await db.exec(temporal);
    await db.exec(readFileSync("prisma/rollback-temporal-memory.sql","utf8"));
    await delay(5100);
    assert.equal((await fetch(origin+"/api/health")).status,503);
    await db.exec(temporal);
    console.log("Temporal memory rollback, refusal and reapply passed.");
    await delay(5100);
    assert.equal((await fetch(origin+"/api/health",{signal:AbortSignal.timeout(8000)})).status,503);
    await db.exec(readFileSync("prisma/migrations/20270101070000_worker_health/migration.sql","utf8"));
    console.log("Missing worker telemetry schema refused.");
    console.log("Missing effect receipts refused and empty rollback passed.");
    await delay(5100);
    response = await fetch(origin + "/api/health", {
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(response.headers.get("cache-control"), "no-store");
    const assertStatus=async code=>{
      await delay(5100);
      const res=await fetch(origin+"/api/health",{signal:AbortSignal.timeout(8000)});
      assert.equal(res.status,code);
      assert.deepEqual(await res.json(),{ok:code===200});
    };
    for(const path of ["calendar", "github", "outlook"]){
      const offline = await fetch(origin + "/api/webhooks/" + path, { method:"POST", redirect:"manual" });
      assert.equal(offline.status,503);
      assert.equal(offline.headers.get("cache-control"),"no-store");
    }
    await db.exec(readFileSync("prisma/rollback-slack-receipts.sql","utf8"));
    await assertStatus(503);
    await db.exec(slackReceipts);
    await assertStatus(200);
    console.log("Slack receipt fences required. Empty rollback and reapply passed.");
    await db.exec(readFileSync("prisma/rollback-scoped-notices.sql","utf8"));
    await assertStatus(503);
    await db.exec(notices);
    await assertStatus(200);
    console.log("Hosted source reads disabled. Missing scope schema refused, reapply passed.");
    const held = await fetch(origin + "/api/webhooks/gmail", { method:"POST", redirect:"manual" });
    assert.equal(held.status,503);
    assert.equal(held.headers.get("cache-control"),"no-store");
    await db.exec(readFileSync("prisma/rollback-gmail-push.sql","utf8"));
    await assertStatus(503);
    await db.exec(gmailPush);
    await assertStatus(200);
    console.log("Hosted Gmail ingress stayed closed. Missing scoped push schema refused.");
    await db.exec(readFileSync("prisma/rollback-gateway-budget.sql","utf8"));
    await assertStatus(503);
    await db.exec(budget);
    await assertStatus(200);
    await db.exec("ALTER TABLE gateway_month RENAME COLUMN inflight TO hidden_claim");
    await assertStatus(503);
    await db.exec("ALTER TABLE gateway_month RENAME COLUMN hidden_claim TO inflight");
    await assertStatus(200);
    console.log("Missing budget schema and dispatch claim independently refused.");
    await db.exec("ALTER TABLE assistant_tasks RENAME COLUMN wake_count TO hidden_count");
    await assertStatus(503);
    await db.exec("ALTER TABLE assistant_tasks RENAME COLUMN hidden_count TO wake_count");
    await assertStatus(200);
    console.log("Missing wake counter independently refused.");
    await db.exec("ALTER TABLE assistant_effects DISABLE TRIGGER protect_effect");
    await assertStatus(503);
    await db.exec("ALTER TABLE assistant_effects ENABLE TRIGGER protect_effect");
    await assertStatus(200);
    await db.exec("ALTER INDEX one_effect_dispatch RENAME TO offline_dispatch");
    await assertStatus(503);
    await db.exec("ALTER INDEX offline_dispatch RENAME TO one_effect_dispatch");
    await assertStatus(200);
    console.log("Disabled receipt guard and missing dispatch index independently refused.");
    console.log(
      "Standalone readiness returned HTTP 200 with pgvector, assistant, scheduled mail, quiet hours, summary, receipt and continuation migrations.",
    );
  }
} finally {
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    const stop = setTimeout(() => child.kill("SIGKILL"), 3000);
    await exited;
    clearTimeout(stop);
  }
  await server.stop();
  await db.close();
}
