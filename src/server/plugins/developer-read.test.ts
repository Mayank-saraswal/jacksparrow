import { createCorsair, runReadonly } from "corsair/core";
import { afterEach, expect, it, vi } from "vitest";
import { developerSetup } from "../../../scripts/developer-setup";
import { deploymentStates } from "../../lib/developer-request";
import { developerReaders, vercelSlug } from "./developer-read";
import { readPage } from "./reader-page";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const installation = {
  access_token: "temporary",
  installation_id: "icfg_Example123",
  team_id: "team_Example123",
  token_type: "Bearer",
  scope: "read:deployment",
  expires_in: 3600,
};

function fixture() {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const keys = {
    get_access_token: vi.fn(async () => installation.installation_id),
    get_refresh_token: vi.fn(async (): Promise<string | null> => null),
    get_expires_at: vi.fn(async (): Promise<string | null> => null),
    get_integration_credentials: async () => ({
      client_id: "example",
      client_secret: "synthetic",
      redirect_url: null,
    }),
    set_access_token: vi.fn(),
    set_refresh_token: vi.fn(),
    set_expires_at: vi.fn(),
    set_scope: vi.fn(),
    get_scope: vi.fn(),
    get_dek: vi.fn(),
    issue_new_dek: vi.fn(),
    get_webhook_signature: vi.fn(),
    set_webhook_signature: vi.fn(),
  };
  const ctx = {
    keys,
    authType: "oauth_2",
    options: { authType: "oauth_2" },
    tenantId: "user",
  } as const;
  const plugins = developerReaders();
  for (const plugin of plugins) {
    const authorize = plugin.keyBuilder.bind(plugin);
    vi.spyOn(plugin, "keyBuilder").mockImplementation(
      async ({ tenantId }, source) => authorize({ ...ctx, tenantId }, source),
    );
  }
  const client = createCorsair({
    plugins,
    kek: "synthetic",
    multiTenancy: true,
  });
  return { request, keys, client, tenant: client.withTenant("user") };
}

it("selects only supplied developer readers and never falls back to unrelated credentials", () => {
  const env = {
    GITHUB_READER_CLIENT_ID: "example",
    GITHUB_READER_CLIENT_SECRET: "synthetic",
    GOOGLE_CLIENT_ID: "unrelated",
    GOOGLE_CLIENT_SECRET: "unrelated",
    VERCEL_TOKEN: "unrelated",
    VERCEL_READER_CLIENT_ID: "",
    VERCEL_READER_CLIENT_SECRET: "",
    VERCEL_READER_SLUG: "",
    RAILWAY_READER_CLIENT_ID: "",
    RAILWAY_READER_CLIENT_SECRET: "",
  };
  const selected = developerSetup(env, true);
  expect(selected.plugins.map((reader) => reader.id)).toEqual(["github"]);
  expect(selected.credentials).toEqual({
    github: { client_id: "example", client_secret: "synthetic" },
  });
  expect(developerSetup({}, false).plugins.map((reader) => reader.id)).toEqual([
    "github",
    "vercel",
    "railway",
  ]);
  expect(() => developerSetup({}, true)).toThrow("at least one");
  const vercel = {
    VERCEL_READER_CLIENT_ID: "v",
    VERCEL_READER_CLIENT_SECRET: "s",
  };
  for (const extra of [
    { RAILWAY_READER_CLIENT_SECRET: "partial" },
    { GITHUB_READER_CLIENT_ID: "  " },
    { VERCEL_READER_SLUG: "only-slug" },
    vercel,
    { ...vercel, VERCEL_READER_SLUG: "invalid/path" },
  ])
    expect(() => developerSetup({ ...env, ...extra }, true)).toThrow(
      "Incomplete",
    );
  expect(
    developerSetup(
      { ...vercel, VERCEL_READER_SLUG: "valid" },
      true,
    ).plugins.map((p) => p.id),
  ).toEqual(["vercel"]);
});

it("requires a configured single-segment Vercel integration slug", () => {
  for (const slug of [
    undefined,
    "",
    "-hedwigs",
    "a--b",
    "a/b",
    "a?x",
    "a".repeat(101),
  ]) {
    vi.stubEnv("VERCEL_READER_SLUG", slug);
    expect(vercelSlug()).toBeUndefined();
  }
  vi.stubEnv("VERCEL_READER_SLUG", "hedwigs-123");
  expect(vercelSlug()).toBe("hedwigs-123");
});

it("keeps organization and default tenants out of all three readers", async () => {
  const { request, keys, client } = fixture();
  for (const tenantId of ["default", "org:example"]) {
    const tenant = client.withTenant(tenantId);
    for (const { id } of developerReaders())
      await expect(tenant[id].api.items.list({})).rejects.toThrow(
        "Unsupported reader authorization",
      );
  }
  expect(keys.get_access_token).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

it("mints a fresh installation-scoped credential for each Vercel read without persisting it", async () => {
  const { request, tenant, keys } = fixture();
  const payload = { deployments: [] };
  for (const team of [installation.team_id, null]) {
    request
      .mockResolvedValueOnce(Response.json({ ...installation, team_id: team }))
      .mockResolvedValueOnce(Response.json(payload));
    expect(await runReadonly(() => tenant.vercel.api.items.list({}))).toEqual(
      payload,
    );
  }
  expect(request).toHaveBeenCalledTimes(4);
  const root = "https://api.vercel.com/v7/deployments?limit=6";
  expect(request.mock.calls[1]?.[0]).toBe(
    root + "&teamId=" + installation.team_id,
  );
  expect(request.mock.calls[3]?.[0]).toBe(root);
  for (const [, options] of request.mock.calls) {
    expect(options).toMatchObject({ cache: "no-store", redirect: "error" });
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  }
  expect(keys.set_access_token).not.toHaveBeenCalled();
  expect(keys.set_refresh_token).not.toHaveBeenCalled();
});

it("applies the requested Vercel state to the first page within the authorized team", async () => {
  const { request, tenant } = fixture();
  for (const state of deploymentStates) {
    const team = state === "CANCELED" ? null : installation.team_id;
    const payload = { deployments: [{ state }] };
    request
      .mockResolvedValueOnce(Response.json({ ...installation, team_id: team }))
      .mockResolvedValueOnce(Response.json(payload));
    expect(await tenant.vercel.api.items.list({ state })).toEqual(payload);
    expect(request.mock.calls.at(-1)?.[1]?.method).toBe("GET");
    expect(request.mock.calls.at(-1)?.[0]).toBe(
      "https://api.vercel.com/v7/deployments?limit=6" +
        (team ? "&teamId=" + team : "") +
        "&state=" + state,
    );
  }
  expect(request).toHaveBeenCalledTimes(2 * deploymentStates.length);
});

it("does not retry a rejected state filter without that filter", async () => {
  const { request, tenant } = fixture();
  request
    .mockResolvedValueOnce(Response.json(installation))
    .mockResolvedValueOnce(new Response("Invalid filter", { status: 400 }));
  await expect(tenant.vercel.api.items.list({ state: "ERROR" })).rejects.toThrow(
    "Could not verify reader results",
  );
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1]?.[0]).toMatch(/&state=ERROR$/);
});

it("never widens malformed or unsupported filters to an unfiltered list", async () => {
  const { request, tenant, keys } = fixture();
  const invalid: unknown[] = [
    { state: undefined },
    { state: "" },
    { state: "error" },
    { state: "FAILED" },
    { state: "ERROR,READY" },
    { state: ["ERROR"] },
    { state: "ERROR&teamId=team_Other" },
    { state: "READY", teamId: "team_Other" },
    { projectId: "other" },
  ];
  // Corsair runs the key builder before the list endpoint checks its input.
  for (const input of invalid) {
    request.mockResolvedValueOnce(Response.json(installation));
    // @ts-expect-error Test untyped caller input at the endpoint boundary.
    await expect(tenant.vercel.api.items.list(input)).rejects.toThrow(
      "Could not verify reader results",
    );
  }
  keys.get_expires_at.mockResolvedValue(String(Date.now() / 1000 + 3600));
  const filter = { state: "ERROR" } as const;
  for (const plugin of ["github", "railway"] as const)
    // @ts-expect-error State is only supported by Vercel.
    await expect(tenant[plugin].api.items.list(filter)).rejects.toThrow(
      "Could not verify reader results",
    );
  expect(request.mock.calls.map(([url]) => url)).toEqual(
    invalid.map(() => "https://api.vercel.com/v2/oauth/access_token"),
  );
});

it("refuses invalid Vercel installations and contradictory or expanded grants before reading deployments", async () => {
  const { request, tenant, keys } = fixture();
  const read = () => tenant.vercel.api.items.list({});
  keys.get_access_token.mockResolvedValueOnce("unbound");
  await expect(read()).rejects.toThrow("Could not authorize reader");
  expect(request).not.toHaveBeenCalled();
  const overrides = [
    { error: "access_denied" },
    { installation_id: "icfg_Other" },
    { team_id: "team_X&teamId=team_Y" },
    { team_id: undefined },
    { expires_in: 0 },
    { token_type: "Basic" },
    { access_token: "" },
    { scope: "read:project" },
    { scope: "read:deployment write:deployment" },
  ];
  for (const change of overrides) {
    request.mockResolvedValueOnce(
      Response.json({ ...installation, ...change }),
    );
    await expect(read()).rejects.toThrow("Could not authorize reader");
  }
  expect(request).toHaveBeenCalledTimes(overrides.length);
});

it("uses a non-expiring GitHub App token only when both expiry and refresh are absent", async () => {
  const { request, tenant, keys } = fixture();
  keys.get_access_token.mockResolvedValue("github-test");
  request.mockResolvedValueOnce(Response.json([]));
  expect(await tenant.github.api.items.list({})).toEqual([]);
  expect(request.mock.calls[0]?.[1]).toMatchObject({
    method: "GET",
    headers: {
      Authorization: "Bearer github-test",
      "X-GitHub-Api-Version": "2026-03-10",
    },
  });
  keys.get_expires_at.mockResolvedValue("1");
  await expect(tenant.github.api.items.list({})).rejects.toThrow(
    "Could not authorize reader",
  );
  expect(request).toHaveBeenCalledTimes(1);
});

it("uses HTTP Basic for a Railway refresh before the fixed project-name query", async () => {
  const { request, tenant, keys } = fixture();
  keys.get_access_token.mockResolvedValue("expired");
  keys.get_refresh_token.mockResolvedValue("synthetic-refresh");
  request
    .mockResolvedValueOnce(
      Response.json({ access_token: "renewed", expires_in: 3600 }),
    )
    .mockResolvedValueOnce(Response.json({ data: { externalWorkspaces: [] } }));
  await tenant.railway.api.items.list({});
  const refresh = new Request(...request.mock.calls[0]!);
  expect(refresh.url).toBe("https://backboard.railway.com/oauth/token");
  expect(refresh.headers.get("Authorization")).toBe(
    "Basic " + Buffer.from("example:synthetic").toString("base64"),
  );
  expect(Object.fromEntries(new URLSearchParams(await refresh.text()))).toEqual(
    {
      grant_type: "refresh_token",
      refresh_token: "synthetic-refresh",
    },
  );
  expect(request.mock.calls[1]?.[1]).toMatchObject({
    method: "POST",
    headers: { Authorization: "Bearer renewed" },
    body: JSON.stringify({
      query: "{ externalWorkspaces { projects { name } } }",
    }),
  });
});

it("does not expose malformed token response fragments or oversized pages", async () => {
  for (const response of [
    new Response('{"access_token": "sensitive"'),
    Response.json(["é".repeat(65536)]),
    new Response("sensitive", { status: 429 }),
  ])
    await expect(readPage(response)).rejects.toThrow(
      /^Could not verify provider response$/,
    );
});
