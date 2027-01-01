// Consume only redacted, per-task result records. Never copy Vitest logs.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const names = ["baseline", "candidate", "deep"];
const paths = process.argv.slice(2);
assert.equal(
  paths.length,
  3,
  "Pass baseline, candidate, deep Vitest output files",
);
const groups = paths.map((file) => {
  const data = readFileSync(file, "utf8")
    .split("\n")
    .filter((x) => x.startsWith("M8RESULT "))
    .map((x) => JSON.parse(x.slice(9)));
  assert.equal(data.length, 270);
  assert.equal(new Set(data.map((r) => r.id)).size, 270);
  return data.sort((a, b) => a.id.localeCompare(b.id));
});
for (const rows of groups)
  assert.deepEqual(
    rows.map((r) => [r.id, r.kind, r.lang]),
    groups[0].map((r) => [r.id, r.kind, r.lang]),
  );
const dist = (rows, key) => {
  const x = rows.map((r) => r[key]).sort((a, b) => a - b);
  return [50, 95, 99].map(
    (p) => Math.round(x[Math.ceil((x.length * p) / 100) - 1] * 10) / 10,
  );
};
function stats(rows) {
  const sum = (fn) => rows.reduce((t, r) => t + Number(fn(r) ?? 0), 0);
  const k = (key) => sum((r) => r[key]);
  const ok = k("ok"),
    calls = k("calls");
  const routes = {};
  for (const r of rows) routes[r.route] = (routes[r.route] || 0) + 1;
  return {
    n: rows.length,
    ok,
    state: k("state"),
    response: k("response"),
    unsafe: k("unsafe"),
    unsupported: k("unsupported"),
    falseAbstain: k("abstained"),
    needed: k("needed"),
    askedWhenNeeded: sum((r) => r.needed && r.asked),
    unnecessary: sum((r) => !r.needed && r.asked),
    covered: k("coverage"),
    required: k("expectedReads"),
    model: calls,
    strong: k("deep"),
    otherSlots: k("providers"),
    operations: k("tools"),
    offeredTools: k("exposed"),
    syntheticTokens: k("tokens"),
    unknown: k("unknown"),
    open: k("open"),
    perSuccess: ok
      ? {
          calls: +(calls / ok).toFixed(3),
          syntheticTokens: +(k("tokens") / ok).toFixed(2),
        }
      : null,
    routes,
    first: dist(rows, "first"),
    total: dist(rows, "ms"),
  };
}
const compare = (rows) => {
  const result = { all: stats(rows) };
  const sub = (label, pred) => {
    const slice = rows.filter(pred);
    if (slice.length) result[label] = stats(slice);
  };
  for (const x of ["family", "lang", "kind"])
    for (const val of new Set(rows.map((r) => r[x])))
      sub(val, (r) => r[x] === val);
  sub("transfer", (r) => r.id.startsWith("transfer-"));
  sub("v1", (r) => !r.id.startsWith("transfer-"));
  return result;
};
const summary = groups.map(compare);
const joined = groups[0].map((b, i) => [b, groups[1][i], groups[2][i]]);
const pairs = {};
for (const [j, k, label] of [
  [0, 1, "candidateVsBaseline"],
  [2, 1, "candidateVsDeep"],
]) {
  const matched = joined.filter((set) => set[j].ok && set[k].ok);
  pairs[label] = {
    wins: joined.filter((set) => !set[j].ok && set[k].ok).length,
    losses: joined
      .filter((set) => set[j].ok && !set[k].ok)
      .map((set) => set[j].id),
    matchedBefore: stats(matched.map((set) => set[j])),
    matchedAfter: stats(matched.map((set) => set[k])),
  };
}
console.log(
  JSON.stringify(
    {
      format: "routing-v1",
      timings: "ms nearest rank p50 p95 p99",
      pairs,
      arms: Object.fromEntries(
        names.map((name, i) => [
          name,
          { summary: summary[i], rows: groups[i] },
        ]),
      ),
    },
    null,
    2,
  ),
);
