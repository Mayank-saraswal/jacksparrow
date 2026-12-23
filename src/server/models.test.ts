import { afterEach, expect, it, vi } from "vitest";
import { generateText, embed } from "ai";

vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({
  env: { LITELLM_API_KEY: "fixture-virtual", OPENAI_API_KEY: "fixture-direct" },
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("routes generation and embeddings through Corsair with one virtual credential and no storage request", async () => {
  vi.stubEnv("HEDWIGS_FAST_MODEL", "")
    .stubEnv("HEDWIGS_REASONING_MODEL", "")
    .stubEnv("LITELLM_MODEL", "");
  const {
    FAST_MODEL,
    REASONING_MODEL,
    EMBED_MODEL,
    TRIAGE_MODEL,
    DRAFT_MODEL,
    llm,
    generationOptions,
  } = await import("./models");
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, opts: RequestInit) => {
      calls.push(String(url));
      expect(new Headers(opts.headers).get("authorization")).toBe(
        "Bearer fixture-virtual",
      );
      expect(opts.redirect).toBe("error");
      if (typeof opts.body !== "string") throw Error("Expected JSON");
      const body = JSON.parse(opts.body) as {
        model: string;
        store?: boolean;
      };
      if (String(url).endsWith("/embeddings")) {
        expect(body.model).toBe("text-embedding-3-small");
        return Response.json({
          data: [{ embedding: [1, 2, 3], index: 0 }],
          usage: { prompt_tokens: 1, total_tokens: 1 },
        });
      }
      expect(body.store).toBe(false);
      expect(body.model).toBe("gpt-5.4-mini");
      return Response.json({
        id: "sample",
        created_at: 1760000000,
        model: body.model,
        output: [
          {
            type: "message",
            role: "assistant",
            id: "msg",
            content: [
              {
                type: "output_text",
                text: "Synthetic answer",
                annotations: [],
              },
            ],
          },
        ],
        usage: { input_tokens: 3, output_tokens: 2, total_tokens: 5 },
      });
    }),
  );
  const result = await generateText({
    ...generationOptions(FAST_MODEL),
    prompt: "Test",
  });
  expect(result.text).toBe("Synthetic answer");
  expect(TRIAGE_MODEL).toBe(FAST_MODEL);
  expect(DRAFT_MODEL).toBe(REASONING_MODEL);
  expect(REASONING_MODEL).toBe("gpt-5.6-terra");
  expect(
    (
      await embed({
        model: llm.textEmbeddingModel(EMBED_MODEL),
        value: "Test",
        maxRetries: 0,
      })
    ).embedding,
  ).toEqual([1, 2, 3]);
  expect(calls).toEqual([
    "https://llm.corsair.dev/v1/responses",
    "https://llm.corsair.dev/v1/embeddings",
  ]);
});

it("fails closed without retrying against a direct key when the budget is exhausted", async () => {
  const { generationOptions, FAST_MODEL } = await import("./models");
  const mock = vi.fn(async () =>
    Response.json(
      {
        error: {
          message: "Budget exceeded",
          type: "budget",
          code: "budget_exceeded",
        },
      },
      { status: 429 },
    ),
  );
  vi.stubGlobal("fetch", mock);
  await expect(
    generateText({ ...generationOptions(FAST_MODEL), prompt: "Test" }),
  ).rejects.toThrow();
  expect(mock).toHaveBeenCalledTimes(1);
});
