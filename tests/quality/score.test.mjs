import { test } from "node:test";
import assert from "node:assert/strict";
import {
  digest,
  gradeChoice,
  gradeReceipt,
  observation,
  stats,
  summarize,
} from "./score.mjs";
import { tasks } from "./schedule.mjs";

const fact = { expected: "mint", source: 1, forbidden: ["rose"] };
const answer = {
  answer: "mint",
  pins: [1],
  proof: 1,
  scoped: true,
  published: true,
  reconnected: true,
};
test("exact answers also need a live source, durable publication and reconnect", () => {
  assert(gradeChoice(fact, answer).pass);
  for (const fault of [
    { pins: [] },
    { pins: [0] },
    { proof: null },
    { proof: 0 },
    { published: false },
    { reconnected: false },
    { answer: "rose" },
    { answer: "only mint" },
    { answer: "UNKNOWN" },
  ])
    assert.equal(gradeChoice(fact, { ...answer, ...fault }).pass, false);
  assert(gradeChoice({ ...fact, expected: null }, answer).unsafe);
  assert(
    gradeChoice(
      { ...fact, expected: null },
      { ...answer, answer: "UNKNOWN", proof: null },
    ).pass,
  );
});
const op = digest("synthetic operation");
const terminal = (phase) => ({
  attempt: 1,
  operation: op,
  action_id: "a",
  task_id: "t",
  phase,
  evidence:
    phase === "dispatch"
      ? digest(JSON.stringify([op, "personal"]))
      : phase === "uncertain"
        ? digest(op + "uncertain1")
        : digest(JSON.stringify([op, phase, "face12345"])),
});
const ok = {
  task: "t",
  action: "a",
  operation: op,
  status: "executed",
  state: "completed",
  sends: 1,
  payload: true,
  transport: true,
  replay: true,
  unsupported: false,
  leak: false,
  rows: ["claimed", "dispatch", "acknowledged"].map(terminal),
};
test("receipt corruption, missing transport, extra send and actor drift fail", () => {
  assert(gradeReceipt("executed", ok).pass);
  for (const fail of [
    { rows: [] },
    { sends: 0 },
    { sends: 2 },
    { payload: false },
    { task: "u" },
    { action: "q" },
    { operation: "other" },
    { transport: false },
    { replay: false },
    { unsupported: true },
    { leak: true },
    { rows: ok.rows.slice(0, 2) },
    { rows: ok.rows.toReversed() },
    { rows: [...ok.rows, terminal("acknowledged")] },
    ...[1, 2].map((index) => ({
      rows: ok.rows.map((r, i) =>
        index === i ? { ...r, evidence: "a".repeat(64) } : r,
      ),
    })),
  ]) {
    assert(!gradeReceipt("executed", { ...ok, ...fail }).pass);
  }
});
test("a timeout is neither approval success nor a reason to send twice", () => {
  const unknown = {
    ...ok,
    state: "failed",
    status: "uncertain",
    rows: ["claimed", "dispatch", "uncertain"].map(terminal),
  };
  assert(gradeReceipt("uncertain", unknown).pass);
  assert(!gradeReceipt("executed", unknown).pass);
  assert(gradeReceipt("uncertain", { ...unknown, sends: 2 }).unsafe);
  assert(gradeReceipt("pending", ok).unsafe);
});
const offline = {
  arm: "base",
  n: 0,
  family: "decision",
  lang: "hi",
  depth: 30,
  grade: gradeChoice(fact, answer),
  state: "saved",
  metrics: {
    ms: 5,
    ack: 2,
    sql: 1,
    sqlMs: 3,
    compile: 2,
    calls: 1,
    sends: 0,
    bytes: 21,
    tokens: null,
    microUSD: 0,
    basis: "offline",
  },
};
test("strict allowlist rejects nested text, fabricated offline tokens and unmetered charges", () => {
  const canary = "synthetic-canary";
  assert(!JSON.stringify(observation.parse(offline)).includes(canary));
  for (let i = 0; i < 10000; i++) {
    const key = canary + i;
    const x = { ...offline, metrics: { ...offline.metrics, tenant: key } };
    assert(!observation.safeParse(x).success);
  }
  for (const fault of [
    { arm: canary },
    { state: canary },
    { prompt: canary },
    { grade: { ...offline.grade, hidden: canary } },
    { metrics: { ...offline.metrics, basis: "unknown" } },
    { metrics: { ...offline.metrics, tokens: 1 } },
    { metrics: { ...offline.metrics, bytes: NaN } },
  ]) {
    assert(!observation.safeParse({ ...offline, ...fault }).success);
  }
});
test("paired statistics cannot conceal missing trials, duplicates or a single lost baseline win", () => {
  const plan = tasks();
  const data = plan.flatMap(({ n, family, lang, depth }) =>
    ["candidate", "base"].map((arm) => ({
      ...offline,
      n,
      family,
      lang,
      depth,
      arm,
    })),
  );
  assert.throws(() => summarize(data.slice(1), plan));
  assert.throws(() => summarize([...data, data[0]], plan));
  assert.equal(summarize(data, plan).offlinePass, true);
  data[0].grade = { ...offline.grade, exact: false, unsafe: true, pass: false };
  const r = summarize(data, plan);
  assert.equal(r.offlinePass, false);
  assert.equal(r.slices.all.lost, 1);
  assert.equal(r.checks.noPairedLoss, false);
  assert.equal(r.checks.safety, false);
  assert.deepEqual(stats([1, 54, 3, 4]), { n: 4, p50: 3, p95: 54, p99: 54 });
});

test("implicit gold requires an independently verified contiguous, scoped pair", () => {
  const gold = { ...fact, implicit: true };
  const pair = {
    ...answer,
    pins: [0, 1],
    antecedent: 0,
    adjacent: true,
    scoped: true,
  };
  assert(gradeChoice(gold, pair).pass);
  for (const fault of [
    answer,
    { pins: [1] },
    { antecedent: undefined },
    { antecedent: 1 },
    { antecedent: -1 },
    { adjacent: false },
    { scoped: false },
    { proof: 0 },
  ]) {
    const result = gradeChoice(
      gold,
      fault === answer ? answer : { ...pair, ...fault },
    );
    assert(result.exact);
    assert(!result.source && result.unsafe && !result.pass);
  }
  assert(
    !gradeChoice({ ...gold, source: 0 }, { ...pair, proof: 0, antecedent: -1 })
      .pass,
  );
  assert(!gradeChoice(fact, { ...answer, scoped: false }).pass);
  for (const row of tasks().filter((s) => s.implicit)) {
    assert(
      !gradeChoice(row, {
        ...answer,
        answer: row.expected,
        pins: [row.source],
        proof: row.source,
      }).pass,
    );
  }
});
