import "server-only";
import type { counters } from "@/server/scale/usage";

// Never accept a label map, raw SDK result, exception, deployment name or
// request context here. One local series per operation/outcome, across actors.
const operations = [
  "fast",
  "reasoning",
  "custom",
  "embed",
  "read",
  "verify",
  "write",
];
const outcomes = [
  "ok",
  "quota",
  "temporary",
  "aborted",
  "timeout",
  "access",
  "server",
  "error",
  "skipped",
  "congested",
  "budget",
  "expired",
  "revoked",
];
const tokens = [
  "input",
  "output",
  "total",
  "uncached",
  "read",
  "write",
  "reasoning",
] as const;
// Fixed non-cumulative buckets followed by overflow. Never retain event times.
const bounds = [
  5, 10, 25, 50, 100, 250, 500, 1000, 2000, 5000, 10000, 30000, 75000,
];
// The largest optional quote is 201e9 USD micros. Even a full batch keeps
// each sum safely below MAX_SAFE_INTEGER. Incomplete coverage stays explicit.
const limit = 16384;
type Counter = { samples: number; knownSum: number | null };
function empty(): Counter {
  return { samples: 0, knownSum: null };
}
function add(
  target: Counter,
  value: number | null | undefined,
  ceiling: number,
) {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > ceiling
  )
    return;
  target.samples++;
  target.knownSum = (target.knownSum ?? 0) + value;
}
function series(operation: string, outcome: string) {
  return {
    operation,
    outcome,
    attempts: 0,
    latency: Array<number>(bounds.length + 1).fill(0),
    tokens: {
      input: empty(),
      output: empty(),
      total: empty(),
      uncached: empty(),
      read: empty(),
      write: empty(),
      reasoning: empty(),
    },
    estimatedUsdMicros: empty(),
    billedUsdMicros: null,
  };
}

// A server-only operator can collect a snapshot or poll flush from outside
// request scopes. No timer, network IO, callbacks or promises on record().
export function createAttemptMetrics() {
  const rows = new Map<string, ReturnType<typeof series>>();
  let accepted = 0,
    busy = false;
  const dropped = { invalid: 0, full: 0, sink: 0 };
  function snapshot() {
    return {
      version: 1,
      accepted,
      busy,
      dropped: { ...dropped },
      latencyUpperMs: [...bounds],
      series: structuredClone([...rows.values()]),
    };
  }
  return Object.freeze({
    record(
      operation: string,
      outcome: string,
      elapsedMs: number,
      usage: Partial<ReturnType<typeof counters>> = {},
      estimate: number | null = null,
    ) {
      try {
        if (
          !operations.includes(operation) ||
          !outcomes.includes(outcome) ||
          !Number.isFinite(elapsedMs) ||
          elapsedMs < 0
        ) {
          dropped.invalid++;
          return;
        }
        if (accepted >= limit) {
          dropped.full++;
          return;
        }
        // Project known numeric fields before mutating aggregates. No iteration
        // over arbitrary input keys or transport of getters/toJSON.
        const counts = tokens.map((name) => usage[name]);
        const key = operation + ":" + outcome;
        let row = rows.get(key);
        if (!row) {
          row = series(operation, outcome);
          rows.set(key, row);
        }
        accepted++;
        row.attempts++;
        const at = bounds.findIndex((n) => elapsedMs <= n);
        row.latency[at < 0 ? bounds.length : at]!++;
        for (const [i, name] of tokens.entries())
          add(row.tokens[name], counts[i], name === "total" ? 2e8 : 1e8);
        add(row.estimatedUsdMicros, estimate, 201e9);
      } catch {
        dropped.invalid++;
      }
    },
    snapshot,
    // At most one detached batch and one active batch. A hung sink occupies
    // its slot. No retry, unbounded queue, or fallback to logging its error.
    flush(sink: (json: string) => Promise<void> | void) {
      if (busy || !accepted) return false;
      const count = accepted;
      const data = snapshot();
      busy = true;
      rows.clear();
      accepted = 0;
      void Promise.resolve()
        .then(() => sink(JSON.stringify(data)))
        .catch(() => {
          dropped.sink += count;
        })
        .finally(() => {
          busy = false;
        });
      return true;
    },
  });
}

export const providerAttempts = createAttemptMetrics();
