import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
const db = await PGlite.create({ extensions: { vector } });
const server = new PGLiteSocketServer({ db, port: 55445, host: "127.0.0.1" });
await server.start();
const env = {
  ...process.env,
  CHECKPOINT_DISABLE: "1",
  DIRECT_URL: "postgresql://postgres@127.0.0.1:55445/postgres",
};
async function run(repeat = false) {
  const job = spawn(process.execPath, ["scripts/bootstrap-neon.mjs"], {
    env,
    stdio: ["ignore", "inherit", "pipe"],
  });
  let error = "";
  job.stderr.on("data", (b) => (error += b));
  const status = await new Promise((r) => job.on("exit", r));
  if (!repeat) {
    if (status) console.log(error.slice(-600));
    assert.equal(status, 0);
  } else {
    assert.notEqual(status, 0);
    assert.match(error, /Refusing to bootstrap a nonempty/);
    console.log("Second bootstrap safely refused");
  }
}
try {
  await run();
  const ledger = await db.query(
    "SELECT count(*) AS n FROM _prisma_migrations WHERE finished_at IS NOT NULL",
  );
  console.log("Completed migrations", ledger.rows[0].n);
  assert.equal(
    Number(ledger.rows[0].n),
    readdirSync("prisma/migrations").filter((name) => /^\d{14}_/.test(name))
      .length,
  );
  await run(true);
} finally {
  await server.stop();
  await db.close();
}
