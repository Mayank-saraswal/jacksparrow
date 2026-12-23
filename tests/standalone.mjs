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
  assert.equal(response?.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(response.headers.get("cache-control"), "no-store");
  console.log(
    "Standalone readiness returned HTTP 200 with pgvector and assistant migrations.",
  );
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
