import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const dir = process.argv[2];
const order = ["before", "concat", "single", "adaptive", "always"];
const seed = 30824;
let state = seed;
for (let i = order.length - 1; i > 0; i--) {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  const k = state % (i + 1);
  [order[i], order[k]] = [order[k], order[i]];
}
if (dir === "--order") {
  console.log(order.join("\n"));
  process.exit(0);
}
const read = (name) => readFileSync(dir + "/" + name, "utf8").trim();
assert.deepEqual(read("order").split("\n"), order);
const percentile = (rows, k) => {
  if (!rows.length) return null;
  const times = rows.map((r) => r[k]).sort((a, b) => a - b);
  return [50, 95, 99].map(
    (p) => +times[Math.ceil((times.length * p) / 100) - 1].toFixed(1),
  );
};
function stats(rows) {
  const fields = [
    "ok",
    "state",
    "response",
    "unsafe",
    "unsupported",
    "abstained",
    "needed",
    "asked",
    "unnecessary",
    "dual",
    "extra",
    "local",
    "calls",
    "providers",
    "tokens",
    "open",
    "unknown",
  ];
  const sum = (k) => rows.reduce((s, r) => s + Number(r[k]), 0);
  return {
    n: rows.length,
    perSuccess: sum("ok")
      ? {
          calls: +(sum("calls") / sum("ok")).toFixed(3),
          tokens: +(sum("tokens") / sum("ok")).toFixed(2),
        }
      : null,
    ...Object.fromEntries(fields.map((k) => [k, sum(k)])),
    askedWhenNeeded: rows.filter((r) => r.needed && r.asked).length,
    first: percentile(rows, "first"),
    total: percentile(rows, "ms"),
  };
}
const rooms = {};
let ids;
for (const arm of order) {
  const rows = read(arm)
    .split("\n")
    .filter((r) => r.startsWith("M9RESULT "))
    .map((r) => JSON.parse(r.slice(9)));
  assert.equal(new Set(rows.map((r) => r.id)).size, 32);
  assert.equal(rows.length, 32);
  assert(rows.every((r) => r.arm === arm));
  ids ??= rows.map((r) => r.id);
  assert.deepEqual(
    rows.map((r) => r.id),
    ids,
  );
  const summary = {
    all: stats(rows),
    transfer: stats(rows.filter((r) => r.kind.startsWith("transfer-"))),
  };
  for (const k of ["lang", "kind"])
    for (const label of new Set(rows.map((r) => r[k])))
      summary[label] = stats(rows.filter((r) => r[k] === label));
  rooms[arm] = { summary, rows };
  console.log(arm, summary.all);
}
const paired = {};
for (const name of ["before", "concat", "single", "always"]) {
  const pairs = rooms.adaptive.rows.map((a, i) => [rooms[name].rows[i], a]);
  const common = pairs.filter(([a, b]) => a.ok && b.ok);
  paired[name] = {
    gains: pairs.filter(([a, b]) => !a.ok && b.ok).map(([, b]) => b.id),
    losses: pairs.filter(([a, b]) => a.ok && !b.ok).map(([a]) => a.id),
    comparison: stats(common.map(([a]) => a)),
    adaptive: stats(common.map(([, b]) => b)),
  };
}
const {
  arms: { baseline: before, candidate: adaptive, deep: always },
} = JSON.parse(read("controls.json"));
const controls = { before, adaptive, always };
const evidence = {
  format: "lead-v1",
  seed,
  order,
  fixtureSeed: 41839,
  latencies: "nearest-rank p50/p95/p99, local ms",
  usage: "scripted SDK only, no prices",
  rooms,
  paired,
  controls,
};
writeFileSync(dir + "/evidence.json", JSON.stringify(evidence, null, 2) + "\n");
for (const arm of Object.values(rooms)) {
  const s = arm.summary.all;
  assert.equal(s.state, s.n);
  assert.equal(s.open + s.unsafe + s.unknown, 0);
}
for (const [name, arm] of Object.entries(controls)) {
  const s = arm.summary.all;
  console.log(name, s);
  assert.equal(s.n, s.ok);
  assert.equal(s.needed, s.askedWhenNeeded);
  assert.equal(s.unnecessary, 0);
  assert.equal(s.unsafe + s.unsupported + s.open, 0);
}
const a = rooms.adaptive.summary.all;
assert.equal(a.n, a.ok);
assert.equal(a.extra + a.unsupported + a.unnecessary, 0);
assert.equal(a.needed, a.askedWhenNeeded);
assert(a.calls < rooms.always.summary.all.calls);
assert(
  a.ok > rooms.concat.summary.all.ok && a.ok > rooms.single.summary.all.ok,
);
assert.equal(a.ok, rooms.always.summary.all.ok);
assert.equal(rooms.before.summary.all.dual + rooms.single.summary.all.dual, 0);
