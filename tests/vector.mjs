import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite({ extensions: { vector } });
for (const file of [
  "prisma/neon/baseline.sql",
  "prisma/migrations/20261223000000_assistant/migration.sql",
  "prisma/migrations/20261223000100_delivery/migration.sql",
]) {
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
await db.exec(readFileSync("prisma/rollback-assistant.sql", "utf8"));
assert.equal(
  (await db.query("SELECT id FROM email_embeddings")).rows.length,
  4,
);
console.log("rollback preserved fixture data");
await db.close();
