import { expect, it, vi, afterEach } from "vitest";
import { counters, quote } from "./usage";
import { retryAfterFromError } from "../rate-limit";
afterEach(() => vi.unstubAllEnvs());
const report = {
  inputTokens: 120,
  outputTokens: 40,
  totalTokens: 160,
  inputTokenDetails: {
    noCacheTokens: 80,
    cacheReadTokens: 30,
    cacheWriteTokens: 10,
  },
  outputTokenDetails: { reasoningTokens: 19 },
  raw: { secret: "canary" },
};
it("keeps absent cache counters unknown, rejects contradictions, never sums included subtotals", () => {
  expect(counters(report)).toEqual({
    input: 120,
    output: 40,
    total: 160,
    uncached: 80,
    read: 30,
    write: 10,
    reasoning: 19,
  });
  expect(counters({ inputTokens: 0, outputTokens: 0 })).toMatchObject({
    total: 0,
  });
  expect(counters({ totalTokens: 17 }).uncached).toBeUndefined();
  expect(counters({ ...report, totalTokens: 200 })).toEqual({});
  expect(
    counters({ ...report, outputTokenDetails: { reasoningTokens: 80 } }),
  ).toEqual({});
  expect(
    counters({ inputTokens: Infinity, totalTokens: -12, outputTokens: 0.2 })
      .total,
  ).toBeUndefined();
});
it("no implicit rates, duplicate or wrong deployment, cache coverage or route", () => {
  const rates = [
    {
      provider: "model",
      route: "gateway",
      model: "fixture",
      input: 1000000,
      output: 2000000,
      read: 100000,
      write: 3000000,
    },
  ];
  const config = (rows: unknown) =>
    vi.stubEnv(
      "HEDWIGS_ATTEMPT_RATES",
      JSON.stringify({ version: 1, rates: rows }),
    );
  config(rates);
  const price = quote("model", "fixture", "gateway");
  expect(price?.estimate(counters(report))).toBe(193);
  expect(
    price?.estimate(counters({ ...report, inputTokenDetails: {} })),
  ).toBeNull();
  expect(quote("model", "fixture", "direct")).toBeUndefined();
  expect(quote("model", "other", "gateway")).toBeUndefined();
  config([...rates, ...rates]);
  expect(quote("model", "fixture", "gateway")).toBeUndefined();
  vi.stubEnv("HEDWIGS_ATTEMPT_RATES", "bad");
  expect(quote("model", "fixture", "gateway")).toBeUndefined();
});
it("handles the SDK responseHeaders and native headers", () => {
  expect(
    retryAfterFromError({ responseHeaders: { "Retry-After": "72" } }),
  ).toBe(72000);
  expect(
    retryAfterFromError({ headers: new Headers({ "Retry-After": "8" }) }),
  ).toBe(8000);
});
