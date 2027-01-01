// The real AI SDK can start a tool as soon as its JSON arguments parse.
// Separate the tool event from the receipt by an event-loop turn. Neither
// the synthetic transport nor the simulated ledger can leave this process.
import { createHash } from "node:crypto";
import { setImmediate as nextTurn } from "node:timers/promises";
import { stepCountIs, streamText, tool } from "ai";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";

const fixture = vi.hoisted(() => ({
  key: "offline-sse-fixture",
  contract: "",
  calls: vi.fn<typeof fetch>(),
  admit: vi.fn(async () => "offline-attempt"),
  claim: vi.fn(() => Promise.resolve()),
  decline: vi.fn(() => Promise.resolve()),
  settle: vi.fn(() => Promise.resolve()),
  suspend: vi.fn(() => Promise.resolve()),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({ env: { LITELLM_API_KEY: fixture.key } }));
vi.mock("@/server/db", () => ({ db: Object.freeze({}) }));
vi.mock("@/server/scale/monthly-ledger", () => ({
  admit: fixture.admit,
  claim: fixture.claim,
  decline: fixture.decline,
  settle: fixture.settle,
  suspend: fixture.suspend,
}));
vi.mock("../scripts/approved-gateway.mjs", () => ({
  approvedGateway: (raw: string) => raw === fixture.contract,
}));

const model = "fixture-chat";
const reset = "2030-05-01T00:00:00.000Z";
const version = "b".repeat(40);
const usage = { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 };
const checked = { input: 8, output: 4, charged: 16000 };

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2030-04-18T12:00:00Z"));
  fixture.contract = JSON.stringify({
    version: 1,
    exclusive: true,
    enforcement: "hard-shared-no-fallback-no-retry",
    settlement: "final-usage-and-cost-header",
    keyDigest: createHash("sha256").update(fixture.key).digest("hex"),
    tariff: "synthetic",
    limitNano: 30_000_000_000,
    reset,
    validUntil: reset,
    rates: [
      {
        model,
        kind: "chat",
        maxInput: 1000,
        inputNano: 1000,
        outputNano: 2000,
        fixedNano: 0,
      },
    ],
  });
  for (const [name, value] of Object.entries({
    VERCEL: "1",
    VERCEL_ENV: "production",
    VERCEL_GIT_COMMIT_SHA: version,
    HEDWIGS_BUILD_SHA: version,
    HEDWIGS_RELEASE_SHA: version,
    HEDWIGS_BUILD_STAGE: "active",
    HEDWIGS_RELEASE_STAGE: "active",
    HEDWIGS_PRODUCTION_READY: "1",
    HEDWIGS_DRAIN: "0",
    HEDWIGS_GATEWAY_CONTRACT: fixture.contract,
  }))
    vi.stubEnv(name, value);
  vi.stubEnv("OPENAI_API_KEY", undefined);
  fixture.calls.mockReset().mockRejectedValue(Error("Unexpected HTTP"));
  fixture.settle.mockReset();
  vi.stubGlobal("fetch", fixture.calls);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

const event = (body: object) =>
  "data: " +
  JSON.stringify({ id: "offline", created: 1, model, ...body }) +
  "\n\n";
const call = event({
  choices: [
    {
      index: 0,
      delta: {
        role: "assistant",
        tool_calls: [
          {
            index: 0,
            id: "read-1",
            type: "function",
            function: { name: "peek", arguments: "{}" },
          },
        ],
      },
      finish_reason: "tool_calls",
    },
  ],
});
const bill = event({ choices: [], usage });
const done = "data: [DONE]\n\n";

async function run(tail: string, offerTool = true, loseSettlement = false) {
  const { generationOptions } = await import("@/server/models");
  const order: string[] = [];
  const execute = vi.fn(async () => {
    order.push("tool");
    return "fictional";
  });
  fixture.settle.mockImplementationOnce(async () => {
    await nextTurn();
    if (loseSettlement) throw Error("No settlement receipt");
    order.push("settled");
  });
  fixture.calls
    .mockResolvedValueOnce(
      Response.json({
        info: {
          blocked: false,
          models: [model],
          max_budget: 30,
          spend: 0,
          budget_duration: "1mo",
          budget_reset_at: reset,
        },
      }),
    )
    .mockImplementationOnce(async () => {
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          controller.enqueue(encoder.encode(call));
          await nextTurn();
          order.push("tail");
          for (let pos = 0; pos < tail.length; pos += 7)
            controller.enqueue(encoder.encode(tail.slice(pos, pos + 7)));
          controller.close();
        },
      });
      return new Response(stream, {
        headers: {
          "content-type": "text/event-stream",
          "x-litellm-response-cost": "0.000016",
        },
      });
    });
  const result = streamText({
    ...generationOptions(model),
    prompt: "Read the offline fixture",
    maxOutputTokens: 32,
    tools: offerTool
      ? { peek: tool({ inputSchema: z.strictObject({}), execute }) }
      : undefined,
    stopWhen: stepCountIs(1),
    onError: vi.fn(),
  });
  const events: string[] = [];
  try {
    for await (const part of result.fullStream) events.push(part.type);
  } catch {
    events.push("rejected");
  }
  await nextTurn();
  expect(fixture.admit).toHaveBeenCalledTimes(1);
  expect(fixture.claim).toHaveBeenCalledTimes(1);
  expect(fixture.decline).not.toHaveBeenCalled();
  expect(
    fixture.calls.mock.calls.map(([url, init]) => [String(url), init?.method]),
  ).toEqual([
    ["https://llm.corsair.dev/v1/key/info", "GET"],
    ["https://llm.corsair.dev/v1/chat/completions", "POST"],
  ]);
  return { order, execute, events };
}

it("releases one SDK tool only after a complete split receipt and durable settlement", async () => {
  const { order, execute, events } = await run(bill + done);
  expect(order).toEqual(["tail", "settled", "tool"]);
  expect(fixture.settle).toHaveBeenCalledExactlyOnceWith(
    "offline-attempt",
    checked,
  );
  expect(fixture.suspend).not.toHaveBeenCalled();
  expect(execute).toHaveBeenCalledTimes(1);
  expect(events).toContain("tool-result");
});

it.each([
  ["early EOF", ""],
  ["EOF after usage", bill],
  ["missing usage", done],
  ["invalid JSON", "data: {\n\n" + done],
  [
    "inconsistent usage",
    event({ choices: [], usage: { ...usage, total_tokens: 7 } }) + done,
  ],
  ["duplicate usage", bill + bill + done],
  ["data after completion", bill + done + call],
])("blocks a complete SDK tool invocation on %s", async (_, tail) => {
  const { execute, events } = await run(tail);
  expect(execute).not.toHaveBeenCalled();
  expect(events).not.toContain("tool-call");
  expect(fixture.settle).not.toHaveBeenCalled();
  expect(fixture.suspend).toHaveBeenCalled();
});

it("blocks tools if the settlement transaction fails", async () => {
  const { execute, events } = await run(bill + done, true, true);
  expect(execute).not.toHaveBeenCalled();
  expect(events).not.toContain("tool-call");
  expect(fixture.settle).toHaveBeenCalledTimes(1);
  expect(fixture.suspend).toHaveBeenCalled();
});

it("rejects an unsolicited tool delta in a text-only stream", async () => {
  const { events } = await run(bill + done, false);
  expect(events).not.toContain("tool-call");
  expect(fixture.suspend).toHaveBeenCalled();
  expect(fixture.settle).not.toHaveBeenCalled();
});
