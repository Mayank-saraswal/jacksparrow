// Real AI SDK serialization and stream parsing. The guarded transport ends
// in this process. No database, gateway, provider or actual keys are needed.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  embed,
  embedMany,
  generateObject,
  generateText,
  stepCountIs,
  streamText,
  tool,
} from "ai";
import { z } from "zod";
import { quoteRequest, type Contract } from "@/server/scale/monthly-policy";

const fixture = vi.hoisted(() => {
  const raw = vi.fn(async () => {
    throw Error("Unexpected unguarded request");
  });
  vi.stubGlobal("fetch", raw);
  return {
    raw,
    guarded:
      vi.fn<
        (url: RequestInfo | URL, init?: RequestInit) => Promise<Response>
      >(),
    env: {} as { LITELLM_API_KEY?: string; OPENAI_API_KEY?: string },
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({ env: fixture.env }));
vi.mock("@/server/db", () => {
  throw Error("Transport tests must never load Prisma");
});
vi.mock("@/server/scale/monthly", () => ({ guardedFetch: fixture.guarded }));

const chat = "https://llm.corsair.dev/v1/chat/completions";
const vectors = "https://llm.corsair.dev/v1/embeddings";
const fast = "gpt-5.4-mini";
const generation = { prompt: "Fictional check", maxOutputTokens: 48 };
const identity = { id: "synthetic", created: 1760000000, model: fast };
const usage = { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 };
// Exercise the real request schema against SDK output. This fictional tariff
// cannot activate the gateway and is used only for synchronous envelope checks.
const rate = { inputNano: 1, fixedNano: 0, maxInput: 1024 };
const tariff: Contract = {
  id: "mock",
  version: 1,
  exclusive: true,
  tariff: "test",
  enforcement: "hard-shared-no-fallback-no-retry",
  settlement: "final-usage-and-cost-header",
  keyDigest: "0".repeat(64),
  limitNano: 100_000,
  reset: "2027-02-01T00:00:00Z",
  validUntil: "2027-02-01T00:00:00Z",
  rates: [
    { ...rate, model: fast, kind: "chat", outputNano: 2 },
    {
      ...rate,
      model: "text-embedding-3-small",
      kind: "embedding",
      outputNano: 0,
    },
  ],
};
const kinds = () =>
  fixture.guarded.mock.calls.map(([url, init]) => {
    if (typeof init?.body !== "string") throw Error("Expected JSON transport");
    return quoteRequest(tariff, String(url), init.body).kind;
  });
const attempts = () =>
  fixture.guarded.mock.calls.map(([url, init]) => [String(url), init?.method]);
const request = (index: number) => {
  const body = fixture.guarded.mock.calls[index]?.[1]?.body;
  if (typeof body !== "string") throw Error("Expected JSON transport");
  return JSON.parse(body) as unknown;
};
function complete(content: string) {
  const message = { role: "assistant", content };
  return Response.json({
    ...identity,
    choices: [{ index: 0, message, finish_reason: "stop" }],
    usage,
  });
}
function stream() {
  const delta = { role: "assistant", content: "ok" };
  const parts = [
    { ...identity, choices: [{ index: 0, delta, finish_reason: "stop" }] },
    { ...identity, choices: [], usage },
  ];
  return new Response(
    parts.map((part) => "data: " + JSON.stringify(part) + "\n\n").join("") +
      "data: [DONE]\n\n",
    { headers: { "Content-Type": "text/event-stream" } },
  );
}
function embeddings(n: number) {
  return Response.json({
    data: Array.from({ length: n }, (_, index) => ({
      index,
      embedding: [index, 1],
    })),
    usage: { prompt_tokens: n, total_tokens: n },
  });
}

beforeEach(() => {
  fixture.env.LITELLM_API_KEY = "fixture-gateway";
  fixture.env.OPENAI_API_KEY = undefined;
  fixture.guarded
    .mockReset()
    .mockRejectedValue(Error("Synthetic budget denial"));
  vi.stubGlobal("fetch", fixture.raw.mockClear());
  vi.stubEnv("NODE_ENV", "test")
    .stubEnv("VERCEL", undefined)
    .stubEnv("VERCEL_ENV", undefined)
    .stubEnv("HEDWIGS_BUILD_STAGE", undefined)
    .stubEnv("HEDWIGS_GATEWAY_CONTRACT", undefined)
    .stubEnv("HEDWIGS_FAST_MODEL", fast)
    .stubEnv("HEDWIGS_REASONING_MODEL", fast)
    .stubEnv("OPENAI_BASE_URL", undefined)
    .stubEnv("OPENAI_API_KEY", undefined)
    .stubEnv("LITELLM_API_KEY", undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
  expect(fixture.raw.mock.calls).toHaveLength(0);
});

const modes = [
  ["VERCEL", "1"],
  ["VERCEL_ENV", "preview"],
  ["VERCEL_ENV", "production"],
  ["NODE_ENV", "production"],
  ["HEDWIGS_BUILD_STAGE", "verify"],
  ["HEDWIGS_BUILD_STAGE", "active"],
] as const;
it.each(modes)(
  "routes every SDK request through the guard with %s=%s alone",
  async (key, value) => {
    vi.stubEnv(key, value);
    const { generationOptions, llm, FAST_MODEL, EMBED_MODEL } =
      await import("@/server/models");
    const options = { ...generationOptions(FAST_MODEL), ...generation };
    const vector = {
      model: llm.textEmbeddingModel(EMBED_MODEL),
      maxRetries: 0,
    };
    fixture.guarded
      .mockResolvedValueOnce(complete("ok"))
      .mockResolvedValueOnce(complete('{"n":1}'))
      .mockResolvedValueOnce(stream())
      .mockResolvedValueOnce(embeddings(1))
      .mockResolvedValueOnce(embeddings(2));
    expect((await generateText(options)).text).toBe("ok");
    const structured = await generateObject({
      ...options,
      schema: z.object({ n: z.number() }),
    });
    expect(structured.object).toEqual({ n: 1 });
    const reply = streamText(options);
    expect(await reply.text).toBe("ok");
    expect((await reply.totalUsage).totalTokens).toBe(6);
    expect((await embed({ ...vector, value: "one" })).embedding).toEqual([
      0, 1,
    ]);
    const batch = await embedMany({ ...vector, values: ["one", "two"] });
    expect(batch.embeddings).toEqual([
      [0, 1],
      [1, 1],
    ]);
    expect(attempts()).toEqual(
      [chat, chat, chat, vectors, vectors].map((url) => [url, "POST"]),
    );
    expect(kinds()).toEqual([
      "chat",
      "chat",
      "stream",
      "embedding",
      "embedding",
    ]);
    expect(request(0)).toMatchObject({
      model: fast,
      store: false,
      max_completion_tokens: 48,
    });
    expect(request(1)).toMatchObject({
      response_format: { type: "json_schema" },
    });
    expect(request(2)).toMatchObject({
      stream: true,
      stream_options: { include_usage: true },
    });
    expect(request(3)).toMatchObject({ model: EMBED_MODEL, input: ["one"] });
    expect(request(4)).toMatchObject({
      model: EMBED_MODEL,
      input: ["one", "two"],
    });
  },
);

it("a denied production attempt cannot retry or fall through to raw transport", async () => {
  vi.stubEnv("VERCEL", "1").stubEnv("HEDWIGS_BUILD_STAGE", "active");
  const { generationOptions, llm, REASONING_MODEL, EMBED_MODEL } =
    await import("@/server/models");
  const options = { ...generationOptions(REASONING_MODEL), ...generation };
  const vector = { model: llm.textEmbeddingModel(EMBED_MODEL), maxRetries: 0 };
  await expect(generateText(options)).rejects.toThrow();
  await expect(
    generateObject({ ...options, schema: z.object({ n: z.number() }) }),
  ).rejects.toThrow();
  const onError = vi.fn();
  const reply = streamText({ ...options, onError });
  await expect(reply.text).rejects.toThrow();
  expect(onError).toHaveBeenCalledTimes(1);
  await expect(embed({ ...vector, value: "one" })).rejects.toThrow();
  await expect(
    embedMany({ ...vector, values: ["one", "two"] }),
  ).rejects.toThrow();
  expect(attempts()).toEqual(
    [chat, chat, chat, vectors, vectors].map((url) => [url, "POST"]),
  );
});

it("reserves again for a continuation and stops when only the first step was admitted", async () => {
  vi.stubEnv("NODE_ENV", "production");
  const { generationOptions, FAST_MODEL } = await import("@/server/models");
  const execute = vi.fn(async () => "fictional result");
  const call = {
    type: "function",
    id: "first",
    function: { name: "peek", arguments: "{}" },
  };
  const message = { role: "assistant", content: null, tool_calls: [call] };
  fixture.guarded.mockResolvedValueOnce(
    Response.json({
      ...identity,
      choices: [{ index: 0, message, finish_reason: "tool_calls" }],
      usage,
    }),
  );
  await expect(
    generateText({
      ...generationOptions(FAST_MODEL),
      ...generation,
      tools: { peek: tool({ inputSchema: z.strictObject({}), execute }) },
      stopWhen: stepCountIs(3),
    }),
  ).rejects.toThrow();
  expect(execute).toHaveBeenCalledTimes(1);
  expect(attempts()).toEqual([
    [chat, "POST"],
    [chat, "POST"],
  ]);
  expect(kinds()).toEqual(["chat", "chat"]);
});

it.each(modes)(
  "never dispatches directly with no gateway at %s=%s",
  async (key, value) => {
    vi.stubEnv(key, value);
    fixture.env.LITELLM_API_KEY = undefined;
    for (const direct of ["fixture-direct", undefined]) {
      fixture.env.OPENAI_API_KEY = direct;
      vi.stubEnv("OPENAI_API_KEY", direct);
      vi.resetModules();
      fixture.guarded.mockClear();
      const { generationOptions, FAST_MODEL, llm, EMBED_MODEL, aiAvailable } =
        await import("@/server/models");
      expect(aiAvailable).toBe(false);
      await expect(
        generateText({ ...generationOptions(FAST_MODEL), ...generation }),
      ).rejects.toThrow();
      await expect(
        embed({
          model: llm.textEmbeddingModel(EMBED_MODEL),
          value: "one",
          maxRetries: 0,
        }),
      ).rejects.toThrow();
      // Rejecting before HTTP is also safe when the gateway key is absent.
      expect(attempts().length).toBeLessThanOrEqual(2);
      expect(attempts().every(([url]) => url === chat || url === vectors)).toBe(
        true,
      );
      expect(fixture.raw.mock.calls).toHaveLength(0);
    }
  },
);
