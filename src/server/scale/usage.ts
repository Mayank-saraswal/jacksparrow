import { z } from "zod";

// Whitelist individual counters. Never persist SDK raw/providerMetadata.
function record(x: unknown): Record<string, unknown> {
  return x && typeof x === "object" ? (x as Record<string, unknown>) : {};
}
function count(x: unknown) {
  return typeof x === "number" && Number.isSafeInteger(x) && x >= 0 && x <= 1e8
    ? x
    : undefined;
}
export function counters(value: unknown) {
  const u = record(value),
    i = record(u.inputTokenDetails),
    o = record(u.outputTokenDetails);
  const input = count(u.inputTokens),
    output = count(u.outputTokens),
    total = count(u.totalTokens);
  const uncached = count(i.noCacheTokens),
    read = count(i.cacheReadTokens),
    write = count(i.cacheWriteTokens),
    reasoning = count(o.reasoningTokens);
  const sum =
    input !== undefined && output !== undefined ? input + output : undefined;
  if (
    (total !== undefined &&
      (sum !== undefined ? sum !== total : total < (input ?? output ?? 0))) ||
    (uncached ?? 0) + (read ?? 0) + (write ?? 0) >
      (input ?? total ?? Infinity) ||
    (reasoning ?? 0) > (output ?? total ?? Infinity) ||
    (total !== undefined &&
      (input ?? (uncached ?? 0) + (read ?? 0) + (write ?? 0)) +
        (output ?? reasoning ?? 0) >
        total)
  )
    return {};
  return {
    input,
    output,
    total: total ?? sum,
    uncached,
    read,
    write,
    reasoning,
  };
}

const rate = z.number().int().nonnegative().max(1000000000);
const table = z
  .object({
    version: z.number().int().positive().max(2147483647),
    rates: z
      .array(
        z
          .object({
            provider: z.enum([
              "model",
              "embedding",
              "gmail",
              "github",
              "calendar",
              "jobs",
              "outlook",
            ]),
            route: z.enum(["gateway", "direct", "connector"]),
            model: z.string().min(1).max(128).optional(),
            perAttempt: rate.optional(),
            input: rate.optional(),
            output: rate.optional(),
            read: rate.optional(),
            write: rate.optional(),
          })
          .strict(),
      )
      .max(64),
  })
  .strict();

// Optional, operator-supplied USD micros per million tokens / per attempt.
// Require an exact route and deployment match. No implicit cache discounts.
export function quote(
  provider: string,
  model: string | undefined,
  route: string,
) {
  const raw = process.env.HEDWIGS_ATTEMPT_RATES;
  if (!raw || raw.length > 16384) return;
  try {
    const parsed = table.parse(JSON.parse(raw));
    const rows = parsed.rates.filter(
      (r) => r.provider === provider && r.model === model && r.route === route,
    );
    const price = rows[0];
    if (!price || rows.length !== 1 || (route !== "connector" && !model))
      return;
    return {
      key: String(parsed.version),
      estimate: (u: ReturnType<typeof counters>) => {
        if (route === "connector") return price.perAttempt ?? null;
        if (price.input === undefined || u.input === undefined) return null;
        let input = price.input * u.input,
          output = 0;
        if (provider === "model") {
          if (price.output === undefined || u.output === undefined) return null;
          output = price.output * u.output;
          if (price.read !== undefined || price.write !== undefined) {
            if (
              u.read === undefined ||
              u.write === undefined ||
              u.uncached === undefined ||
              u.read + u.write + u.uncached !== u.input ||
              price.read === undefined ||
              price.write === undefined
            )
              return null;
            input =
              u.uncached * price.input +
              u.read * price.read +
              u.write * price.write;
          }
        }
        return (price.perAttempt ?? 0) + Math.ceil((input + output) / 1e6);
      },
    };
  } catch {
    return;
  }
}
