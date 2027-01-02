// Run only against a disposable database provisioned by test-database.mjs.
// No parent environment or real key is forwarded to the standalone server.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { resolve } from "node:path";
assert.match(
  process.env.TEST_DATABASE_URL,
  /^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w+$/,
);
const uri = new URL(process.env.TEST_DATABASE_URL);
assert.equal(uri.protocol, "postgresql:");
assert.equal(uri.hostname, "127.0.0.1");
assert.match(uri.pathname, /^\/hedwigs_test\w+$/);
assert.equal(uri.search + uri.hash, "");
const host = process.argv.includes("--ipv4") ? "127.0.0.1" : "localhost";
let origin;
const script = resolve(".next/standalone/server.js");
const elapsed = (t) => Math.round(performance.now() - t);
const limit = 8000;
const numbers = [];
async function probe() {
  const t = performance.now();
  const response = await fetch(origin + "/api/health", {
    signal: AbortSignal.timeout(limit),
    redirect: "manual",
    headers: { connection: "close" },
  });
  const body = await response.json();
  assert.equal(response.headers.get("cache-control"), "no-store");
  return { code: response.status, ok: body.ok, ms: elapsed(t) };
}
for (let n = 0; n < 5; n++) {
  const reservation = createServer();
  reservation.listen(0, host);
  await once(reservation, "listening");
  const { port } = reservation.address();
  origin = "http://" + host + ":" + port;
  const closed = once(reservation, "close");
  reservation.close();
  await closed;
  const start = performance.now();
  const child = spawn(process.execPath, [script], {
    env: {
      NODE_ENV: "production",
      HOSTNAME: host,
      PORT: String(port),
      NEXT_TELEMETRY_DISABLED: "1",
      DATABASE_URL: uri.href,
      DIRECT_URL: uri.href,
      APP_URL: origin,
      CORSAIR_KEK: randomBytes(32).toString("base64"),
      CLERK_SECRET_KEY: "sk_test_fixture",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
        "pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk",
    },
    stdio: ["ignore", "pipe", "ignore"],
  });
  let readyAt, first;
  child.stdout.on("data", (b) => {
    if (b.toString().includes("Ready in")) readyAt = elapsed(start);
  });
  const row = { trial: n + 1, ok: false, refused: 0 };
  try {
    // Same ten refused-connection attempts and 8 s per request as standalone.
    for (let i = 0; i < 10; i++) {
      const sent = performance.now();
      try {
        first = await probe();
        row.sentMs = Math.round(sent - start);
        break;
      } catch (e) {
        if (e.cause?.code !== "ECONNREFUSED") throw e;
        row.refused++;
        await delay(300);
      }
    }
    row.cold = first;
    row.totalMs = elapsed(start);
    row.warm = await Promise.all(Array.from({ length: 6 }, probe));
    assert.ok(
      readyAt !== undefined &&
        child.exitCode === null &&
        child.signalCode === null,
    );
    row.ok = [first, ...row.warm].every(
      (x) => x?.code === 200 && x.ok === true,
    );
  } catch (e) {
    row.failure = e.name;
    row.reason = e.cause?.code || e.name;
    row.totalMs = elapsed(start);
  } finally {
    row.readyMs = readyAt;
    if (child.exitCode === null && child.signalCode === null) {
      const exit = once(child, "exit");
      child.kill();
      const stop = setTimeout(() => child.kill("SIGKILL"), 3000);
      await exit;
      clearTimeout(stop);
    }
  }
  console.log(JSON.stringify(row));
  numbers.push(row);
}
assert.equal(numbers.filter((r) => r.ok).length, numbers.length);
