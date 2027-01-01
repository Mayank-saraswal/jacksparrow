import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";

import { approvedGateway } from "../../../scripts/approved-gateway.mjs";
const digest = (v: string) => createHash("sha256").update(v).digest("hex");
const positive = z.number().int().positive().safe();
const rate = z
  .object({
    model: z.string().regex(/^[a-zA-Z0-9._-]{1,96}$/),
    kind: z.enum(["chat", "embedding"]),
    // Provider-enforced maxima, including system, tool, cached and hidden tokens.
    // Embedding input maximum applies per item.
    maxInput: positive.max(10_000_000),
    inputNano: positive.max(1_000_000),
    outputNano: z.number().int().min(0).max(1_000_000),
    fixedNano: z.number().int().min(0).max(1_000_000_000),
  })
  .strict();
const contract = z
  .object({
    version: z.literal(1),
    exclusive: z.literal(true),
    enforcement: z.literal("hard-shared-no-fallback-no-retry"),
    settlement: z.literal("final-usage-and-cost-header"),
    tariff: z.string().regex(/^[a-zA-Z0-9._-]{1,96}$/),
    keyDigest: z.string().regex(/^[0-9a-f]{64}$/),
    limitNano: positive.max(30_000_000_000),
    reset: z.string().datetime(),
    validUntil: z.string().datetime(),
    rates: z.array(rate).min(1).max(8),
  })
  .strict();
export type Contract = z.infer<typeof contract> & { id: string };

export function reviewContract(
  raw: string,
  key: string,
  now: number,
): Contract | undefined {
  if (!key || !raw || raw.length > 8192 || !approvedGateway(raw)) return;
  try {
    const p = contract.parse(JSON.parse(raw));
    if (
      p.keyDigest !== digest(key) ||
      new Set(p.rates.map((r) => r.model)).size !== p.rates.length ||
      p.rates.some((r) =>
        r.kind === "chat" ? !r.outputNano : !!r.outputNano,
      ) ||
      !validPeriod(p, now)
    )
      return;
    return { ...p, id: digest(raw) };
  } catch {
    return;
  }
}

export function validPeriod(
  p: Pick<Contract, "reset" | "validUntil">,
  now: number,
) {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  return (
    Date.parse(p.reset) === end &&
    now >= start + 120000 &&
    now + 120000 < Math.min(end, Date.parse(p.validUntil))
  );
}

const metadata = z.object({
  info: z.object({
    spend: z.number().finite().nonnegative().max(30),
    max_budget: z.number().finite().positive().max(30),
    models: z.array(z.string()).min(1).max(8),
    budget_duration: z.enum(["1mo", "monthly"]),
    budget_reset_at: z.string().datetime({ offset: true }),
    blocked: z.literal(false),
  }),
});
export function scopeSpend(p: Contract, body: unknown) {
  const { info: i } = metadata.parse(body);
  const limit = Math.floor(i.max_budget * 1e9);
  if (
    limit !== p.limitNano ||
    Date.parse(i.budget_reset_at) !== Date.parse(p.reset) ||
    i.models.length !== p.rates.length ||
    !p.rates.every((r) => i.models.includes(r.model))
  )
    throw Error("Unverified");
  return Math.ceil(i.spend * 1e9);
}

const base = "https://llm.corsair.dev/v1";
export const keyInfo = base + "/key/info";
const chat = z
  .object({
    model: z.string(),
    messages: z
      .array(
        z
          .object({
            role: z.enum(["user", "system", "developer", "assistant", "tool"]),
            content: z.string().nullish(),
            name: z.string().optional(),
            tool_call_id: z.string().optional(),
            tool_calls: z
              .array(
                z
                  .object({
                    id: z.string(),
                    type: z.literal("function"),
                    function: z
                      .object({ name: z.string(), arguments: z.string() })
                      .strict(),
                  })
                  .strict(),
              )
              .max(128)
              .optional(),
          })
          .strict(),
      )
      .min(1)
      .max(512),
    max_completion_tokens: positive.max(4096).optional(),
    max_tokens: positive.max(4096).optional(),
    n: z.literal(1).optional(),
    store: z.literal(false),
    stream: z.boolean().optional(),
    stream_options: z
      .object({ include_usage: z.literal(true) })
      .strict()
      .optional(),
    tools: z
      .array(
        z
          .object({
            type: z.literal("function"),
            function: z.object({}).passthrough(),
          })
          .strict(),
      )
      .max(128)
      .optional(),
    tool_choice: z
      .union([
        z.enum(["auto", "none", "required"]),
        z
          .object({
            type: z.literal("function"),
            function: z.object({ name: z.string() }).strict(),
          })
          .strict(),
      ])
      .optional(),
    parallel_tool_calls: z.boolean().optional(),
    response_format: z.unknown().optional(),
    temperature: z.number().optional(),
    top_p: z.number().optional(),
    reasoning_effort: z.string().optional(),
    stop: z.union([z.string(), z.array(z.string())]).optional(),
    seed: z.number().optional(),
    frequency_penalty: z.number().optional(),
    presence_penalty: z.number().optional(),
  })
  .strict();
const embedding = z
  .object({
    model: z.string(),
    input: z.array(z.string().min(1)).min(1).max(100),
    encoding_format: z.literal("float").optional(),
    dimensions: positive.max(1536).optional(),
  })
  .strict();

export function quoteRequest(p: Contract, url: string, raw: string) {
  if (Buffer.byteLength(raw) > 1_048_576) throw Error("Size");
  const body: unknown = JSON.parse(raw);
  let units = 1,
    cap = 0;
  let kind: "embedding" | "stream" | "chat";
  let model: string;
  let toolStream = false;
  if (url === base + "/embeddings") {
    const b = embedding.parse(body);
    units = b.input.length;
    model = b.model;
    kind = "embedding";
  } else if (url === base + "/chat/completions") {
    const b = chat.parse(body);
    if (
      Boolean(b.max_tokens) === Boolean(b.max_completion_tokens) ||
      Boolean(b.stream) !== Boolean(b.stream_options)
    )
      throw Error("Envelope");
    model = b.model;
    toolStream = !!b.stream && !!b.tools?.length;
    cap = b.max_tokens ?? b.max_completion_tokens!;
    kind = b.stream ? "stream" : "chat";
  } else throw Error("Route");
  const tariff = p.rates.find(
    (r) =>
      r.model === model &&
      r.kind === (kind === "embedding" ? "embedding" : "chat"),
  );
  if (!tariff) throw Error("Price");
  const input = tariff.maxInput * units;
  const reserve =
    tariff.fixedNano + input * tariff.inputNano + cap * tariff.outputNano;
  if (!Number.isSafeInteger(reserve) || reserve > p.limitNano)
    throw Error("Ceiling");
  return { kind, model, tariff, input, cap, reserve, toolStream };
}
export type Quote = ReturnType<typeof quoteRequest>;

const usage = z.object({
  prompt_tokens: positive,
  completion_tokens: z.number().int().nonnegative().optional(),
  total_tokens: positive,
});
export function receipt(q: Quote, value: unknown, amount: string | null) {
  if (!amount || !/^(?:0|[1-9]\d?)(?:\.\d{1,9})?$/.test(amount))
    throw Error("Missing charge");
  const [whole, fraction = ""] = amount.split(".");
  const charged = Number(whole) * 1e9 + Number(fraction.padEnd(9, "0"));
  const u = usage.parse(value);
  const output = u.completion_tokens ?? 0;
  if (
    u.prompt_tokens > q.input ||
    output > q.cap ||
    u.total_tokens !== u.prompt_tokens + output ||
    (q.kind !== "embedding" && u.completion_tokens === undefined) ||
    charged !==
      q.tariff.fixedNano +
        u.prompt_tokens * q.tariff.inputNano +
        output * q.tariff.outputNano ||
    charged > q.reserve
  )
    throw Error("Unverified charge");
  return { input: u.prompt_tokens, output, charged };
}
