// Run only on a fresh scripts/test-database.mjs fixture. Synthetic rows
// and table statistics are disposable. Print plan summaries, never rows.
import pg from "pg";
import { readFileSync } from "node:fs";

const url = process.env.TEST_DATABASE_URL;
if (
  !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w+$/.test(url ?? "")
)
  throw Error("Loopback test DB required");
const db = new pg.Client({ connectionString: url });
await db.connect();
const run = (sql) => db.query(sql);
try {
  await run("BEGIN");
  await run("SET LOCAL statement_timeout='15s'");
  if ((await run("SELECT 1 FROM users LIMIT 1")).rowCount)
    throw Error("Use an empty fixture");
  await run(`
 INSERT INTO users(id,updated_at) SELECT 'owner-'||i,now() FROM generate_series(0,99)i;
 INSERT INTO chat_conversations(id,user_id,updated_at) SELECT 'chat-'||i,'owner-'||i,now() FROM generate_series(0,99)i;
 INSERT INTO assistant_tasks(id,user_id,goal,kind,state,"expiresAt","wakeAt","updatedAt")
 SELECT 'task-'||i,'owner-'||(i%100),'test','reminder',CASE WHEN i%101=0 THEN 'queued' ELSE 'completed' END::"TaskState",now()+interval '1 day',now()-interval '1 hour',now()-i*interval '1 second' FROM generate_series(1,5000)i;
 INSERT INTO assistant_runs(id,"taskId",attempt,state) SELECT 'r-'||i,'task-'||i,1,'completed' FROM generate_series(1,5000)i;
 INSERT INTO assistant_events(id,"taskId",key,message,delivery) SELECT 'e-'||i,'task-'||i,'test','test',CASE WHEN i%101=0 THEN 'queued' ELSE 'sent' END FROM generate_series(1,5000)i;
 INSERT INTO chat_messages(id,conversation_id,role,content,created_at) SELECT 'm-'||i,'chat-'||(i%100),'user','test',now()-i*interval '1 second' FROM generate_series(1,5000)i;
 INSERT INTO assistant_intents(id,owner_id,conversation,channel,digest,grants,state)
 SELECT 'turn-'||i,'owner-'||(i%100),'chat-'||(i%100),'web','test',assistant_grants('owner-'||(i%100),null),CASE WHEN i%101=0 THEN 'queued' ELSE 'completed' END FROM generate_series(1,5000)i;
 ANALYZE assistant_tasks; ANALYZE assistant_runs; ANALYZE assistant_events; ANALYZE chat_messages; ANALYZE assistant_intents;
 `);
  const file = readFileSync("src/inngest/jobs/assistant.ts", "utf8");
  const due = file
    .slice(
      file.indexOf("WITH eligible AS"),
      file.indexOf("LIMIT 200", file.indexOf("WITH eligible AS")) + 9,
    )
    .replaceAll("${now}", "now()");
  const queries = {
    due,
    owner: `SELECT id FROM assistant_tasks WHERE user_id='owner-3' AND workspace IS NULL ORDER BY "updatedAt" DESC LIMIT 20`,
    notice: `SELECT id FROM assistant_events WHERE delivery IN ('queued','summary_queued') ORDER BY "createdAt",id LIMIT 100`,
    runs: `SELECT state FROM assistant_runs WHERE "taskId"='task-33' ORDER BY attempt`,
    recent: `SELECT id FROM chat_messages WHERE conversation_id='chat-3' ORDER BY created_at DESC,id DESC LIMIT 12`,
    head: `SELECT id FROM assistant_intents WHERE conversation='chat-3' AND state IN ('queued','running') ORDER BY seq LIMIT 1`,
    result: `SELECT state FROM assistant_intents WHERE id='turn-3' AND owner_id='owner-3'`,
  };
  for (const [label, query] of Object.entries(queries)) {
    const data = (await run("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + query))
      .rows[0]["QUERY PLAN"][0];
    const indexes = new Set();
    function visit(p) {
      if (p["Index Name"]) indexes.add(p["Index Name"]);
      for (const sub of p.Plans ?? []) visit(sub);
    }
    visit(data.Plan);
    console.log(label, {
      ms: data["Execution Time"],
      rows: data.Plan["Actual Rows"],
      sharedHits: data.Plan["Shared Hit Blocks"],
      indexes: [...indexes],
    });
  }
} finally {
  await run("ROLLBACK");
  await db.end();
}
