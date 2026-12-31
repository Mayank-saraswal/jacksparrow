// Feed only the verbose Vitest logs from the isolated reminder fixture.
// Keep the raw samples for review. Never copy unrelated test output.
import { readFileSync } from "node:fs";

const runs = process.argv.slice(2).flatMap((file) => {
  const log = readFileSync(file, "utf8");
  const rows = log
    .split("\n")
    .filter((s) => s.startsWith("REMINDER "))
    .map((s) => JSON.parse(s.slice("REMINDER ".length)));
  // Old logs contain completed unkeyed turns. Current logs prove each
  // unkeyed batch was refused, without including refusals in throughput.
  const refused = log.match(/^Unkeyed control refused 48$/gm)?.length ?? 0;
  const rounds = Object.keys(rows[0]?.sql ?? {}).length ? 1 : 3;
  const expected = ["replay:0"];
  for (let round = 1; round <= rounds; round++) {
    expected.push("unique:" + round, "replay:" + round);
    if (!refused) expected.push("unkeyed:" + round);
  }
  if (
    !/Tests\s+1 passed/.test(log) ||
    (refused !== 0 && refused !== rounds) ||
    rows.map((r) => r.mode + ":" + r.round).sort().join() !== expected.sort().join()
  )
    throw Error("Supply a complete, passing reminder profile");
  return rows;
});
if (
  !runs.length ||
  new Set(runs.map((r) => Boolean(Object.keys(r.sql).length))).size !== 1
)
  throw Error("Supply matching profiles. Keep SQL instrumentation separate.");
const pct = (values) => {
  const sorted = values.toSorted((a, b) => a - b);
  if (!sorted.length) return null;
  return {
    n: sorted.length,
    ...Object.fromEntries(
      [50, 95, 99].map((p) => [
        "p" + p,
        sorted[Math.ceil((sorted.length * p) / 100) - 1],
      ]),
    ),
  };
};
function aggregate(rows) {
  const sum = (key) => rows.reduce((s, r) => s + r[key], 0);
  const dist = (key) => pct(rows.flatMap((r) => r[key]));
  const ack = dist("ack");
  const queries = {};
  for (const row of rows)
    for (const [key, { n, ms }] of Object.entries(row.sql)) {
      const total = (queries[key] ??= { n: 0, ms: 0 });
      total.n += n;
      total.ms += ms;
    }
  return {
    runs: rows.length,
    requests: ack.n,
    unique: sum("unique"),
    completed: sum("completed"),
    http202: sum("accepted"),
    drained: sum("drained"),
    dispatchHints: sum("dispatch"),
    modelCalls: sum("model"),
    sends: sum("send"),
    httpPerSec: (1000 * ack.n) / sum("postMs"),
    completedPerSec: (1000 * sum("completed")) / sum("drainedMs"),
    postMs: sum("postMs"),
    drainedMs: sum("drainedMs"),
    ackMs: ack,
    queueMs: dist("queue"),
    intentMs: dist("complete"),
    cpuMs: sum("cpuMs"),
    rssMiB: dist("rssMiB"),
    statements: Object.values(queries).reduce((s, q) => s + q.n, 0) || null,
    queries,
  };
}
const groups = Object.groupBy(runs, (r) => (r.round ? r.mode : "first"));
const results = Object.fromEntries(
  Object.entries(groups).map(([name, rows]) => [name, aggregate(rows)]),
);
console.log(JSON.stringify({ results, runs }));
