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
const a = JSON.stringify([1, ...Array(1535).fill(0)]),
  b = JSON.stringify([0, 1, ...Array(1534).fill(0)]);
for (const [user, id, embedding] of [
  ["bob", "hidden", a],
  ["alice", "other", b],
  ["alice", "match", a],
])
  await db.query(
    "INSERT INTO email_embeddings(id,user_id,corsair_entity_id,thread_id,subject_snippet,embedding) VALUES($1,$2,$1,$1,$1,$3::vector)",
    [id, user, embedding],
  );
const result = await db.query(
  "SELECT thread_id FROM email_embeddings WHERE user_id=$1 AND embedding IS NOT NULL ORDER BY embedding <=> $2::public.vector LIMIT 20",
  ["alice", a],
);
assert.deepEqual(
  result.rows.map((r) => r.thread_id),
  ["match", "other"],
);
console.log("pgvector cosine order and two-user isolation passed");
await db.exec(readFileSync("prisma/rollback-assistant.sql", "utf8"));
assert.equal(
  (await db.query("SELECT id FROM email_embeddings")).rows.length,
  3,
);
console.log("rollback preserved fixture data");
await db.close();
