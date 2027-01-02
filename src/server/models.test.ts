import { afterEach, expect, it, vi } from "vitest";
import {
  generateText,
  generateObject,
  streamText,
  stepCountIs,
  tool,
  embed,
} from "ai";
import { z } from "zod";
import { counters } from "./scale/usage";

vi.mock("server-only", () => ({}));
const env = vi.hoisted(
  (): { LITELLM_API_KEY?: string; OPENAI_API_KEY: string } => ({
    LITELLM_API_KEY: "fixture-virtual",
    OPENAI_API_KEY: "fixture-direct",
  }),
);
vi.mock("@/env", () => ({ env }));
afterEach(() => {
  env.LITELLM_API_KEY = "fixture-virtual";
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

const endpoint = "https://llm.corsair.dev/v1/chat/completions";
const usage = {
  prompt_tokens: 10,
  completion_tokens: 4,
  total_tokens: 14,
  prompt_tokens_details: { cached_tokens: 2 },
  completion_tokens_details: { reasoning_tokens: 1 },
};
function requestBody(init: RequestInit): unknown {
  if (typeof init.body !== "string") throw Error("Expected JSON");
  return JSON.parse(init.body) as unknown;
}

function completion(message: Record<string, unknown>) {
  return Response.json({
    id: "sample",
    created: 1760000000,
    model: "gpt-5.4-mini",
    choices: [
      {
        index: 0,
        message: { role: "assistant", ...message },
        finish_reason: message.tool_calls ? "tool_calls" : "stop",
      },
    ],
    usage,
  });
}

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
      expect(String(url)).toBe(endpoint);
      expect(opts.cache).toBe("no-store");
      expect(body).toMatchObject({
        messages: [{ role: "user", content: "Test" }],
        max_completion_tokens: 64,
      });
      expect(body).not.toHaveProperty("input");
      expect(body).not.toHaveProperty("tools");
      return completion({ content: "Synthetic answer" });
    }),
  );
  const result = await generateText({
    ...generationOptions(FAST_MODEL),
    prompt: "Test",
    maxOutputTokens: 64,
  });
  expect(result.text).toBe("Synthetic answer");
  expect(result.response.id).toBe("sample");
  expect(counters(result.usage)).toMatchObject({
    input: 10,
    output: 4,
    total: 14,
    read: 2,
    reasoning: 1,
  });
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
  expect(calls).toEqual([endpoint, "https://llm.corsair.dev/v1/embeddings"]);
});

it.each([400, 401, 429, 503])(
  "fails closed without retrying or changing provider after HTTP %s",
  async (status) => {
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
        { status },
      ),
    );
    vi.stubGlobal("fetch", mock);
    await expect(
      generateText({ ...generationOptions(FAST_MODEL), prompt: "Test" }),
    ).rejects.toThrow();
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock).toHaveBeenCalledWith(
      endpoint,
      expect.objectContaining({ redirect: "error" }),
    );
  },
);

it("keeps direct OpenAI generation on Responses when no gateway is configured", async () => {
  env.LITELLM_API_KEY = undefined;
  vi.stubEnv("OPENAI_BASE_URL", undefined);
  const { generationOptions, usingGateway } = await import("./models");
  expect(usingGateway).toBe(false);
  const direct = vi.fn(async (url: string, init: RequestInit) => {
    expect(new URL(url).pathname).toBe("/v1/responses");
    expect(new Headers(init.headers).get("authorization")).toBe(
      "Bearer fixture-direct",
    );
    expect(requestBody(init)).toMatchObject({
      store: false,
      model: "gpt-4.1-mini",
    });
    return Response.json({
      id: "direct",
      created_at: 1760000000,
      model: "gpt-4.1-mini",
      output: [
        {
          type: "message",
          role: "assistant",
          id: "msg",
          content: [{ type: "output_text", text: "Direct", annotations: [] }],
        },
      ],
    });
  });
  vi.stubGlobal("fetch", direct);
  const r = await generateText({
    ...generationOptions("gpt-4.1-mini"),
    prompt: "Test",
  });
  expect(r.text).toBe("Direct");
  expect(direct).toHaveBeenCalledTimes(1);
});

it("retains a strict structured response and rejects malformed output", async () => {
  const { generationOptions, TRIAGE_MODEL } = await import("./models");
  const req = vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe(endpoint);
    expect(requestBody(init)).toMatchObject({
      store: false,
      response_format: {
        type: "json_schema",
        json_schema: { strict: true, schema: { required: ["label"] } },
      },
    });
    return completion({
      content:
        req.mock.calls.length === 1
          ? '{"label":"low"}'
          : '{"label":"invented"}',
    });
  });
  vi.stubGlobal("fetch", req);
  const options = {
    ...generationOptions(TRIAGE_MODEL),
    prompt: "Classify",
    schema: z.object({ label: z.enum(["low", "urgent"]) }),
  };
  expect((await generateObject(options)).object.label).toBe("low");
  await expect(generateObject(options)).rejects.toThrow();
  expect(req).toHaveBeenCalledTimes(2);
});

const toolsFor = (execute: (input: { id: string }) => Promise<string>) => ({
  readFixture: tool({
    inputSchema: z.strictObject({ id: z.literal("A7") }),
    execute,
  }),
});
function requested(name: string, args: string) {
  return completion({
    content: null,
    tool_calls: [
      { type: "function", id: "call_7", function: { name, arguments: args } },
    ],
  });
}
it("binds a validated tool call and its return to the same ID and counts both steps", async () => {
  const { generationOptions, FAST_MODEL } = await import("./models");
  const execute = vi.fn(async ({ id }: { id: string }) => "value " + id);
  const req = vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe(endpoint);
    const body = requestBody(init) as { messages: unknown[] };
    expect(body).toMatchObject({
      store: false,
      tools: [
        {
          type: "function",
          function: {
            name: "readFixture",
            parameters: { additionalProperties: false, required: ["id"] },
          },
        },
      ],
    });
    if (body.messages.length === 1)
      return requested("readFixture", '{"id":"A7"}');
    expect(body.messages.slice(-2)).toMatchObject([
      {
        role: "assistant",
        tool_calls: [
          {
            id: "call_7",
            function: { name: "readFixture", arguments: '{"id":"A7"}' },
          },
        ],
      },
      { role: "tool", tool_call_id: "call_7", content: "value A7" },
    ]);
    return completion({ content: "A7 verified" });
  });
  vi.stubGlobal("fetch", req);
  const result = await generateText({
    ...generationOptions(FAST_MODEL),
    prompt: "Read A7",
    tools: toolsFor(execute),
    stopWhen: stepCountIs(2),
  });
  expect(result.text).toBe("A7 verified");
  expect(execute).toHaveBeenCalledTimes(1);
  expect(execute.mock.calls[0]?.[0]).toEqual({ id: "A7" });
  expect(req).toHaveBeenCalledTimes(2);
  expect(counters(result.totalUsage)).toMatchObject({
    input: 20,
    output: 8,
    total: 28,
  });
});

it.each([
  ["readFixture", '{"id":"B8"}'],
  ["readFixture", '{"id":"A7","grant":true}'],
  ["readFixture", "{"],
  ["sendEmail", '{"id":"A7"}'],
])("never executes an invalid call to %s with %s", async (name, args) => {
  const { generationOptions, FAST_MODEL } = await import("./models");
  const execute = vi.fn(async () => "should not run");
  const req = vi.fn(async () => requested(name, args));
  vi.stubGlobal("fetch", req);
  const result = await generateText({
    ...generationOptions(FAST_MODEL),
    prompt: "Read A7",
    tools: toolsFor(execute),
  });
  expect(result.toolCalls[0]?.invalid).toBe(true);
  expect(result.text).toBe("");
  expect(execute).not.toHaveBeenCalled();
  expect(req).toHaveBeenCalledTimes(1);
});

function eventStream(deltas: unknown[], finish: string) {
  const chunks = deltas.map((delta, i) => ({
    choices: [
      {
        index: 0,
        delta,
        finish_reason: i === deltas.length - 1 ? finish : null,
      },
    ],
  }));
  const events = [...chunks, { choices: [], usage }].map((chunk) =>
    JSON.stringify({
      id: "stream-1",
      created: 1760000000,
      model: "gpt-5.4-mini",
      ...chunk,
    }),
  );
  return new Response(
    [...events, "[DONE]"].map((event) => "data: " + event + "\n\n").join(""),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}

it.each(["A7", "B8"])(
  "validates split streamed arguments before allowing a tool call for %s",
  async (id) => {
    const { generationOptions, FAST_MODEL } = await import("./models");
    const execute = vi.fn(async ({ id }: { id: string }) => id);
    vi.stubGlobal("fetch", async () =>
      eventStream(
        [
          {
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: "call_7",
                type: "function",
                function: { name: "readFixture", arguments: '{"id":"' },
              },
            ],
          },
          { tool_calls: [{ index: 0, function: { arguments: id + '"}' } }] },
          {},
        ],
        "tool_calls",
      ),
    );
    const result = streamText({
      ...generationOptions(FAST_MODEL),
      prompt: "Read A7",
      tools: toolsFor(execute),
    });
    await result.consumeStream();
    expect(await result.finishReason).toBe("tool-calls");
    expect((await result.toolCalls)[0]?.toolCallId).toBe("call_7");
    expect(execute).toHaveBeenCalledTimes(id === "A7" ? 1 : 0);
    if (id === "A7") expect(execute.mock.calls[0]?.[0]).toEqual({ id: "A7" });
  },
);

it("streams ordered text and retains final usage from the last chunk", async () => {
  const { generationOptions, FAST_MODEL } = await import("./models");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    expect(url).toBe(endpoint);
    expect(requestBody(init)).toMatchObject({
      stream: true,
      stream_options: { include_usage: true },
      store: false,
    });
    return eventStream(
      [{ role: "assistant", content: "Hel" }, { content: "lo" }],
      "stop",
    );
  });
  const result = streamText({
    ...generationOptions(FAST_MODEL),
    prompt: "Say hello",
  });
  const parts: string[] = [];
  for await (const part of result.textStream) parts.push(part);
  expect(parts).toEqual(["Hel", "lo"]);
  expect((await result.response).id).toBe("stream-1");
  expect(counters(await result.totalUsage)).toMatchObject({
    input: 10,
    output: 4,
    read: 2,
    reasoning: 1,
  });
});

it.each([true, false])(
  "health-only build blocks both SDK paths before HTTP even with a direct key (gateway present %s)",
  async (hasGateway) => {
    const network = vi.fn().mockRejectedValue(Error("Unexpected network"));
    vi.stubGlobal("fetch", network);
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("HEDWIGS_BUILD_STAGE", "verify");
    vi.stubEnv("HEDWIGS_DRAIN", "1");
    if (!hasGateway) env.LITELLM_API_KEY = undefined;
    const { generationOptions, FAST_MODEL, aiAvailable, llm, EMBED_MODEL } =
      await import("./models");
    expect(aiAvailable).toBe(false);
    const ledger = await import("./scale/monthly");
    const admission = vi.spyOn(ledger, "guardedFetch");
    await expect(
      generateText({
        ...generationOptions(FAST_MODEL),
        prompt: "Offline check",
        maxOutputTokens: 16,
      }),
    ).rejects.toThrow();
    await expect(
      embed({
        model: llm.textEmbeddingModel(EMBED_MODEL),
        value: "Offline check",
        maxRetries: 0,
      }),
    ).rejects.toThrow();
    const destinations = admission.mock.calls.map(([url]) =>
      typeof url === "string" ? url : url instanceof Request ? url.url : url.href,
    );
    expect(destinations).toEqual([endpoint, "https://llm.corsair.dev/v1/embeddings"]);
    for (const attempt of admission.mock.results)
      await expect(attempt.value).rejects.toMatchObject({ reason: "budget" });
    admission.mockRestore();
    expect(network).not.toHaveBeenCalled();
  },
);
