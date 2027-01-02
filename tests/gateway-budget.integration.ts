// Real PostgreSQL, real SDK and transport. Only the local contract digest and
// the two provider endpoints are replaced. No production key or tariff here.
import { randomUUID, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import {
  beforeAll,
  beforeEach,
  afterAll,
  afterEach,
  expect,
  it,
  vi,
} from "vitest";
import { embedMany, generateText, streamText } from "ai";
import { PrismaClient } from "../generated/prisma";
import { admit, claim, settle, suspend } from "@/server/scale/monthly-ledger";
import {
  reviewContract,
  scopeSpend,
  quoteRequest,
  validPeriod,
} from "@/server/scale/monthly-policy";
import { guardedFetch } from "@/server/scale/monthly";
import type * as Scope from "@/server/scale/scope";
import { inScope } from "@/server/scale/scope";

const fixture = vi.hoisted(() => ({
  key: "synthetic-monthly",
  raw: "",
  pinned: true,
}));
vi.mock("server-only", () => ({}));
vi.mock("../scripts/approved-gateway.mjs", () => ({
  approvedGateway: (raw: string) => fixture.pinned && raw === fixture.raw,
}));
vi.mock("@/env", () => ({ env: { LITELLM_API_KEY: fixture.key } }));
vi.mock("@/server/db", () => ({
  get db() {
    return db;
  },
}));
const url = process.env.TEST_DATABASE_URL;
if (
  !url ||
  !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w+$/.test(url)
)
  throw Error("Loopback only");
const schema = "budget_" + randomUUID().replaceAll("-", "");
const pool = new Pool({
  connectionString: url,
  options: "-c search_path=" + schema,
});
const db = new PrismaClient({
  datasourceUrl: url + "?schema=" + schema + "&connection_limit=8",
});
const sql = readFileSync(
  "prisma/migrations/20270101080000_gateway_budget/migration.sql",
  "utf8",
);
const rollback = readFileSync("prisma/rollback-gateway-budget.sql", "utf8");
const report = readFileSync("scripts/gateway-usage.sql", "utf8");
const keyDigest = createHash("sha256").update(fixture.key).digest("hex");
const d = new Date();
const reset = new Date(
  Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1),
).toISOString();
const prod = {
  version: 1,
  keyDigest,
  exclusive: true,
  settlement: "final-usage-and-cost-header",
  enforcement: "hard-shared-no-fallback-no-retry",
  tariff: "fictional",
  limitNano: 30_000_000_000,
  reset,
  validUntil: reset,
  rates: [
    {
      model: "fixture-chat",
      kind: "chat",
      inputNano: 1000,
      outputNano: 2000,
      maxInput: 1000,
      fixedNano: 0,
    },
    {
      model: "text-embedding-3-small",
      kind: "embedding",
      inputNano: 1000,
      outputNano: 0,
      maxInput: 100,
      fixedNano: 0,
    },
  ],
};
const meta = {
  models: prod.rates.map((r) => r.model),
  spend: 0,
  max_budget: 30,
  blocked: false,
  budget_reset_at: reset,
  budget_duration: "1mo",
};
const fields = {
  model: "fixture-chat",
  store: false,
  max_completion_tokens: 5,
  messages: [{ role: "user", content: "synthetic" }],
};
const endpoint = "https://llm.corsair.dev/v1/chat/completions";
const vector = "https://llm.corsair.dev/v1/embeddings";
const headers = { authorization: "Bearer " + fixture.key };
const args = { method: "POST", headers, body: JSON.stringify(fields) };
function policy() {
  return reviewContract(fixture.raw, fixture.key, Date.now())!;
}
const quote = () => quoteRequest(policy(), endpoint, args.body);
const calls = vi.fn<typeof fetch>();
const options = { prompt: "fictional", maxOutputTokens: 5 };
const usage = { prompt_tokens: 8, completion_tokens: 1, total_tokens: 9 };
const responseHeaders = { "x-litellm-response-cost": "0.000010" };
function success() {
  return Response.json(
    {
      model: "fixture-chat",
      id: "local",
      created: 1,
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: "ok" },
          finish_reason: "stop",
        },
      ],
      usage,
    },
    { headers: responseHeaders },
  );
}
const info = () => Response.json({ info: meta, key: "private-fixture" });
function responseStream(truncated = false) {
  const row = (o: object) =>
    "data: " +
    JSON.stringify({ model: "fixture-chat", created: 1, id: "local", ...o }) +
    "\n\n";
  const raw =
    row({
      choices: [
        {
          index: 0,
          delta: { role: "assistant", content: "ok" },
          finish_reason: "stop",
        },
      ],
    }) +
    row({ choices: [], usage }) +
    (truncated ? "" : "data: [DONE]\n\n");
  return new Response(
    new ReadableStream({
      start(c) {
        for (const chunk of raw.match(/[^]{1,7}/g)!)
          c.enqueue(new TextEncoder().encode(chunk));
        c.close();
      },
    }),
    { headers: { ...responseHeaders, "content-type": "text/event-stream" } },
  );
}
beforeAll(async () => {
  await pool.query("CREATE SCHEMA " + schema);
  await pool.query(sql);
});
afterAll(async () => {
  await db.$disconnect();
  await pool.query("DROP SCHEMA " + schema + " CASCADE");
  await pool.end();
});
beforeEach(async () => {
  await pool.query("TRUNCATE gateway_attempt,gateway_month");
  fixture.raw = JSON.stringify(prod);
  fixture.pinned = true;
  calls.mockReset().mockRejectedValue(Error("unplanned"));
  vi.stubGlobal("fetch", calls);
  for (const [k, v] of Object.entries({
    VERCEL: "1",
    VERCEL_ENV: "production",
    HEDWIGS_RELEASE_STAGE: "active",
    HEDWIGS_BUILD_STAGE: "active",
    HEDWIGS_RELEASE_SHA: "a".repeat(40),
    VERCEL_GIT_COMMIT_SHA: "a".repeat(40),
    HEDWIGS_BUILD_SHA: "a".repeat(40),
    HEDWIGS_DRAIN: "0",
    HEDWIGS_PRODUCTION_READY: "1",
    HEDWIGS_FAST_MODEL: fields.model,
    HEDWIGS_REASONING_MODEL: fields.model,
    HEDWIGS_GATEWAY_CONTRACT: fixture.raw,
  }))
    vi.stubEnv(k, v);
  vi.stubEnv("OPENAI_API_KEY", undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
async function metrics() {
  return (await pool.query(report)).rows[0] as Record<string, unknown>;
}
it("refuses absent pins, changed key, direct fallback, assembly mismatch and preview before HTTP", async () => {
  fixture.pinned = false;
  await expect(guardedFetch(endpoint, args)).rejects.toMatchObject({
    reason: "budget",
  });
  fixture.pinned = true;
  expect(reviewContract(fixture.raw, "other", Date.now())).toBeUndefined();
  for (const [k, v] of [
    ["OPENAI_API_KEY", "other"],
    ["VERCEL_ENV", "preview"],
    ["HEDWIGS_DRAIN", "1"],
    ["HEDWIGS_BUILD_STAGE", "verify"],
    ["HEDWIGS_BUILD_SHA", "b"],
    ["HEDWIGS_GATEWAY_CONTRACT", fixture.raw + " "],
  ] as const) {
    const old = process.env[k];
    vi.stubEnv(k, v);
    await expect(guardedFetch(endpoint, args)).rejects.toThrow();
    vi.stubEnv(k, old);
  }
  expect(calls).not.toHaveBeenCalled();
});
it("rejects price, reset and key scope drift including stale spent history", async () => {
  for (const changes of [
    { max_budget: null },
    { max_budget: 31 },
    { blocked: true },
    { budget_duration: "30d" },
    { models: ["*"] },
    { models: [...meta.models, "extra"] },
    { budget_reset_at: "2026-02-15T00:00:00Z" },
    { spend: -1 },
    { spend: null },
  ]) {
    expect(() =>
      scopeSpend(policy(), { info: { ...meta, ...changes } }),
    ).toThrow();
  }
  for (const patch of [
    { limitNano: 30_000_000_001 },
    { exclusive: false },
    { rates: [] },
    { rates: [prod.rates[0], prod.rates[0]] },
    { rates: [{ ...prod.rates[0], inputNano: 0 }] },
    { validUntil: new Date().toISOString() },
  ]) {
    fixture.raw = JSON.stringify({ ...prod, ...patch });
    expect(policy()).toBeUndefined();
  }
  fixture.raw = JSON.stringify(prod);
  await expect(admit(policy(), quote(), 1)).rejects.toThrow();
  expect(await metrics()).toBeUndefined();
});
it("uses UTC calendar months even in leap years, holding both sides of midnight for drain", () => {
  const feb = {
    reset: "2028-03-01T00:00:00.000Z",
    validUntil: "2028-03-01T00:00:00.000Z",
  };
  for (const [instant, ok] of [
    ["2028-02-01T00:01:59Z", false],
    ["2028-02-01T00:02:00Z", true],
    ["2028-02-29T23:57:59Z", true],
    ["2028-02-29T23:58:00Z", false],
    ["2028-03-01T00:03:00Z", false],
  ] as const)
    expect(validPeriod(feb, Date.parse(instant))).toBe(ok);
});
it("blocks hidden work, premium options, tools with server-side fees, other routes and unbounded output", async () => {
  for (const patch of [
    { model: "other" },
    { max_completion_tokens: undefined },
    { max_tokens: 3 },
    { max_completion_tokens: 99999 },
    { n: 2 },
    { service_tier: "priority" },
    { tools: [{ type: "web_search" }] },
    { stream: true },
    { messages: [{ content: [{ type: "image_url" }] }] },
  ]) {
    await expect(
      guardedFetch(endpoint, {
        ...args,
        body: JSON.stringify({ ...fields, ...patch }),
      }),
    ).rejects.toThrow();
  }
  for (const other of [
    endpoint + "?override=1",
    endpoint.replace("corsair", "other"),
    endpoint.replace("chat/completions", "responses"),
  ])
    await expect(guardedFetch(other, args)).rejects.toThrow();
  expect(calls).not.toHaveBeenCalled();
});
it("races 32 independent callers across a shared remaining ceiling, admits exactly four and refunds only once", async () => {
  const q = quote(),
    p = policy();
  const first = await admit(p, q, 0);
  await claim(first, p);
  await settle(first, { charged: 10_000, input: 8, output: 1 });
  // Simulate the known existing month balance using matching historical rows.
  const balance = p.limitNano - 4 * q.reserve - 10000;
  await pool.query("UPDATE gateway_month SET committed=committed+$1", [
    balance,
  ]);
  await pool.query(
    "INSERT INTO gateway_attempt(id,period,kind,reserved,dispatched,settled,input_tokens,output_tokens,charged) SELECT $1,period,'chat',$2,now(),now(),1,1,$2 FROM gateway_month",
    [randomUUID(), balance],
  );
  const r = await Promise.allSettled(
    Array.from({ length: 32 }, (_, i) =>
      inScope(
        { kind: "turn", userId: "u" + i, workspace: "w" + i, root: "t" + i },
        () => admit(p, q, 0),
      ),
    ),
  );
  const ids = r.flatMap((x) => (x.status === "fulfilled" ? [x.value] : []));
  expect(ids).toHaveLength(4);
  const winners = await Promise.allSettled(ids.map((id) => claim(id, p)));
  expect(winners.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const winner = ids[winners.findIndex((r) => r.status === "fulfilled")]!;
  const result = await Promise.allSettled(
    Array.from({ length: 8 }, () =>
      settle(winner, { charged: 10000, input: 8, output: 1 }),
    ),
  );
  expect(result.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(await metrics()).toMatchObject({
    consistent: true,
    attempts: "6",
    held_attempts: "3",
  });
  await expect(admit(p, q, 0)).rejects.toThrow();
  expect(
    (
      await pool.query<{ cost: string }>(
        "SELECT committed+held AS cost FROM gateway_month",
      )
    ).rows[0]!.cost,
  ).toBe(String(p.limitNano - q.reserve + 10000));
});
it("rollback is atomic on a failed insert, and an unresolved earlier month or different contract blocks new work", async () => {
  await pool.query(
    "ALTER TABLE gateway_attempt ADD CONSTRAINT fake CHECK(false)",
  );
  await expect(admit(policy(), quote(), 0)).rejects.toThrow();
  await pool.query("ALTER TABLE gateway_attempt DROP CONSTRAINT fake");
  expect(await metrics()).toBeUndefined();
  await pool.query(
    "INSERT INTO gateway_month(period,contract,ceiling,held) VALUES('2000-01-01',repeat('e',64),5,2)",
  );
  await expect(admit(policy(), quote(), 0)).rejects.toThrow();
  await pool.query("UPDATE gateway_month SET held=0");
  await admit(policy(), quote(), 0);
  await expect(
    admit({ ...policy(), id: "d".repeat(64) }, quote(), 0),
  ).rejects.toThrow();
});
it("charges SDK chat, split SSE and batch embeddings with actual reconciled usage and no secret or content recorded", async () => {
  const { generationOptions, llm, EMBED_MODEL } =
    await import("@/server/models");
  calls
    .mockResolvedValueOnce(info())
    .mockResolvedValueOnce(success())
    .mockResolvedValueOnce(info())
    .mockResolvedValueOnce(responseStream())
    .mockResolvedValueOnce(info())
    .mockResolvedValueOnce(
      Response.json(
        {
          model: EMBED_MODEL,
          data: [
            { index: 0, embedding: [1] },
            { index: 1, embedding: [2] },
          ],
          usage: { prompt_tokens: 6, total_tokens: 6 },
        },
        { headers: { "x-litellm-response-cost": "0.000006" } },
      ),
    );
  const opts = { ...generationOptions(fields.model), ...options };
  expect((await generateText(opts)).text).toBe("ok");
  const s = streamText({ ...opts, onError: () => undefined });
  expect(await s.text).toBe("ok");
  await s.totalUsage;
  const b = await embedMany({
    model: llm.textEmbeddingModel(EMBED_MODEL),
    values: ["one", "two"],
    maxRetries: 0,
  });
  expect(b.embeddings).toHaveLength(2);
  expect(
    calls.mock.calls.filter(([, v]) => v?.method === "POST").map(([u]) => u),
  ).toEqual([endpoint, endpoint, vector]);
  expect(await metrics()).toMatchObject({
    consistent: true,
    attempts: "3",
    held_attempts: "0",
    known_input: "22",
    known_output: "2",
  });
  const rows = (
    await pool.query<{ charged: string }>("SELECT * FROM gateway_attempt")
  ).rows;
  expect(rows.map((r) => Number(r.charged)).sort()).toEqual([
    10000, 10000, 6000,
  ]);
  expect(JSON.stringify(rows)).not.toMatch(
    /fixture|synthetic|fictional|private/,
  );
});
it("an ambiguous timeout blocks redispatch even if the provider reports zero spend", async () => {
  calls
    .mockResolvedValueOnce(info())
    .mockRejectedValueOnce(Error("timeout"))
    .mockResolvedValueOnce(info())
    .mockResolvedValueOnce(success());
  await expect(guardedFetch(endpoint, args)).rejects.toMatchObject({
    reason: "budget",
  });
  await expect(guardedFetch(endpoint, args)).rejects.toThrow();
  expect(calls).toHaveBeenCalledTimes(3);
  expect(await metrics()).toMatchObject({
    consistent: true,
    busy_or_uncertain: true,
    attempts: "1",
    held_attempts: "1",
  });
  expect(
    (await pool.query<{ held: string }>("SELECT held FROM gateway_month"))
      .rows[0]!.held,
  ).toBe(String(quote().reserve));
});
it("cancellation before admission and revocation after reservation never dispatch a paid call", async () => {
  await expect(
    guardedFetch(endpoint, { ...args, signal: AbortSignal.abort() }),
  ).rejects.toThrow();
  calls.mockResolvedValueOnce(info());
  await expect(
    inScope(
      {
        kind: "turn",
        userId: "u",
        workspace: null,
        root: "r",
        check: async () => {
          throw Error("revoked");
        },
      },
      () => guardedFetch(endpoint, args),
    ),
  ).rejects.toThrow();
  expect(calls).toHaveBeenCalledTimes(1);
  expect(await metrics()).toMatchObject({
    held_attempts: "0",
    declined: "1",
    consistent: true,
  });
});
it.each(["cost", "truncated", "route", "usage", "status"])(
  "fail closed and retain the entire hold for a %s mismatch",
  async (kind) => {
    const bad =
      kind === "truncated"
        ? responseStream(true)
        : kind === "status"
          ? new Response(null, { status: 429 })
          : Response.json(
              {
                model: kind === "route" ? "other" : fields.model,
                usage: kind === "usage" ? null : usage,
              },
              {
                headers:
                  kind === "cost"
                    ? { "x-litellm-response-cost": "0.3" }
                    : responseHeaders,
              },
            );
    calls.mockResolvedValueOnce(info()).mockResolvedValueOnce(bad);
    await expect(
      guardedFetch(
        endpoint,
        kind === "truncated"
          ? {
              ...args,
              body: JSON.stringify({
                ...fields,
                stream: true,
                stream_options: { include_usage: true },
              }),
            }
          : args,
      ).then((r) => r.text()),
    ).rejects.toThrow();
    expect(await metrics()).toMatchObject({
      stopped: true,
      consistent: true,
      held_attempts: "1",
    });
    await expect(admit(policy(), quote(), 0)).rejects.toThrow();
  },
);
it("rehearses empty rollback and reapply and refuses erasing populated evidence", async () => {
  await pool.query(rollback);
  await pool.query(sql);
  await admit(policy(), quote(), 0);
  const c = await pool.connect();
  try {
    await expect(c.query(rollback)).rejects.toThrow(/Retain production/);
    await c.query("ROLLBACK");
  } finally {
    c.release();
  }
  expect(await metrics()).toMatchObject({
    held_attempts: "1",
    consistent: true,
  });
});
it("retains a crashed reservation and fails closed if PostgreSQL cannot accept new holds", async () => {
  await admit(policy(), quote(), 0);
  await pool.query(
    "UPDATE gateway_attempt SET opened=now()-interval '10 days'",
  );
  calls.mockResolvedValueOnce(info());
  await pool.query("ALTER TABLE gateway_month RENAME TO unavailable");
  try {
    await expect(guardedFetch(endpoint, args)).rejects.toMatchObject({
      reason: "budget",
    });
  } finally {
    await pool.query("ALTER TABLE unavailable RENAME TO gateway_month");
  }
  expect(calls).toHaveBeenCalledTimes(1);
  expect(await metrics()).toMatchObject({
    consistent: true,
    held_attempts: "1",
  });
});
it("redacts provider metadata and doesn't expose model names, aliases, or key echoes to operators", async () => {
  const out = vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.stubEnv("LITELLM_API_KEY", fixture.key);
  calls.mockResolvedValueOnce(
    Response.json({
      key: "private-value",
      info: { ...meta, alias: "private-alias" },
    }),
  );
  try {
    await import("../scripts/gateway-budget.mjs");
    const lines = JSON.stringify(out.mock.calls);
    expect(lines).toContain("Restricted model count");
    expect(lines).not.toMatch(/synthetic|private|fixture|embedding/);
    expect(calls).toHaveBeenCalledTimes(1);
  } finally {
    out.mockRestore();
  }
});
it("linearizes a suspension during the final scope check before any dispatch", async () => {
  calls.mockResolvedValueOnce(info());
  await expect(
    inScope(
      {
        kind: "turn",
        userId: "u",
        workspace: null,
        root: "r",
        check: () => suspend(policy()),
      },
      () => guardedFetch(endpoint, args),
    ),
  ).rejects.toThrow();
  expect(calls).toHaveBeenCalledTimes(1);
  expect(await metrics()).toMatchObject({
    held_attempts: "0",
    declined: "1",
    stopped: true,
    busy_or_uncertain: false,
    consistent: true,
  });
});

// Real Next draft handler and SDK. Gmail, Clerk, style retrieval and the
// per-user entitlement meter are fixtures. No external account is connected.
vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ userId: "draft-user", orgId: "draft-org" }),
}));
vi.mock("@/server/scale/tenant", () => ({
  getTenant: () => ({
    gmail: { api: { threads: { get: async () => ({ id: "thread" }) } } },
  }),
}));
vi.mock("@/server/scale/scope", async (original) => {
  const scope = await original<typeof Scope>();
  return {
    ...scope,
    connector: (_p: string, _op: string, f: () => unknown) => f(),
  };
});
vi.mock("@/server/scale/model-attempt", () => ({
  beginModel: async () => ({ step: vi.fn(), close: vi.fn() }),
}));
vi.mock("@/server/gmail", () => ({
  threadDetail: () => ({
    subject: "fiction",
    messages: [
      { fromName: "Pat", fromEmail: "pat@example.invalid", bodyText: "hello" },
    ],
  }),
}));
vi.mock("@/server/style", () => ({
  retrieveStyleSamples: () => [],
  buildDraftSystemPrompt: () => "Reply",
  buildDraftUserPrompt: () => "Hello",
}));
vi.mock("@/server/billing/entitlements", () => ({
  ownerForContext: vi.fn(),
  incrementUsage: vi.fn(),
  assertWithinLimit: vi.fn(),
}));
const style = vi.hoisted(() => ({ stamp: "current" }));
vi.mock("@/server/privacy/derived", () => ({
  styleGrant: async () => style.stamp,
}));
it.each([true, false])(
  "draft rechecks its original account after metadata latency (revoked %s)",
  async (revoked) => {
    const mock = vi
      .spyOn(db.styleProfile, "findUnique")
      .mockResolvedValue(null);
    style.stamp = "current";
    calls
      .mockImplementationOnce(async () => {
        if (revoked) style.stamp = "replaced";
        return info();
      })
      .mockResolvedValueOnce(responseStream());
    try {
      const { POST } = await import("@/app/api/draft/route");
      const response = await POST(
        new Request("https://example.invalid/api/draft", {
          method: "POST",
          body: JSON.stringify({ threadId: "thread" }),
        }),
      );
      const text = await response.text().catch(() => "");
      expect(
        calls.mock.calls.filter(([, i]) => i?.method === "POST"),
      ).toHaveLength(revoked ? 0 : 1);
      expect(text).toBe(revoked ? "" : "ok");
      expect(await metrics()).toMatchObject({
        consistent: true,
        declined: revoked ? "1" : "0",
        held_attempts: "0",
      });
    } finally {
      mock.mockRestore();
    }
  },
);

it("rechecks the worker after pricing and never posts model input after revocation", async () => {
  let revoked = false;
  calls.mockImplementationOnce(async () => {
    revoked = true;
    return info();
  });
  const check = vi.fn(async () => {
    if (revoked) throw Error("Lease or account changed");
  });
  await expect(
    inScope(
      {
        kind: "work",
        userId: "u",
        workspace: null,
        root: "w",
        version: 1,
        check,
      },
      () => guardedFetch(endpoint, args),
    ),
  ).rejects.toThrow();
  expect(check).toHaveBeenCalledOnce();
  expect(calls.mock.calls.map(([, init]) => init?.method)).toEqual(["GET"]);
  expect(await metrics()).toMatchObject({
    held_attempts: "0",
    declined: "1",
    consistent: true,
  });
});
