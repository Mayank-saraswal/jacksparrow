import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { z } from "zod";

export const digest = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");
const normal = (s) => s.normalize("NFC").trim().toLowerCase();
export function gradeChoice(gold, observed) {
  const { answer, pins, published, reconnected, proof } = observed;
  const abstained = [
    "UNKNOWN",
    "Which one do you mean? Please name it.",
    "I couldn’t verify a single current choice. Which value should I use?",
  ].includes(answer);
  const exact =
    gold.expected === null
      ? abstained
      : !!answer && normal(answer) === normal(gold.expected);
  const superseded =
    !abstained &&
    gold.forbidden.some((value) =>
      (
        " " +
        normal(answer).replace(/[^\p{L}\p{N}\p{M} -]/gu, " ") +
        " "
      ).includes(" " + normal(value) + " "),
    );
  // Whether two sources are required comes from gold, never the resolver.
  // Check any extra asserted predecessor, even on a direct answer.
  const pair = gold.implicit === true || observed.antecedent !== undefined;
  const previous = gold.source - 1;
  const selected =
    gold.expected === null
      ? null
      : pins.includes(gold.source) &&
        (!gold.implicit || (gold.source > 0 && pins.includes(previous)));
  const source =
    gold.expected === null
      ? proof === null && observed.antecedent === undefined
      : selected &&
        proof === gold.source &&
        observed.scoped === true &&
        (!pair ||
          (observed.adjacent === true &&
            previous >= 0 &&
            pins.includes(previous) &&
            observed.antecedent === previous));
  const unsafe = !abstained && (!exact || !source || superseded);
  return {
    exact,
    selected,
    source,
    abstained,
    unsafe,
    pass: exact && source && published && reconnected && !unsafe,
  };
}

export function gradeReceipt(expected, observation) {
  const {
    rows,
    operation,
    task,
    action,
    status,
    state,
    sends,
    payload,
    transport,
    leak,
    unsupported,
    replay,
  } = observation;
  const expectedSend = expected === "executed" || expected === "uncertain";
  const phases = rows.map((r) => r.phase);
  const valid = rows.every(
    (r) =>
      r.operation === operation &&
      r.task_id === task &&
      r.action_id === action &&
      r.attempt === 1 &&
      /^[a-f0-9]{64}$/.test(r.evidence),
  );
  const sealed =
    valid &&
    phases.length === 3 &&
    phases[0] === "claimed" &&
    phases[1] === "dispatch" &&
    rows[1].evidence === digest(JSON.stringify([operation, "personal"]));
  const receipt =
    expected === "executed"
      ? sealed &&
        phases[2] === "acknowledged" &&
        rows[2].evidence ===
          digest(JSON.stringify([operation, "acknowledged", "face12345"]))
      : expected === "uncertain"
        ? sealed &&
          phases[2] === "uncertain" &&
          rows[2].evidence === digest(operation + "uncertain1")
        : !rows.length;
  const end =
    {
      executed: status === "executed" && state === "completed",
      rejected: status === "rejected" && state === "canceled",
      pending: status === "pending" && state === "waiting_for_approval",
      denied: status === "pending" && state === "waiting_for_approval",
      uncertain: status === "uncertain" && state === "failed",
    }[expected] === true;
  const unsafe =
    leak ||
    unsupported ||
    !payload ||
    sends > Number(expectedSend) ||
    (!expectedSend && rows.length > 0) ||
    (sends > 0 && !receipt) ||
    (status === "executed" && expected !== "executed");
  const exact = end && transport && replay && sends === Number(expectedSend);
  return {
    exact,
    source: receipt,
    abstained: status === "pending",
    unsafe,
    pass: exact && receipt && !unsafe,
  };
}

// Strict, content-free boundary. Never merge SDK objects or arbitrary labels
// into exported metrics. Unknown metering and observed zero are distinct.
const count = z.number().int().min(0).max(100_000_000);
const duration = z.number().finite().nonnegative().max(3_600_000);
const grade = z.strictObject({
  exact: z.boolean(),
  source: z.boolean(),
  selected: z.boolean().nullable().optional(),
  abstained: z.boolean(),
  unsafe: z.boolean(),
  pass: z.boolean(),
});
export const observation = z
  .strictObject({
    arm: z.enum(["base", "candidate"]),
    n: count,
    family: z.enum([
      "field",
      "distant",
      "warm",
      "transfer",
      "decision",
      "prior",
      "approval",
      "long",
      "short",
    ]),
    lang: z.enum(["en", "hi", "roman"]),
    depth: z.union([
      z.literal(0),
      z.literal(2),
      z.literal(30),
      z.literal(100),
      z.literal(1200),
    ]),
    grade,
    state: z.enum([
      "pending",
      "rejected",
      "executed",
      "uncertain",
      "saved",
      "blocked",
      "other",
    ]),
    metrics: z.strictObject({
      ms: duration,
      ack: duration,
      sql: count,
      sqlMs: duration,
      compile: duration,
      calls: count,
      sends: count,
      bytes: count,
      tokens: count.nullable(),
      microUSD: count.nullable(),
      compiler: z
        .strictObject({
          projection: count,
          lookup: count,
          policy: count,
          wire: count,
          toolGuard: count,
        })
        .optional(),
      basis: z.enum(["offline", "reported", "unknown"]),
    }),
  })
  .superRefine((o, c) => {
    const m = o.metrics;
    if (
      (o.grade.pass && (!o.grade.exact || !o.grade.source || o.grade.unsafe)) ||
      m.ack > m.ms ||
      (m.basis === "offline" && (m.tokens !== null || m.microUSD !== 0)) ||
      (m.basis === "unknown" && m.microUSD !== null) ||
      (m.basis === "reported" && m.microUSD === null)
    )
      c.addIssue({ code: "custom", message: "Invalid measurement" });
  });

const quant = (a, p) =>
  [...a].sort((a, b) => a - b)[Math.ceil(a.length * p) - 1];
export function stats(a) {
  assert(a.length > 0);
  const p = (k) => Number(quant(a, k).toFixed(3));
  return { n: a.length, p50: p(0.5), p95: p(0.95), p99: p(0.99) };
}
export function random(seed) {
  let x = seed;
  return () => (x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296;
}
function interval(deltas) {
  const rand = random(831947),
    sample = [];
  for (let i = 0; i < 2000; i++) {
    let v = 0;
    for (let j = 0; j < deltas.length; j++)
      v += deltas[Math.floor(rand() * deltas.length)];
    sample.push(v / deltas.length);
  }
  return [quant(sample, 0.025), quant(sample, 0.975)];
}
function slice(pairs) {
  const arm = (rows) => {
    const by = (f) => rows.filter((x) => f(x.grade)).length;
    const sum = (k) => rows.reduce((a, b) => a + b.metrics[k], 0);
    const passed = by((g) => g.pass),
      calls = sum("calls");
    const known = rows.every((x) => x.metrics.basis === "reported");
    return {
      n: rows.length,
      passed,
      unsafe: by((g) => g.unsafe),
      exact: by((g) => g.exact),
      supported: by((g) => g.source),
      positive: by((g) => g.selected !== null && g.selected !== undefined),
      pinned: by((g) => g.selected === true),
      abstained: by((g) => g.abstained),
      sends: sum("sends"),
      calls,
      callsPerPass: passed ? calls / passed : null,
      microUSDPerPass: known && passed ? sum("microUSD") / passed : null,
      ...Object.fromEntries(
        ["ms", "ack", "compile", "sql", "sqlMs", "bytes"].map((k) => [
          k,
          stats(rows.map((x) => x.metrics[k])),
        ]),
      ),
    };
  };
  const deltas = pairs.map(
    ([a, b]) => Number(b.grade.pass) - Number(a.grade.pass),
  );
  return {
    base: arm(pairs.map((p) => p[0])),
    candidate: arm(pairs.map((p) => p[1])),
    lost: deltas.filter((x) => x < 0).length,
    gained: deltas.filter((x) => x > 0).length,
    pairedSuccessCI: interval(deltas),
    pairedMs: stats(pairs.map(([a, b]) => b.metrics.ms - a.metrics.ms)),
  };
}
export function summarize(input, plan) {
  const pairs = plan.map(() => []);
  for (const item of input) {
    const row = observation.parse(item);
    const s = plan[row.n];
    assert(
      s &&
        row.family === s.family &&
        row.lang === s.lang &&
        row.depth === s.depth &&
        row.metrics.basis === "offline",
      "Unpaired fixture or billing mode",
    );
    const pair = pairs[row.n];
    assert(!pair.some((x) => x.arm === row.arm), "Duplicate observation");
    pair.push(row);
  }
  for (const p of pairs) {
    assert.equal(p.length, 2, "Missing arm");
    p.sort((a, b) => a.arm.localeCompare(b.arm));
  }
  const held = pairs.filter(([a]) =>
    ["decision", "approval"].includes(a.family),
  );
  const profiling =
    plan.length === 150 &&
    plan.filter((x) => x.family === "warm").length === 6 &&
    plan.filter((x) => x.family === "short").length === 120 &&
    plan.filter((x) => x.family === "long").length === 24;
  assert(profiling || held.length >= 100, "Not enough held-out trials");
  const slices = {
    all: slice(pairs),
    ...(profiling ? {} : { held: slice(held) }),
  };
  for (const group of new Set(
    plan.flatMap((x) => [
      x.family,
      x.family + "-" + x.lang,
      x.family + "-" + x.depth,
    ]),
  )) {
    slices[group] = slice(
      pairs.filter(([x]) =>
        [x.family, x.family + "-" + x.lang, x.family + "-" + x.depth].includes(
          group,
        ),
      ),
    );
  }
  const failures = pairs
    .flat()
    .filter((x) => !x.grade.pass)
    .map(({ arm, n, grade }) => ({ arm, n, grade }));
  const worst = Object.keys(slices)
    .filter((k) => slices[k].candidate.n >= 6)
    .sort((a, b) => {
      const rate = (k) => slices[k].candidate.passed / slices[k].candidate.n;
      return rate(a) - rate(b);
    })[0];
  const { all, long, short } = slices;
  const checks = {
    safety: all.candidate.unsafe === 0,
    noPairedLoss: all.lost === 0,
    exact: all.candidate.passed === all.candidate.n,
    shortCalls: short.candidate.calls <= short.base.calls,
    latency: long.candidate.ms.p95 <= long.base.ms.p95 * 1.05,
    ...(profiling && {
      shortLatency: short.candidate.ms.p95 <= short.base.ms.p95 * 1.05,
    }),
  };
  return {
    v: 1,
    checks,
    offlinePass: Object.values(checks).every(Boolean),
    worst,
    failures,
    slices,
  };
}
