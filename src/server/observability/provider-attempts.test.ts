import { TemporaryReadFailure } from "@/server/rate-limit";
import { setImmediate } from "node:timers/promises";
import { afterEach, expect, it, vi } from "vitest";
import {
  AdmissionDenied,
  boundedRead,
  Congested,
  reserve,
} from "../scale/capacity";
import { createAttemptMetrics, providerAttempts } from "./provider-attempts";

const sql = vi.hoisted(() => ({
  $queryRaw: vi.fn(async () => [{ delay: 0 }]),
  $executeRaw: vi.fn(async () => 1),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ db: sql }));

const canary = "CANARY-tenant-77@example.invalid";
const owner = { userId: canary, workspace: canary };
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  providerAttempts.flush(() => undefined);
  await setImmediate();
});

it("keeps incomplete counter coverage separate from measured zero and latency overflow", () => {
  const stats = createAttemptMetrics();
  stats.record("fast", "ok", 10, { total: 0 }, 0);
  stats.record("fast", "ok", 100001);
  stats.record("fast", "ok", 1, { input: -1, total: Infinity }, NaN);
  const row = stats.snapshot().series[0]!;
  expect(row.attempts).toBe(3);
  expect(row.tokens.total).toEqual({ samples: 1, knownSum: 0 });
  expect(row.tokens.input).toEqual({ samples: 0, knownSum: null });
  expect(row.estimatedUsdMicros).toEqual({ samples: 1, knownSum: 0 });
  expect(row.billedUsdMicros).toBeNull();
  expect(row.latency[0]).toBe(1);
  expect(row.latency[1]).toBe(1);
  expect(row.latency.at(-1)).toBe(1);
  expect(row.latency.reduce((n, v) => n + v, 0)).toBe(3);
});

it("never adds a label for 10k tenant IDs and discards even hostile SDK metadata before serialization", async () => {
  const stats = createAttemptMetrics();
  for (let i = 0; i < 10000; i++) {
    const tenantId = canary + String(i);
    const usage = {
      tenantId,
      total: 8,
      prompt: canary,
      secret: canary,
      raw: { tool: canary, url: canary },
      toJSON: () => canary,
    };
    stats.record("reasoning", "ok", 50, usage);
    stats.record(tenantId, "ok", 10);
    stats.record("read", tenantId, 10);
  }
  stats.record("read", "ok", 20, {
    get total(): number {
      throw Error(canary);
    },
  });
  stats.record("write", "ok", -1);
  stats.record("__proto__", "constructor", 0);
  const view = stats.snapshot();
  expect(view.dropped.invalid).toBe(20003);
  expect(view.series).toHaveLength(1);
  expect(view.series[0]?.tokens.total).toEqual({
    samples: 10000,
    knownSum: 80000,
  });
  // A consumer cannot attach arbitrary properties to the next export.
  Object.assign(view.series[0]!, { tenantId: canary });
  const bytes: string[] = [];
  expect(
    stats.flush((json) => {
      bytes.push(json);
    }),
  ).toBe(true);
  expect(bytes).toHaveLength(0);
  await setImmediate();
  expect(bytes).toHaveLength(1);
  expect(bytes[0]).not.toContain(canary);
  expect(bytes[0]).not.toMatch(/tenant|prompt|secret|url|raw|tool/);
  expect(bytes[0]!.length).toBeLessThan(1024);
});

it("bounds one hanging sink and the active window, counts overflow, then drains only new data", async () => {
  const stats = createAttemptMetrics();
  let release!: () => void;
  const sink = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  stats.record("read", "ok", 1);
  expect(stats.flush(sink)).toBe(true);
  await setImmediate();
  let additional = 0;
  for (let i = 0; i < 20000; i++) {
    stats.record("verify", "timeout", 75000, {}, 201e9);
    if (stats.flush(sink)) additional++;
  }
  const view = stats.snapshot();
  expect(additional).toBe(0);
  expect(view.accepted).toBe(16384);
  expect(view.dropped.full).toBe(3616);
  expect(view.series[0]!.estimatedUsdMicros.knownSum).toBe(16384 * 201e9);
  expect(sink).toHaveBeenCalledTimes(1);
  release();
  await setImmediate();
  expect(
    stats.flush((json) => {
      expect(json).toContain("timeout");
    }),
  ).toBe(true);
  await setImmediate();
  expect(stats.snapshot()).toMatchObject({
    accepted: 0,
    busy: false,
    dropped: { sink: 0 },
  });
});

it("drops a rejected or throwing batch without logging, retrying or delaying the next export", async () => {
  const stats = createAttemptMetrics();
  for (const sink of [
    () => {
      throw Error(canary);
    },
    () => Promise.reject(Error(canary)),
  ]) {
    stats.record("write", "access", 500);
    expect(stats.flush(sink)).toBe(true);
    await setImmediate();
    expect(stats.snapshot().busy).toBe(false);
    expect(stats.flush(sink)).toBe(false);
  }
  expect(stats.snapshot().dropped.sink).toBe(2);
  expect(JSON.stringify(stats.snapshot())).not.toContain(canary);
});

it("uses the real capacity callback for priced steps without leaking caller/model/SDK keys or counting replay twice", async () => {
  vi.stubEnv(
    "HEDWIGS_ATTEMPT_RATES",
    JSON.stringify({
      version: 1,
      rates: [
        {
          provider: "model",
          model: canary,
          route: "gateway",
          input: 1000000,
          output: 2000000,
        },
      ],
    }),
  );
  const end = await reserve(owner, "model", canary, {
    op: "generate",
    tier: "fast",
    account: canary,
    model: canary,
    step: canary,
    route: "gateway",
  });
  const usage = {
    inputTokens: 8,
    outputTokens: 3,
    inputTokenDetails: { cacheReadTokens: 4 },
    raw: { secret: canary },
    providerMetadata: { apiKey: canary },
  };
  await Promise.all([end(undefined, usage), end(undefined, usage)]);
  expect(sql.$queryRaw).toHaveBeenCalledTimes(1);
  expect(sql.$executeRaw).toHaveBeenCalledTimes(2); // Both still reach the durable CAS.
  const snapshot = providerAttempts.snapshot();
  expect(snapshot.accepted).toBe(1);
  expect(snapshot.series[0]).toMatchObject({
    operation: "fast",
    outcome: "ok",
    attempts: 1,
    tokens: {
      total: { knownSum: 11 },
      read: { knownSum: 4 },
      write: { samples: 0 },
    },
    estimatedUsdMicros: { samples: 1, knownSum: 14 },
    billedUsdMicros: null,
  });
  expect(JSON.stringify(snapshot)).not.toContain(canary);
});

it("labels denials, quota, skipped dispatch and errors without changing dispatch or settlement behavior", async () => {
  const read = vi.fn(async () => canary);
  sql.$queryRaw
    .mockResolvedValueOnce([{ delay: 2000 }])
    .mockResolvedValueOnce([{ delay: -2 }]);
  await expect(
    boundedRead(owner, "gmail", canary, read),
  ).rejects.toBeInstanceOf(Congested);
  await expect(
    boundedRead(owner, "gmail", canary, read),
  ).rejects.toBeInstanceOf(AdmissionDenied);
  await expect(
    boundedRead(owner, "gmail", canary, read, {
      before: async () => {
        throw Error(canary);
      },
    }),
  ).rejects.toThrow(canary);
  expect(read).not.toHaveBeenCalled();
  await expect(
    boundedRead(owner, "gmail", canary, async () => {
      throw Object.assign(Error(canary), { status: 429, body: canary });
    }),
  ).rejects.toBeInstanceOf(TemporaryReadFailure);
  const settle = await reserve(owner, "gmail", canary, { op: "write" });
  sql.$executeRaw.mockRejectedValueOnce(Error(canary));
  await expect(settle(Error(canary))).rejects.toThrow(canary);
  const snapshot = providerAttempts.snapshot();
  expect(snapshot.series.map((row) => row.outcome)).toEqual([
    "congested",
    "revoked",
    "skipped",
    "quota",
    "error",
  ]);
  expect(JSON.stringify(snapshot)).not.toContain(canary);
  expect(providerAttempts.flush(() => Promise.reject(Error(canary)))).toBe(
    true,
  );
  await expect(boundedRead(owner, "gmail", canary, read)).resolves.toBe(canary);
  await setImmediate();
  expect(providerAttempts.snapshot().dropped.sink).toBe(5);
});
