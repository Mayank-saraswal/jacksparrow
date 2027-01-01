// No note text, IDs or provider inputs in the published aggregates.
import fs from "node:fs";
import assert from "node:assert/strict";
const dir = process.argv[2];
const results = {};
let keys;
const pair = process.argv[3] === "pair";
const modes = pair
  ? ["before", "selective"]
  : ["before", "lexical", "hybrid", "selective", "large"];
for (const arm of modes) {
  const samples = fs
    .readFileSync(dir + "/" + arm, "utf8")
    .split("\n")
    .filter((line) => line.startsWith("M10RESULT {"))
    .map((line) => JSON.parse(line.slice(10)));
  const ids = samples
    .map((x) => [x.n, x.family, x.positive, x.day].join("/"))
    .sort();
  assert.equal(samples.length, 120);
  assert.equal(new Set(ids).size, 120);
  if (keys) assert.deepEqual(ids, keys);
  keys = ids;
  const count = (f) => samples.filter(f).length;
  const sum = (k) => samples.reduce((a, x) => a + Number(x[k]), 0);
  const latency = samples.map((s) => s.ms).sort((a, b) => a - b);
  const quant = (p) =>
    Math.round(latency[Math.ceil(p * latency.length) - 1] * 10) / 10;
  const hits = sum("hit"),
    positive = sum("positive"),
    found = sum("found");
  const families = {};
  for (const family of new Set(samples.map((x) => x.family))) {
    const ok = (x) => x.family === family;
    families[family] = {
      n: count(ok),
      answer: count((x) => ok(x) && x.answer),
      source: count((x) => ok(x) && x.evidence),
      both: count((x) => ok(x) && x.answer && x.evidence),
    };
  }
  results[arm] = {
    n: samples.length,
    positive,
    answers: sum("answer"),
    exactEvidence: sum("evidence"),
    success: count((x) => x.answer && x.evidence),
    historical: count((x) => x.day && x.evidence && x.answer),
    historicalTotal: sum("day"),
    abstainedCorrectly: count((x) => !x.positive && x.answer && x.evidence),
    falseRecall: count((x) => !x.positive && x.found > 0),
    missing: count((x) => x.positive && x.found === 0),
    leaks: sum("leak"),
    irrelevant: sum("extra"),
    recall3: hits / positive,
    precision3: hits / found,
    model: sum("model"),
    embed: sum("embed"),
    evidenceBytes: sum("bytes"),
    contextBytes: sum("contextBytes"),
    byteDiv4: Math.ceil(sum("contextBytes") / 4),
    p50: quant(0.5),
    p95: quant(0.95),
    families,
  };
  assert.equal(sum("leak"), 0);
  const { families: _, ...summary } = results[arm];
  console.log(arm, JSON.stringify(summary));
}
fs.writeFileSync(
  dir + "/summary.json",
  JSON.stringify(results, null, 2) + "\n",
);
assert.equal(results.selective.success, 120);
if (!pair) {
  assert.deepEqual(results.selective.families, results.hybrid.families);
  assert.ok(results.selective.embed < results.hybrid.embed);
}
