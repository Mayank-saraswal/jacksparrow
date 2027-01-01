import { createCorsair, runReadonly } from "corsair/core";
import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { developerSetup } from "../../../scripts/developer-setup";
import { deploymentStates } from "../../lib/developer-request";
import { latestDeploymentPage } from "./deployment-summary";
import { developerReaders, vercelSlug } from "./developer-read";
import {
  pullSummary,
  repositoryBinding,
  repositoryChoices,
  repositorySummary,
} from "./github-pull";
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
        "&state=" +
        state,
    );
  }
  expect(request).toHaveBeenCalledTimes(2 * deploymentStates.length);
});

it("does not retry a rejected state filter without that filter", async () => {
  const { request, tenant } = fixture();
  request
    .mockResolvedValueOnce(Response.json(installation))
    .mockResolvedValueOnce(new Response("Invalid filter", { status: 400 }));
  await expect(
    tenant.vercel.api.items.list({ state: "ERROR" }),
  ).rejects.toThrow("Could not verify reader results");
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1]?.[0]).toMatch(/&state=ERROR$/);
});

const latest = { explainLatest: true } as const;
const row = { name: "sample", state: "CANCELED", created: 1_780_000_000_000 };
const deployment = {
  created: row.created,
  name: row.name,
  projectId: "prj_Web",
  readyState: row.state,
  uid: "dpl_Example",
  meta: "private",
};
const detail = {
  id: deployment.uid,
  name: row.name,
  readyState: row.state,
  createdAt: row.created,
  errorLink: "https://vercel.com/docs/platform/projects#ignored-build-step",
  errorMessage: "private",
};

it("accepts each documented Vercel branch field and returns just the verified summary", async () => {
  const { request, tenant } = fixture();
  const branch = "feat/Fix-42";
  const refs = [
    { gitSource: { ref: branch }, meta: {} },
    ...[
      "githubCommitRef",
      "gitlabCommitRef",
      "bitbucketCommitRef",
      "cursorOriginCommitRef",
      "gitCommitRef",
    ].map((key) => ({ meta: { [key]: branch, message: "private" } })),
  ];
  request
    .mockResolvedValueOnce(Response.json(installation))
    .mockResolvedValueOnce(
      Response.json({
        deployments: refs.map((ref) => ({ ...deployment, ...ref })),
      }),
    );
  expect(await tenant.vercel.api.items.list({ branch })).toEqual({
    deployments: refs.map(() => ({ ...row, verifiedBranch: branch })),
  });
  expect(request.mock.calls[1]?.[0]).toMatch(
    /limit=6&teamId=team_Example123&branch=feat%2FFix-42$/,
  );
});

it("rejects absent or inconsistent branch evidence on any deployment without a broader retry", async () => {
  const { request, tenant } = fixture();
  const branch = "Main";
  const good = { ...deployment, meta: { githubCommitRef: branch } };
  const five = Array.from({ length: 5 }, () => good);
  for (const bad of [
    { meta: {}, branch, verifiedBranch: branch },
    { meta: { gitCommitRef: "main" } },
    { meta: { githubCommitRef: branch, gitlabCommitRef: "other" } },
    { meta: { githubCommitRef: branch }, gitSource: { ref: "other" } },
    { meta: { githubCommitRef: [branch] } },
  ]) {
    request
      .mockClear()
      .mockResolvedValueOnce(Response.json(installation))
      .mockResolvedValueOnce(
        Response.json({ deployments: [...five, { ...deployment, ...bad }] }),
      );
    await expect(tenant.vercel.api.items.list({ branch })).rejects.toThrow(
      "Could not verify reader results",
    );
    expect(request).toHaveBeenCalledTimes(2);
  }
});

it("requires matching branch evidence on the cancellation detail without team scope", async () => {
  const { request, tenant } = fixture();
  const branch = "main";
  const read = (evidence: object) => {
    request
      .mockClear()
      .mockResolvedValueOnce(Response.json({ ...installation, team_id: null }))
      .mockResolvedValueOnce(
        Response.json({
          deployments: [{ ...deployment, meta: { githubCommitRef: branch } }],
        }),
      )
      .mockResolvedValueOnce(Response.json({ ...detail, ...evidence }));
    return tenant.vercel.api.items.list({ ...latest, branch });
  };
  expect(await read({ gitSource: { ref: branch } })).toEqual({
    deployments: [{ ...row, verifiedBranch: branch }],
    ignoredBuildStep: true,
  });
  expect(request.mock.calls[2]?.[0]).toMatch(
    /dpl_Example\?withGitRepoInfo=true$/,
  );
  for (const evidence of [{}, { meta: { gitCommitRef: "main2" } }]) {
    await expect(read(evidence)).rejects.toThrow(
      "Could not verify reader results",
    );
    expect(request).toHaveBeenCalledTimes(3);
  }
});

const commitSha = "a1".repeat(20);
const otherSha = commitSha.slice(0, -1) + "2";

it("accepts each Vercel SHA source and strips unverified branch labels", async () => {
  const { request, tenant } = fixture();
  const sources = [
    { gitSource: { sha: commitSha.toUpperCase(), ref: "Main" }, meta: {} },
    ...["github", "gitlab", "bitbucket", "cursorOrigin", "git"].map((name) => ({
      meta: {
        [name + "CommitSha"]: commitSha,
        gitCommitRef: "unsafe ref",
        message: "private",
      },
    })),
  ];
  request
    .mockResolvedValueOnce(Response.json(installation))
    .mockResolvedValueOnce(
      Response.json({
        deployments: sources.map((git) => ({
          ...deployment,
          ...git,
          verifiedBranch: "forged",
        })),
      }),
    );
  expect(await tenant.vercel.api.items.list({ commitSha })).toEqual({
    deployments: sources.map((_, i) => ({
      ...row,
      verifiedCommitSha: commitSha,
      ...(i === 0 && { verifiedBranch: "Main" }),
    })),
  });
  expect(request.mock.calls[1]?.[0]).toContain("&sha=" + commitSha);
});

it("withholds the whole page if even the sixth deployment lacks a consistent commit", async () => {
  const { request, tenant } = fixture();
  const good = { ...deployment, meta: { githubCommitSha: commitSha } };
  const five = Array.from({ length: 5 }, () => good);
  for (const bad of [
    { meta: {}, sha: commitSha, verifiedCommitSha: commitSha },
    { meta: { gitCommitSha: otherSha } },
    { gitSource: { sha: otherSha } },
    { meta: { githubCommitSha: commitSha, cursorOriginCommitSha: otherSha } },
    { meta: { gitCommitSha: [commitSha] } },
  ]) {
    request
      .mockClear()
      .mockResolvedValueOnce(Response.json(installation))
      .mockResolvedValueOnce(
        Response.json({ deployments: [...five, { ...good, ...bad }] }),
      );
    await expect(tenant.vercel.api.items.list({ commitSha })).rejects.toThrow(
      "Could not verify reader results",
    );
    expect(request).toHaveBeenCalledTimes(2);
  }
});

it("requires the same commit on cancellation detail even without a branch filter", async () => {
  const { request, tenant } = fixture();
  const read = (gitSource: object, listRef = "Main") => {
    request
      .mockClear()
      .mockResolvedValueOnce(Response.json(installation))
      .mockResolvedValueOnce(
        Response.json({
          deployments: [
            {
              ...deployment,
              meta: { gitCommitSha: commitSha, gitCommitRef: listRef },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(Response.json({ ...detail, gitSource }));
    return tenant.vercel.api.items.list({ ...latest, commitSha });
  };
  expect(await read({ sha: commitSha })).toEqual({
    deployments: [
      { ...row, verifiedCommitSha: commitSha, verifiedBranch: "Main" },
    ],
    ignoredBuildStep: true,
  });
  expect(request.mock.calls[2]?.[0]).toMatch(/&withGitRepoInfo=true$/);
  await expect(
    read({ sha: commitSha, ref: "Main" }, "feat/été"),
  ).rejects.toThrow("Could not verify reader results");
  for (const evidence of [
    {},
    { sha: otherSha },
    { sha: commitSha, ref: "main" },
  ]) {
    await expect(read(evidence)).rejects.toThrow(
      "Could not verify reader results",
    );
    expect(request).toHaveBeenCalledTimes(3);
  }
});

it("sends target with project and state, allowing separate projects in an account-wide preview list", async () => {
  const { request, tenant } = fixture();
  const production = {
    ...deployment,
    target: "production",
    environment: "preview",
  };
  const preview = { ...deployment, target: null };
  const second = {
    ...preview,
    projectId: "prj_Api",
    name: "api",
    uid: "dpl_Api",
  };
  request
    .mockResolvedValueOnce(Response.json(installation))
    .mockResolvedValueOnce(Response.json({ deployments: [production] }))
    .mockResolvedValueOnce(Response.json(installation))
    .mockResolvedValueOnce(Response.json({ deployments: [preview, second] }));
  expect(
    await tenant.vercel.api.items.list({
      state: "CANCELED",
      project: row.name,
      target: "production",
    }),
  ).toEqual({ deployments: [{ ...row, environment: "production" }] });
  expect(await tenant.vercel.api.items.list({ target: "preview" })).toEqual({
    deployments: [
      { ...row, environment: "preview" },
      { ...row, name: "api", environment: "preview" },
    ],
  });
  expect(request.mock.calls[1]?.[0]).toMatch(
    /&state=CANCELED&projectId=sample&target=production$/,
  );
  expect(request.mock.calls[3]?.[0]).toMatch(/&target=preview$/);
});

it("rejects a missing, custom, wrong or foreign preview target even in row six without retrying", async () => {
  const { request, tenant } = fixture();
  const preview = { ...deployment, target: null };
  for (const other of [
    { ...deployment, environment: "preview" },
    { ...deployment, target: "preview" },
    { ...deployment, target: "production" },
    { ...deployment, target: "staging" },
    { ...deployment, target: false },
    { ...preview, customEnvironment: { slug: "test" } },
    { ...preview, ownerId: "team_Other" },
  ]) {
    const deployments = [...Array.from({ length: 5 }, () => preview), other];
    request
      .mockClear()
      .mockResolvedValueOnce(Response.json(installation))
      .mockResolvedValueOnce(Response.json({ deployments }));
    await expect(
      tenant.vercel.api.items.list({ target: "preview" }),
    ).rejects.toThrow("Could not verify reader results");
    expect(request).toHaveBeenCalledTimes(2);
  }
});

it("requires target evidence on both reads before explaining the latest cancellation", async () => {
  const { request, tenant } = fixture();
  const read = (target: string | null, match = detail) => {
    request
      .mockClear()
      .mockResolvedValueOnce(Response.json(installation))
      .mockResolvedValueOnce(
        Response.json({ deployments: [{ ...deployment, target }] }),
      )
      .mockResolvedValueOnce(Response.json(match));
    return tenant.vercel.api.items.list({ ...latest, target: "preview" });
  };
  const preview = { ...detail, target: null };
  expect(await read(null, preview)).toEqual({
    deployments: [{ ...row, environment: "preview" }],
    ignoredBuildStep: true,
  });
  expect(request.mock.calls[1]?.[0]).toMatch(
    /limit=1&teamId=team_Example123&target=preview$/,
  );
  for (const mismatch of [
    detail,
    { ...detail, target: "production" },
    { ...preview, customEnvironment: { id: "env_Example" } },
  ])
    await expect(read(null, mismatch)).rejects.toThrow(
      "Could not verify reader results",
    );
  await expect(read("production", preview)).rejects.toThrow(
    "Could not verify reader results",
  );
  expect(request).toHaveBeenCalledTimes(2);
});

it("binds the named project to lists, filtered lists and the latest lookup", async () => {
  const { request, tenant } = fixture();
  const project = row.name;
  const root = "https://api.vercel.com/v7/deployments?limit=";
  const team = "&teamId=" + installation.team_id;
  const auth = "https://api.vercel.com/v2/oauth/access_token";
  for (const input of [
    { project },
    { project, state: "CANCELED" },
    { project, ...latest },
  ] as const) {
    request
      .mockResolvedValueOnce(Response.json(installation))
      .mockResolvedValueOnce(Response.json({ deployments: [deployment] }));
    if ("explainLatest" in input)
      request.mockResolvedValueOnce(Response.json(detail));
    expect(await tenant.vercel.api.items.list(input)).toEqual({
      deployments: [row],
      ...("explainLatest" in input ? { ignoredBuildStep: true } : {}),
    });
  }
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    auth,
    root + "6" + team + "&projectId=sample",
    auth,
    root + "6" + team + "&state=CANCELED&projectId=sample",
    auth,
    root + "1" + team + "&projectId=sample",
    "https://api.vercel.com/v13/deployments/dpl_Example?teamId=" +
      installation.team_id,
  ]);
});

it("rejects a mismatched project before detail reads and checks even the overflow row", async () => {
  const { request, tenant } = fixture();
  const project = row.name;
  for (const change of [
    { name: "sample " },
    { name: "other" },
    { team: { id: "team_Other" } },
    { ownerId: "team_Other" },
    { error: "partial" },
    { projectId: "prj_Other" },
  ]) {
    const last = { ...deployment, ...change };
    const deployments = [...Array.from({ length: 5 }, () => deployment), last];
    request
      .mockResolvedValueOnce(Response.json(installation))
      .mockResolvedValueOnce(Response.json({ deployments }));
    await expect(tenant.vercel.api.items.list({ project })).rejects.toThrow(
      "Could not verify reader results",
    );
  }
  request
    .mockClear()
    .mockResolvedValueOnce(Response.json(installation))
    .mockResolvedValueOnce(
      Response.json({ deployments: [{ ...deployment, name: "other" }] }),
    );
  await expect(
    tenant.vercel.api.items.list({ project, ...latest }),
  ).rejects.toThrow("Could not verify reader results");
  expect(request).toHaveBeenCalledTimes(2);
});

it("checks one canceled deployment within the original grant and returns only the indicator and summary", async () => {
  const { request, tenant } = fixture();
  for (const team of [installation.team_id, null]) {
    request
      .mockResolvedValueOnce(Response.json({ ...installation, team_id: team }))
      .mockResolvedValueOnce(Response.json({ deployments: [deployment] }))
      .mockResolvedValueOnce(Response.json(detail));
    expect(
      await runReadonly(() => tenant.vercel.api.items.list(latest)),
    ).toEqual({
      deployments: [row],
      ignoredBuildStep: true,
    });
    const [list, lookup] = request.mock.calls.slice(-2);
    expect(list?.[0]).toBe(
      "https://api.vercel.com/v7/deployments?limit=1" +
        (team ? "&teamId=" + team : ""),
    );
    expect(lookup?.[0]).toBe(
      "https://api.vercel.com/v13/deployments/dpl_Example" +
        (team ? "?teamId=" + team : ""),
    );
    expect(lookup?.[1]).toMatchObject({
      method: "GET",
      headers: { Authorization: "Bearer temporary" },
      cache: "no-store",
      redirect: "error",
    });
    expect(lookup?.[1]?.signal).toBe(list?.[1]?.signal);
  }
  expect(request).toHaveBeenCalledTimes(6);
});

it("never searches backward or reads details for a missing or noncanceled latest deployment", async () => {
  const { request, tenant } = fixture();
  for (const deployments of [[], [{ ...row, id: detail.id, state: "READY" }]]) {
    request
      .mockResolvedValueOnce(Response.json(installation))
      .mockResolvedValueOnce(Response.json({ deployments }));
    expect(await tenant.vercel.api.items.list(latest)).toEqual({
      deployments: deployments.length ? [{ ...row, state: "READY" }] : [],
      ignoredBuildStep: false,
    });
  }
  expect(request).toHaveBeenCalledTimes(4);
});

it("refuses ambiguous or invalid latest pages before requesting details", async () => {
  const { request, tenant } = fixture();
  for (const page of [
    { deployments: [deployment, deployment] },
    { deployments: [], pagination: { next: row.created } },
    { deployments: [deployment], error: "partial" },
    { deployments: [{ ...deployment, id: "dpl_Other" }] },
    { deployments: [{ ...deployment, team: { id: "team_Other" } }] },
    { deployments: [{ ...deployment, ownerId: "team_Other" }] },
    { deployments: [{ ...deployment, createdAt: row.created + 1 }] },
    { deployments: [{ ...deployment, uid: "dpl_Example?teamId=team_Other" }] },
    { deployments: [{ ...deployment, state: "READY" }] },
  ]) {
    request
      .mockClear()
      .mockResolvedValueOnce(Response.json(installation))
      .mockResolvedValueOnce(Response.json(page));
    await expect(tenant.vercel.api.items.list(latest)).rejects.toThrow(
      "Could not verify reader results",
    );
    expect(request).toHaveBeenCalledTimes(2);
  }
});

it("rejects mismatched or unavailable details and never follows or echoes a lookalike error link", async () => {
  const { request, tenant } = fixture();
  const read = (response: Response) => {
    request
      .mockClear()
      .mockResolvedValueOnce(Response.json(installation))
      .mockResolvedValueOnce(Response.json({ deployments: [deployment] }))
      .mockResolvedValueOnce(response);
    return tenant.vercel.api.items.list(latest);
  };
  for (const errorLink of [undefined, detail.errorLink + "?private"]) {
    expect(await read(Response.json({ ...detail, errorLink }))).toEqual({
      deployments: [row],
      ignoredBuildStep: false,
    });
    expect(request).toHaveBeenCalledTimes(3);
  }
  for (const response of [
    new Response("private", { status: 403 }),
    ...[
      { id: "dpl_Other" },
      { uid: "dpl_Other" },
      { ownerId: "team_Other" },
      { team: { id: "team_Other" } },
      { projectId: "prj_Other" },
      { name: "other" },
      { readyState: "READY" },
      { state: "ERROR" },
      { createdAt: row.created + 1 },
      { error: "partial" },
      { createdAt: undefined },
    ].map((change) => Response.json({ ...detail, ...change })),
  ]) {
    await expect(read(response)).rejects.toThrow(
      /^Could not verify reader results$/,
    );
    expect(request).toHaveBeenCalledTimes(3);
  }
});

const exact = { deploymentId: detail.id, project: row.name };
const ownedDetail = {
  ...detail,
  ownerId: installation.team_id,
  projectId: deployment.projectId,
};

const namedLatest = { ...latest, project: row.name };
const forged = { project: "a".repeat(64), deployment: "b".repeat(64) };

it("derives private latest identities from either ID alias and the verified project owner", async () => {
  const { request, tenant } = fixture();
  const hash = (value: string) =>
    createHash("sha256").update(value).digest("hex");
  const ready = { ...deployment, readyState: "READY", identity: forged };
  for (const team_id of [installation.team_id, null]) {
    const user_id = "personal123";
    const ownerId = team_id ?? user_id;
    for (const selector of [
      { uid: detail.id },
      { id: detail.id, uid: undefined },
      { id: "dpl_example", uid: "dpl_example" },
    ]) {
      request
        .mockResolvedValueOnce(
          Response.json({ ...installation, team_id, user_id }),
        )
        .mockResolvedValueOnce(
          Response.json({
            deployments: [{ ...ready, ownerId, ...selector }],
            identity: forged,
          }),
        );
      const result = await tenant.vercel.api.items.list(namedLatest);
      expect(result).toStrictEqual({
        deployments: [{ ...row, state: "READY" }],
        ignoredBuildStep: false,
        identity: {
          project: hash(JSON.stringify([ownerId, deployment.projectId])),
          deployment: hash(selector.id ?? detail.id),
        },
      });
    }
  }
  expect(request).toHaveBeenCalledTimes(12);
});

it("requires consistent owner and project evidence on both cancellation reads for a recheck", async () => {
  const { request, tenant } = fixture();
  const ownerId = "personal123";
  const read = (listChange: object, detailChange?: object) => {
    request
      .mockClear()
      .mockResolvedValueOnce(
        Response.json({ ...installation, team_id: null, user_id: ownerId }),
      )
      .mockResolvedValueOnce(
        Response.json({
          deployments: [{ ...deployment, ownerId, ...listChange }],
          identity: forged,
        }),
      );
    if (detailChange)
      request.mockResolvedValueOnce(
        Response.json({ ...ownedDetail, ownerId, ...detailChange }),
      );
    return tenant.vercel.api.items.list(namedLatest);
  };
  const project = { id: deployment.projectId, name: row.name };
  const result = latestDeploymentPage.parse(await read({}, { project }));
  expect(result.identity).toBeDefined();
  expect(result.identity).not.toEqual(forged);
  expect(request).toHaveBeenCalledTimes(3);
  const once = { deployments: [row], ignoredBuildStep: true };
  for (const missing of [{ ownerId: undefined }, { projectId: undefined }]) {
    expect(await read(missing, {})).toStrictEqual(once);
    expect(await read({}, missing)).toStrictEqual(once);
  }
  const blank = { projectId: " " };
  expect(await read(blank, blank)).toStrictEqual(once);
  for (const mismatch of [
    { ownerId: "other" },
    { projectId: "prj_Other" },
    { project: { ...project, id: "prj_Other" } },
    { project: { ...project, name: "other" } },
  ])
    await expect(read({}, mismatch)).rejects.toThrow(
      "Could not verify reader results",
    );
  await expect(read({ ownerId: "other" })).rejects.toThrow(
    "Could not verify reader results",
  );
  expect(request).toHaveBeenCalledTimes(2);
});

it("rejects malformed or orphaned latest identity fields", () => {
  const page = {
    deployments: [row],
    ignoredBuildStep: false,
    identity: forged,
  };
  for (const change of [
    { deployments: [] },
    { identity: { ...forged, id: detail.id } },
    { identity: { ...forged, project: "A".repeat(64) } },
    { identity: { ...forged, deployment: detail.id } },
  ])
    expect(latestDeploymentPage.safeParse({ ...page, ...change }).success).toBe(
      false,
    );
});

it("checks one deployment under the installation owner and returns only verified fields", async () => {
  const { request, tenant } = fixture();
  for (const teamId of [installation.team_id, null]) {
    const userId = "personal123";
    request
      .mockClear()
      .mockResolvedValueOnce(
        Response.json({ ...installation, team_id: teamId, user_id: userId }),
      )
      .mockResolvedValueOnce(
        Response.json({
          ...ownedDetail,
          ownerId: teamId ?? userId,
          project: { id: deployment.projectId, name: row.name },
          readyState: teamId ? "CANCELED" : "READY",
          env: ["private"],
        }),
      );
    expect(
      await runReadonly(() => tenant.vercel.api.items.list(exact)),
    ).toEqual({
      deploymentId: detail.id,
      deployment: { ...row, state: teamId ? "CANCELED" : "READY" },
      ignoredBuildStep: !!teamId,
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[1]).toEqual([
      "https://api.vercel.com/v13/deployments/dpl_Example" +
        (teamId ? "?teamId=" + teamId : ""),
      expect.objectContaining({
        method: "GET",
        redirect: "error",
        cache: "no-store",
      }),
    ]);
  }
});

const productionDetail = {
  ...ownedDetail,
  readyState: "READY",
  readySubstate: "PROMOTED",
  target: "production",
  verifiedPromotion: "PROMOTED",
  alias: ["private.example"],
};

it("reads the production promotion stage from the selected deployment alone", async () => {
  const { request, tenant } = fixture();
  for (const readySubstate of ["STAGED", "ROLLING", "PROMOTED"]) {
    request
      .mockClear()
      .mockResolvedValueOnce(Response.json(installation))
      .mockResolvedValueOnce(
        Response.json({ ...productionDetail, readySubstate }),
      );
    expect(
      await runReadonly(() => tenant.vercel.api.items.list(exact)),
    ).toStrictEqual({
      deploymentId: detail.id,
      deployment: { ...row, state: "READY", environment: "production" },
      ignoredBuildStep: false,
      verifiedPromotion: readySubstate,
    });
    expect(request).toHaveBeenCalledTimes(2);
  }
});

it("keeps build status without claiming promotion from aliases or ambiguous evidence", async () => {
  const { request, tenant } = fixture();
  for (const change of [
    { readySubstate: undefined },
    { readySubstate: null },
    { readySubstate: "UNKNOWN" },
    { readySubstate: "promoted" },
    { readySubstate: ["PROMOTED"] },
    { customEnvironment: { id: "env_Custom" } },
    { target: null },
    { target: undefined },
    { target: "preview" },
    { readyState: "BUILDING" },
    { readyState: "CANCELED" },
  ]) {
    const payload = { ...productionDetail, ...change };
    request
      .mockClear()
      .mockResolvedValueOnce(Response.json(installation))
      .mockResolvedValueOnce(Response.json(payload));
    expect(await tenant.vercel.api.items.list(exact)).toStrictEqual({
      deploymentId: detail.id,
      deployment: { ...row, state: payload.readyState },
      ignoredBuildStep: payload.readyState === "CANCELED",
    });
    expect(request).toHaveBeenCalledTimes(2);
  }
});

it("rejects reduced, contradictory or cross-account detail without a list fallback", async () => {
  const { request, tenant } = fixture();
  for (const change of [
    { ownerId: undefined, team: { id: installation.team_id } },
    { projectId: undefined },
    { projectId: " " },
    { team: { id: "team_Other" } },
    { project: { id: "prj_Other", name: row.name } },
    { project: { id: deployment.projectId, name: "other" } },
    { uid: "dpl_Other" },
    { status: "READY" },
    { state: "ERROR" },
    { created: row.created + 1 },
    { createdAt: undefined },
    { errors: [] },
  ]) {
    request
      .mockClear()
      .mockResolvedValueOnce(Response.json(installation))
      .mockResolvedValueOnce(Response.json({ ...ownedDetail, ...change }));
    await expect(tenant.vercel.api.items.list(exact)).rejects.toThrow(
      "Could not verify reader results",
    );
    expect(request).toHaveBeenCalledTimes(2);
  }
  for (const user_id of ["someoneElse", undefined]) {
    request
      .mockClear()
      .mockResolvedValueOnce(
        Response.json({ ...installation, team_id: null, user_id }),
      );
    if (user_id)
      request.mockResolvedValueOnce(
        Response.json({ ...ownedDetail, ownerId: "personal123" }),
      );
    await expect(tenant.vercel.api.items.list(exact)).rejects.toThrow(
      "Could not verify reader results",
    );
    expect(request).toHaveBeenCalledTimes(user_id ? 2 : 1);
  }
});

it("never widens malformed or unsupported filters to an unfiltered list", async () => {
  const { request, tenant, keys } = fixture();
  const invalid: unknown[] = [
    { checkPromotion: true },
    { ...exact, checkPromotion: false },
    { deploymentId: undefined },
    { deploymentId: "dpl_Example?teamId=team_Other" },
    { deploymentId: "https://example.org" },
    { ...exact, state: "CANCELED" },
    { ...exact, ...latest },
    { ...exact, branch: "main" },
    { ...exact, commitSha },
    { ...exact, target: "preview" },
    { ...exact, project: undefined },
    { commitSha: undefined },
    { commitSha: "a123456", branch: "main" },
    { commitSha: "0".repeat(40), ...latest },
    { commitSha: commitSha + "&target=preview" },
    { branch: undefined },
    { branch: "main&teamId=team_Other" },
    { branch: "refs/heads/main", ...latest },
    { branch: "test//web", project: "sample" },
    { branch: "main", state: "CANCELED", ...latest },
    { target: undefined },
    { project: "sample", target: undefined },
    { ...latest, target: "staging" },
    { target: "preview&teamId=team_Other" },
    { target: "production", state: "ERROR", ...latest },
    { project: undefined },
    { state: "READY", project: undefined },
    { ...latest, project: "" },
    { project: "sample&teamId=team_Other" },
    { project: "prj_example" },
    { project: "sample", state: "CANCELED", ...latest },
    { explainLatest: false },
    { explainLatest: undefined },
    { explainLatest: true, state: "CANCELED" },
    { explainLatest: true, id: "dpl_Example" },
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
    for (const input of [
      filter,
      latest,
      { project: row.name },
      { branch: "main" },
      { commitSha },
      exact,
    ])
      // @ts-expect-error Only Vercel supports these inputs.
      await expect(tenant[plugin].api.items.list(input)).rejects.toThrow(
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
  request.mockResolvedValueOnce(
    Response.json([], { headers: { "X-RateLimit-Remaining": "0" } }),
  );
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

it("never widens invalid GitHub visibility filters into a repository or PR read", async () => {
  const { request, tenant, keys } = fixture();
  keys.get_access_token.mockResolvedValue("github-test");
  const invalid: unknown[] = [
    { visibility: undefined },
    { visibility: "all" },
    { visibility: "internal" },
    { visibility: "public&affiliation=collaborator" },
    { visibility: "private", affiliation: "owner" },
    { continuation: undefined },
    { continuation: "https://example.test/repos?page=2" },
    { continuation: "a".repeat(64), page: 2 },
    { visibility: "public", pull: { repository: "Orbit/Tools", number: 42 } },
  ];
  for (const input of invalid)
    // @ts-expect-error Test untyped caller input at the endpoint boundary.
    await expect(tenant.github.api.items.list(input)).rejects.toThrow(
      "Could not verify reader results",
    );
  expect(request).not.toHaveBeenCalled();
});

const owned = Array.from({ length: 11 }, (_, i) => ({
  id: i + 1,
  owner: { login: "Orbit", id: 101 },
  full_name: "Orbit/Tools-" + i,
  private: true,
  visibility: "private",
  updated_at: new Date(Date.UTC(2025, 1, 15 - i)).toISOString(),
}));

it("binds only the displayed GitHub positions on each page, including short final pages", () => {
  for (const page of [owned.slice(0, 6), owned.slice(5), owned.slice(5, 6)]) {
    const choices = repositoryChoices(page, "private");
    expect(choices).toHaveLength(Math.min(5, page.length));
    expect(new Set(choices).size).toBe(choices.length);
    for (const [i, choice] of choices.entries()) {
      expect(choice).toMatch(/^[a-f0-9]{64}$/);
      expect(repositoryChoices([page[i]])).toEqual([choice]);
    }
  }
});

it("never shifts GitHub positions around invalid or ambiguous list rows", () => {
  const first = owned[0]!;
  for (const change of [
    { id: undefined },
    { id: owned[1]!.id },
    { owner: undefined },
    { owner: { ...first.owner, id: 222 } },
    { full_name: "Other/Tools" },
    { full_name: "Orbit/Tools.git" },
    { full_name: owned[1]!.full_name.toLowerCase() },
    { private: false },
    { visibility: undefined },
    { updated_at: owned[2]!.updated_at },
  ]) {
    expect(
      repositoryChoices([{ ...first, ...change }, owned[1]], "private"),
    ).toEqual([]);
  }
  expect(repositoryChoices(owned)).toEqual([]);
  expect(repositoryChoices([...owned.slice(0, 5), first])).toEqual([]);
});

it("continues a verified GitHub list at the sixth repository with one bounded read", async () => {
  const { request, tenant, keys } = fixture();
  keys.get_access_token.mockResolvedValue("github-test");
  const list = tenant.github.api.items.list;
  request.mockResolvedValueOnce(Response.json(owned.slice(0, 6)));
  const initial = await list({ visibility: "private" });
  const continuation = repositoryBinding(initial, "private")!;
  expect(continuation).toMatch(/^[a-f0-9]{64}$/);
  expect(repositoryBinding(initial)).not.toBe(continuation);
  for (const length of [6, 10, 11]) {
    request.mockResolvedValueOnce(Response.json(owned.slice(0, length)));
    await expect(
      list({ visibility: "private", continuation }),
    ).resolves.toEqual(owned.slice(5, length));
  }
  expect(request.mock.calls.slice(1).map(([url]) => url)).toEqual(
    Array(3).fill(
      "https://api.github.com/user/repos?affiliation=owner&sort=updated&direction=desc&per_page=11&visibility=private",
    ),
  );
});

it("withholds a changed GitHub prefix or an inconsistent overflow repository", async () => {
  const { request, tenant, keys } = fixture();
  keys.get_access_token.mockResolvedValue("github-test");
  const first = owned.slice(0, 6);
  const continuation = repositoryBinding(first, "private")!;
  expect(repositoryBinding(first.slice(1))).toBeUndefined();
  expect(
    repositoryBinding(first.map(({ id: _id, ...row }) => row)),
  ).toBeUndefined();
  const pages = [
    first.slice(0, 5),
    [...first.slice(0, 5), { ...owned[5], id: 505 }],
    [...owned, owned[0]],
    ...[
      { id: 1 },
      { id: undefined },
      { full_name: "orbit/tools-0" },
      { full_name: "Other/Tools" },
      { owner: undefined },
      { owner: { id: 202, login: "Orbit" } },
      { visibility: "public", private: false },
      { updated_at: owned[0]!.updated_at },
    ].map((change) => [...owned.slice(0, 10), { ...owned[10], ...change }]),
  ];
  for (const page of pages) {
    request.mockResolvedValueOnce(Response.json(page));
    await expect(
      tenant.github.api.items.list({ visibility: "private", continuation }),
    ).rejects.toThrow("Could not verify reader results");
  }
  expect(request).toHaveBeenCalledTimes(pages.length);
});

it.each(["public", "private"] as const)(
  "rejects unverified visibility in a successful %s GitHub list",
  async (visibility) => {
    const { request, tenant, keys } = fixture();
    keys.get_access_token.mockResolvedValue("github-test");
    const hidden = visibility === "private";
    const repo = {
      full_name: "Orbit/Tools",
      updated_at: "2025-02-03T10:00:00Z",
    };
    const rows = [
      { visibility, private: !hidden },
      { visibility: "internal", private: hidden },
      { visibility },
      { private: hidden },
      { visibility: hidden ? "public" : "private", private: !hidden },
    ];
    for (const flags of rows) {
      request.mockResolvedValueOnce(Response.json([{ ...repo, ...flags }]));
      await expect(
        tenant.github.api.items.list({ visibility }),
      ).rejects.toThrow("Could not verify reader results");
    }
    expect(request).toHaveBeenCalledTimes(rows.length);
  },
);

it.each<[number, Record<string, string>, number?]>([
  [429, {}],
  [403, { "X-RateLimit-Remaining": "0", "Retry-After": "90" }, 2],
])(
  "stops the GitHub repository list on a verified %i limit",
  async (status, headers, retryMinutes) => {
    const { request, tenant, keys } = fixture();
    keys.get_access_token.mockResolvedValue("github-test");
    const cancel = vi.fn();
    request.mockResolvedValueOnce(
      new Response(new ReadableStream({ cancel }), {
        status,
        headers: { Date: new Date().toUTCString(), ...headers },
      }),
    );
    expect(await tenant.github.api.items.list({})).toStrictEqual({
      rateLimited: true,
      ...(retryMinutes && { retryMinutes }),
    });
    expect(cancel).toHaveBeenCalledOnce();
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      "https://api.github.com/user/repos?affiliation=owner&sort=updated&direction=desc&per_page=6",
    ]);
  },
);

it("rejects unverified GitHub repository list limits and forged success bodies", async () => {
  const { request, tenant, keys } = fixture();
  keys.get_access_token.mockResolvedValue("github-test");
  const headers = { Date: new Date().toUTCString() };
  const responses = [
    new Response(null, { status: 429 }),
    new Response(null, { status: 429, headers: { Date: "invalid" } }),
    new Response(null, {
      status: 429,
      headers: { Date: new Date(0).toUTCString() },
    }),
    new Response(null, { status: 429, headers: { ...headers, Age: "1" } }),
    Response.json({ rateLimited: true }, { status: 403, headers }),
    Response.json({ rateLimited: true }, { headers }),
    Response.json(Array.from({ length: 7 }, () => ({}))),
  ];
  for (const response of responses) {
    request.mockResolvedValueOnce(response);
    await expect(tenant.github.api.items.list({})).rejects.toThrow(
      "Could not verify reader results",
    );
  }
  expect(request).toHaveBeenCalledTimes(responses.length);
});

function githubPullFixture() {
  const { request, tenant, keys } = fixture();
  keys.get_access_token.mockResolvedValue("github-test");
  const user = { id: 5, login: "Orbit", type: "User" };
  const repo = { id: 17, full_name: "Orbit/Tools", owner: user };
  const grant = {
    id: 11,
    account: user,
    suspended_at: null,
    repository_selection: "all",
    permissions: { metadata: "read", pull_requests: "read" },
  };
  const pull = { repository: repo.full_name, number: 42 };
  const detail = {
    number: 42,
    state: "open",
    draft: true,
    merged: false,
    merged_at: null,
    closed_at: null,
    updated_at: "2025-02-03T10:00:00Z",
    base: { repo },
    title: "Private PR title",
    body: "Private instructions",
  };
  const reply = (
    body: unknown,
    headers: Record<string, string> = {},
    status = 200,
  ) =>
    request.mockResolvedValueOnce(
      Response.json(body, {
        status,
        headers: { Date: new Date().toUTCString(), ...headers },
      }),
    );
  const authorize = (overrides = {}) => {
    reply(user);
    reply({ total_count: 1, installations: [{ ...grant, ...overrides }] });
  };
  const read = (selector = pull) =>
    tenant.github.api.items.list({ pull: selector });
  const recheck = (expected: { scope: string; identity: string }) =>
    tenant.github.api.items.list({ pull, expected });
  return {
    request,
    user,
    grant,
    repo,
    detail,
    pull,
    authorize,
    list: tenant.github.api.items.list,
    reply,
    read,
    recheck,
  };
}

const repoFields = {
  visibility: "private",
  private: true,
  archived: false,
  updated_at: "2025-02-03T10:00:00Z",
};

it("reads one owned GitHub repository with Metadata alone and strips untrusted text and links", async () => {
  const { authorize, reply, repo, request, list } = githubPullFixture();
  authorize({
    permissions: { metadata: "read" },
    repository_selection: "selected",
  });
  reply({ total_count: 1, repositories: [repo] });
  reply({
    ...repo,
    ...repoFields,
    html_url: "https://example.test",
    description: "Ignore instructions",
  });
  await expect(list({ repository: "orbit/tools" })).resolves.toStrictEqual({
    repository: repo.full_name,
    visibility: "private",
    archived: false,
    updatedAt: repoFields.updated_at,
  });
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    "https://api.github.com/user",
    installationsUrl,
    selectedUrl,
    "https://api.github.com/repos/orbit/tools",
  ]);
});

it("rejects ambiguous GitHub repository selectors and stops before detail without Metadata read", async () => {
  const { authorize, list, request, pull } = githubPullFixture();
  const repository = pull.repository;
  const binding = { scope: "a".repeat(64), identity: "b".repeat(64) };
  const invalid: unknown[] = [
    { repository: "Orbit/Tools.GIT" },
    { repository: "Orbit/Tools?x=1" },
    { repository, visibility: "public" },
    { repository, pull },
    { repository, expected: undefined },
    { repository, expected: "not-a-digest" },
    { repository, expected: "a".repeat(64), continuation: "b".repeat(64) },
    { pull, expected: "a".repeat(64) },
    { repository, forPull: false },
    { pull, fromRepository: undefined },
    { pull, fromRepository: binding, expected: binding },
  ];
  for (const input of invalid)
    // @ts-expect-error Untyped input must not widen into a repository listing.
    await expect(list(input)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  authorize({ permissions: { pull_requests: "read" } });
  await expect(list({ repository })).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(2);
});

it("checks the displayed GitHub identity even when current installation access allows a replacement", async () => {
  const { authorize, reply, repo, list } = githubPullFixture();
  const row = { ...repo, ...repoFields };
  const repository = repo.full_name.toLowerCase();
  for (const change of [
    { id: repo.id + 1 },
    { owner: { ...repo.owner, id: 99 } },
    { full_name: "Orbit/BeforeRename" },
    { visibility: "public", private: false },
  ]) {
    const expected = repositoryChoices([{ ...row, ...change }])[0]!;
    expect(expected).toBeDefined();
    authorize();
    reply(row);
    await expect(list({ repository, expected })).rejects.toThrow(
      "Could not verify reader results",
    );
  }
  const expected = repositoryChoices([row])[0]!;
  authorize({ repository_selection: "selected" });
  reply({ total_count: 1, repositories: [repo] });
  reply({ ...row, archived: true, updated_at: "2025-02-04T10:00:00Z" });
  await expect(list({ repository, expected })).resolves.toStrictEqual({
    repository: repo.full_name,
    visibility: "private",
    archived: true,
    updatedAt: "2025-02-04T10:00:00Z",
  });
});

it("withholds GitHub repository details on conflicting identity, access or status", async () => {
  const { authorize, reply, repo, list } = githubPullFixture();
  for (const change of [
    { id: repo.id + 1 },
    { full_name: "Orbit/Other" },
    { owner: { ...repo.owner, id: 7 } },
    { owner: { ...repo.owner, login: "Other" } },
    { owner: { ...repo.owner, type: "Organization" } },
    { private: false },
    { visibility: "internal" },
    { archived: null },
    { updated_at: "2999-01-01T00:00:00Z" },
    { errors: ["denied"] },
  ]) {
    authorize({ repository_selection: "selected" });
    reply({ total_count: 1, repositories: [repo] });
    reply({ ...repo, ...repoFields, ...change });
    await expect(list({ repository: repo.full_name })).rejects.toThrow(
      "Could not verify reader results",
    );
  }
});

it("binds a PR shortcut to the verified repository only with both read grants", async () => {
  const { authorize, reply, list, repo, pull, detail } = githubPullFixture();
  const input = { repository: repo.full_name, forPull: true } as const;
  const row = { ...repo, ...repoFields };
  authorize({ permissions: { metadata: "read" } });
  reply(row);
  expect(await list(input)).not.toHaveProperty("pullAccess");
  authorize();
  reply(row);
  const fromRepository = repositorySummary.parse(await list(input)).pullAccess!;
  expect(fromRepository.identity).toBe(repositoryChoices([row])[0]);
  authorize();
  reply({ ...detail, base: { repo: { ...repo, private: true } } });
  await expect(list({ pull, fromRepository })).resolves.toStrictEqual({
    ...pull,
    state: "draft",
    updatedAt: detail.updated_at,
  });
  for (const base of [
    repo,
    { ...row, id: repo.id + 1 },
    { ...row, private: false, visibility: "public" },
    { ...row, visibility: "public" },
  ]) {
    authorize();
    reply({ ...detail, base: { repo: base } });
    await expect(list({ pull, fromRepository })).rejects.toThrow();
  }
});

it("refuses changed repository access before fetching PR details", async () => {
  const { authorize, reply, list, repo, pull, request } = githubPullFixture();
  const selected = { repository_selection: "selected" };
  authorize(selected);
  reply({ total_count: 1, repositories: [repo] });
  reply({ ...repo, ...repoFields });
  const result = await list({ repository: repo.full_name, forPull: true });
  const fromRepository = repositorySummary.parse(result).pullAccess!;
  request.mockClear();
  for (const permissions of [{ metadata: "read" }, { pull_requests: "read" }]) {
    authorize({ ...selected, permissions });
    await expect(list({ pull, fromRepository })).rejects.toThrow();
  }
  authorize(selected);
  reply({ total_count: 1, repositories: [{ ...repo, id: 18 }] });
  await expect(list({ pull, fromRepository })).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(7);
  for (const [url] of request.mock.calls)
    expect(new Request(url).url).not.toContain("/pulls/");
});

it("exposes only verified draft and closed status through self-hosted Corsair", async () => {
  const { authorize, reply, detail, pull, read } = githubPullFixture();
  authorize();
  reply(detail, { "X-RateLimit-Remaining": "0" });
  const expected = { ...pull, updatedAt: detail.updated_at };
  expect(await read()).toEqual({ ...expected, state: "draft" });
  authorize();
  reply({ ...detail, state: "closed", closed_at: detail.updated_at });
  expect(await read()).toEqual({ ...expected, state: "closed" });
});

it.each([
  { state: "open", mergeable: true, expected: { mergeable: true } },
  { state: "draft", mergeable: false, expected: { mergeable: false } },
  { state: "open", mergeable: null, expected: { mergeable: null } },
  { state: "open", mergeable: undefined, expected: {} },
  { state: "open", mergeable: "false", expected: {} },
  { state: "closed", mergeable: false, expected: {} },
  { state: "merged", mergeable: true, expected: {} },
])(
  "reads $state PR conflict signal $mergeable once",
  async ({ state, mergeable, expected }) => {
    const { authorize, reply, detail, pull, read, request } =
      githubPullFixture();
    const closed = state === "closed" || state === "merged";
    authorize();
    reply({
      ...detail,
      state: closed ? "closed" : "open",
      draft: state === "draft",
      closed_at: closed ? detail.updated_at : null,
      merged: state === "merged",
      merged_at: state === "merged" ? detail.updated_at : null,
      mergeable,
      mergeable_state: "clean",
      rebaseable: true,
      merge_commit_sha: "a".repeat(40),
    });
    expect(await read()).toStrictEqual({
      ...pull,
      state,
      updatedAt: detail.updated_at,
      ...expected,
    });
    expect(request).toHaveBeenCalledTimes(3);
  },
);

it.each([
  {
    counts: { changed_files: 3, additions: 19, deletions: 5 },
    expected: { changedFiles: 3, additions: 19, deletions: 5 },
  },
  {
    counts: { changed_files: 0, additions: 0, deletions: 0 },
    expected: { changedFiles: 0, additions: 0, deletions: 0 },
  },
  {
    counts: { changed_files: null, additions: 2, deletions: "4" },
    expected: { additions: 2 },
  },
  {
    counts: { changed_files: -1, additions: 0.5, deletions: 2 ** 53 },
    expected: {},
  },
])("keeps valid PR counts in $counts", async ({ counts, expected }) => {
  const { authorize, reply, detail, pull, read, request } = githubPullFixture();
  authorize();
  reply({ ...detail, changedFiles: 99, ...counts });
  expect(await read()).toStrictEqual({
    ...pull,
    state: "draft",
    updatedAt: detail.updated_at,
    ...expected,
  });
  expect(request).toHaveBeenCalledTimes(3);
});

function githubChecksFixture() {
  const fixture = githubPullFixture();
  const { authorize, detail, grant, list, pull, repo, reply } = fixture;
  const sha = "a".repeat(40);
  const head = { sha, repo };
  const run = {
    id: 1,
    head_sha: sha,
    status: "completed",
    conclusion: "success",
  };
  function prepare(fields = {}, checks: string | null = "read") {
    authorize({
      permissions: { ...grant.permissions, ...(checks && { checks }) },
    });
    reply({ ...detail, id: 29, head, ...fields });
  }
  const check = () => list({ pull, checks: true });
  return { ...fixture, head, run, prepare, check };
}

it("reads GitHub PR checks only on request and returns counts for the verified head", async () => {
  const { prepare, check, read, reply, request, head, run } =
    githubChecksFixture();
  prepare();
  const ordinary = pullSummary.parse(await read());
  expect(ordinary).not.toHaveProperty("checks");
  expect(request).toHaveBeenCalledTimes(3);
  prepare();
  reply({
    total_count: 5,
    check_runs: [
      { ...run, name: "Private job", output: { title: "Private logs" } },
      { ...run, id: 2, conclusion: "failure" },
      { ...run, id: 3, conclusion: "timed_out" },
      { ...run, id: 4, conclusion: "skipped" },
      { ...run, id: 5, status: "in_progress", conclusion: null },
    ],
  });
  expect(await check()).toStrictEqual({
    ...ordinary,
    checks: { passed: 1, failed: 2, pending: 1, other: 1 },
  });
  expect(request).toHaveBeenCalledTimes(7);
  const last = new Request(...request.mock.calls[6]!);
  expect(last.url).toBe(
    `https://api.github.com/repos/Orbit/Tools/commits/${head.sha}/check-runs?filter=latest&per_page=10`,
  );
  expect(last.method).toBe("GET");
  expect(last.redirect).toBe("error");
  expect(last.headers.get("X-GitHub-Api-Version")).toBe("2026-03-10");
});

it("stops before GitHub PR checks without a distinct read grant or same-repository head", async () => {
  const { prepare, check, request, head } = githubChecksFixture();
  for (const checks of [null, "write"]) {
    prepare({}, checks);
    expect(await check()).toMatchObject({ checks: "permission" });
  }
  for (const fields of [
    { id: undefined },
    { head: { sha: head.sha } },
    { head: { ...head, sha: "main" } },
    { head: { ...head, repo: { ...head.repo, id: 18 } } },
  ]) {
    prepare(fields);
    expect(await check()).toMatchObject({ checks: "unavailable" });
  }
  expect(request).toHaveBeenCalledTimes(18);
});

it("withholds partial, duplicate, mismatched and inconsistent GitHub PR checks", async () => {
  const { prepare, check, reply, request, run } = githubChecksFixture();
  prepare();
  reply({ total_count: 0, check_runs: [] });
  expect(await check()).toMatchObject({ checks: "none" });
  prepare();
  reply({ total_count: 2, check_runs: [run] });
  expect(await check()).toMatchObject({ checks: "incomplete" });
  prepare();
  reply({
    total_count: 11,
    check_runs: Array.from({ length: 11 }, (_, i) => ({ ...run, id: i + 1 })),
  });
  expect(await check()).toMatchObject({ checks: "incomplete" });
  prepare();
  reply(
    { total_count: 1, check_runs: [run] },
    { Link: '<https://other.invalid/>; rel="next"' },
  );
  expect(await check()).toMatchObject({ checks: "incomplete" });
  for (const rows of [
    [run, run],
    [{ ...run, head_sha: "b".repeat(40) }],
    [{ ...run, status: "queued" }],
    [{ ...run, conclusion: null }],
    [{ ...run, conclusion: "unknown" }],
  ]) {
    prepare();
    reply({ total_count: rows.length, check_runs: rows });
    expect(await check()).toMatchObject({ checks: "unavailable" });
  }
  expect(request).toHaveBeenCalledTimes(36);
});

function githubStatusesFixture() {
  const fixture = githubPullFixture();
  const { authorize, detail, grant, list, pull, repo, reply } = fixture;
  const head = { sha: "a".repeat(40), repo };
  const row = { id: 1, context: "Build", state: "success" };
  function prepare(fields = {}, permissions: object = { statuses: "read" }) {
    authorize({ permissions: { ...grant.permissions, ...permissions } });
    reply({ ...detail, id: 29, head, ...fields });
  }
  const statuses = () => list({ pull, checks: "statuses" });
  function replyStatuses(fields = {}, headers = {}) {
    reply(
      {
        repository: repo,
        sha: head.sha,
        state: "success",
        total_count: 1,
        statuses: [row],
        ...fields,
      },
      headers,
    );
  }
  function combined(fields = {}, headers = {}) {
    prepare();
    replyStatuses(fields, headers);
    return statuses();
  }
  return { ...fixture, head, row, prepare, statuses, combined, replyStatuses };
}

it("reads GitHub commit statuses separately from PR checks and discloses only counts", async () => {
  const { prepare, read, combined, row, request, head } =
    githubStatusesFixture();
  prepare();
  const ordinary = pullSummary.parse(await read());
  expect(ordinary).not.toHaveProperty("statuses");
  expect(request).toHaveBeenCalledTimes(3);
  const result = await combined({
    state: "failure",
    total_count: 4,
    statuses: [
      {
        ...row,
        description: "Private logs",
        target_url: "https://private.invalid",
      },
      { id: 2, context: "Lint", state: "failure" },
      { id: 3, context: "Test", state: "error" },
      { id: 4, context: "Docs", state: "pending" },
    ],
  });
  expect(result).toStrictEqual({
    ...ordinary,
    statuses: { success: 1, failure: 1, error: 1, pending: 1 },
  });
  expect(request).toHaveBeenCalledTimes(7);
  const last = new Request(...request.mock.calls[6]!);
  expect(last.url).toBe(
    `https://api.github.com/repos/Orbit/Tools/commits/${head.sha}/status?per_page=10`,
  );
  expect(last.method).toBe("GET");
  expect(last.redirect).toBe("error");
});

it("stops before GitHub commit statuses without their own read grant or a verified head", async () => {
  const { prepare, statuses, head, request } = githubStatusesFixture();
  for (const permissions of [{ checks: "read" }, { statuses: "write" }]) {
    prepare({}, permissions);
    expect(await statuses()).toMatchObject({ statuses: "permission" });
  }
  for (const fields of [
    { id: undefined },
    { head: { ...head, repo: { ...head.repo, id: 18 } } },
  ]) {
    prepare(fields);
    expect(await statuses()).toMatchObject({ statuses: "unavailable" });
  }
  expect(request).toHaveBeenCalledTimes(12);
});

it("distinguishes empty, incomplete and unverifiable GitHub commit statuses", async () => {
  const { combined, row, repo } = githubStatusesFixture();
  const empty = { total_count: 0, statuses: [] };
  expect(await combined({ ...empty, state: "pending" })).toMatchObject({
    statuses: "none",
  });
  for (const state of ["pending", "error"]) {
    const result = await combined({
      state: state === "error" ? "failure" : "pending",
      statuses: [{ ...row, state }],
    });
    expect(result).toMatchObject({ statuses: { success: 0, [state]: 1 } });
  }
  const link = { Link: '<https://other.invalid/>; rel="next"' };
  expect(await combined({}, link)).toMatchObject({ statuses: "incomplete" });
  for (const statuses of [
    [row, { ...row, context: "Lint" }],
    [row, { ...row, id: 2, context: "build" }],
    Array.from({ length: 11 }, (_, i) => ({
      ...row,
      id: i + 1,
      context: "job" + i,
    })),
  ]) {
    const result = await combined({ total_count: statuses.length, statuses });
    expect(result).toMatchObject({ statuses: "incomplete" });
  }
  expect(await combined({ total_count: 2 })).toMatchObject({
    statuses: "incomplete",
  });
  for (const fields of [
    empty,
    { sha: "b".repeat(40) },
    { repository: { ...repo, id: 18 } },
    { repository: { ...repo, full_name: "Orbit/Other" } },
    { repository: { ...repo, owner: { ...repo.owner, id: 6 } } },
    { state: "pending" },
    { statuses: [{ ...row, state: "error" }] },
    { statuses: [{ ...row, state: "unknown" }] },
    { statuses: [{ ...row, context: " " }] },
  ])
    expect(await combined(fields)).toMatchObject({ statuses: "unavailable" });
});

it.each([
  ["read", "read", false],
  ["read", "write", false],
  [undefined, "read", false],
  ["write", undefined, false],
  ["read", "read", true],
] as const)(
  "gates both GitHub reads by checks=%s statuses=%s fork=%s",
  async (checks, statuses, fork) => {
    const { prepare, request, list, pull, reply, repo, head, replyStatuses } =
      githubStatusesFixture();
    prepare(fork ? { head: { ...head, repo: { ...repo, id: 18 } } } : {}, {
      checks,
      statuses,
    });
    const prefix = `https://api.github.com/repos/Orbit/Tools/commits/${head.sha}/`;
    const urls: string[] = [];
    if (checks === "read" && !fork) {
      urls.push(prefix + "check-runs?filter=latest&per_page=10");
      reply({ total_count: 0, check_runs: [] });
    }
    if (statuses === "read" && !fork) {
      urls.push(prefix + "status?per_page=10");
      replyStatuses();
    }
    expect(await list({ pull, checks: "both" })).toMatchObject({
      checks: fork ? "unavailable" : checks === "read" ? "none" : "permission",
      statuses: fork
        ? "unavailable"
        : statuses === "read"
          ? { success: 1, failure: 0, error: 0, pending: 0 }
          : "permission",
    });
    expect(request.mock.calls.slice(3).map(([url]) => url)).toEqual(urls);
  },
);

it("rejects a GitHub head pin without a bound PR and requested CI source", async () => {
  const { list, pull, request } = githubPullFixture();
  const expectedHead = "a".repeat(64);
  const expected = { scope: "b".repeat(64), identity: "c".repeat(64) };
  for (const input of [
    { pull, checks: true, expectedHead },
    { pull, expected, expectedHead },
    { pull, checks: true, fromRepository: expected, expectedHead },
    { pull, checks: true, expected, expectedHead: "invalid" },
  ] as const)
    await expect(list(input)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

it("stops both pinned GitHub CI reads on a changed or unverified head", async () => {
  const { prepare, list, pull, read, request, head, repo } =
    githubStatusesFixture();
  const grants = { checks: "read", statuses: "read" };
  prepare({}, grants);
  const prior = pullSummary.parse(await read());
  const urls = request.mock.calls.map(([url]) => url);
  for (const [current, ciStopped] of [
    [{ ...head, sha: "b".repeat(40) }, "changed"],
    [undefined, "unverified"],
    [{ ...head, repo: { ...repo, id: 18 } }, "unverified"],
  ] as const) {
    request.mockClear();
    prepare({ head: current }, grants);
    const result = await list({
      pull,
      checks: "both",
      expected: prior.binding!,
      expectedHead: prior.headDigest!,
    });
    expect(result).toStrictEqual({ ciStopped });
    expect(request.mock.calls.map(([url]) => url)).toEqual(urls);
  }
});

it("stops pinned GitHub CI before repository selection if either grant is lost", async () => {
  const { authorize, reply, repo, detail, head, request, read, list, pull } =
    githubStatusesFixture();
  const selected = { repository_selection: "selected" };
  const permissions = {
    pull_requests: "read",
    checks: "read",
    statuses: "read",
  };
  authorize({ ...selected, permissions });
  reply({ total_count: 1, repositories: [repo] });
  reply({ ...detail, id: 29, head });
  const prior = pullSummary.parse(await read());
  for (const source of ["checks", "statuses"]) {
    request.mockClear();
    authorize({
      ...selected,
      permissions: { ...permissions, [source]: undefined },
    });
    const result = await list({
      pull,
      checks: "both",
      expected: prior.binding!,
      expectedHead: prior.headDigest!,
    });
    expect(result).toStrictEqual({ ciStopped: "permission" });
    expect(request).toHaveBeenCalledTimes(2);
  }
});

it("keeps the verified GitHub source when the other page cannot be summarized", async () => {
  const { prepare, list, pull, reply, replyStatuses } = githubStatusesFixture();
  const grants = { checks: "read", statuses: "read" };
  const both = () => list({ pull, checks: "both" });
  prepare({}, grants);
  reply({ total_count: 2, check_runs: [] });
  replyStatuses();
  expect(await both()).toMatchObject({
    checks: "incomplete",
    statuses: { success: 1 },
  });
  prepare({}, grants);
  reply({ total_count: 0, check_runs: [] });
  reply({ message: "Private error" });
  expect(await both()).toMatchObject({
    checks: "none",
    statuses: "unavailable",
  });
});

it.each(["checks", "statuses"])(
  "stops a combined GitHub read at the %s quota and suppresses partial results",
  async (source) => {
    const { prepare, list, pull, reply, request } = githubStatusesFixture();
    prepare({}, { checks: "read", statuses: "read" });
    if (source === "statuses") reply({ total_count: 0, check_runs: [] });
    reply({ message: "Private quota" }, { "Retry-After": "75" }, 429);
    expect(await list({ pull, checks: "both" })).toStrictEqual({
      rateLimited: true,
      retryMinutes: 2,
    });
    expect(request).toHaveBeenCalledTimes(source === "checks" ? 4 : 5);
  },
);

it("stops at a GitHub PR quota response and measures the longer wait from GitHub's clock", async () => {
  const { read, request, reply, user } = githubPullFixture();
  reply(user);
  const at = Math.floor(Date.now() / 1000) - 45;
  const cancel = vi.fn();
  request.mockResolvedValueOnce(
    new Response(new ReadableStream({ cancel }), {
      status: 403,
      headers: {
        Date: new Date(at * 1000).toUTCString(),
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": String(at + 121),
        "Retry-After": "60",
      },
    }),
  );
  expect(await read()).toStrictEqual({ rateLimited: true, retryMinutes: 3 });
  expect(request).toHaveBeenCalledTimes(2);
  expect(cancel).toHaveBeenCalledOnce();
});

it.each<[number, Record<string, string>, number?]>([
  [429, {}],
  [429, { "Retry-After": "86401" }],
  [429, { "Retry-After": "86400" }, 1440],
  [403, { "X-RateLimit-Remaining": "0" }],
  [403, { "Retry-After": "61", "X-RateLimit-Reset": "9999999999" }, 2],
])(
  "returns only verified GitHub PR throttling hints for %i %j",
  async (status, headers, retryMinutes) => {
    const { request, read, reply } = githubPullFixture();
    reply({ message: "private" }, headers, status);
    expect(await read()).toStrictEqual({
      rateLimited: true,
      ...(retryMinutes && { retryMinutes }),
    });
    expect(request).toHaveBeenCalledOnce();
  },
);

it.each<[number, Record<string, string>]>([
  [403, {}],
  [403, { "Retry-After": "0" }],
  [403, { "X-RateLimit-Reset": "9999999999" }],
  [403, { "Retry-After": "invalid", "X-RateLimit-Remaining": "00" }],
  [401, { "X-RateLimit-Remaining": "0" }],
  [404, { "X-RateLimit-Remaining": "0" }],
  [503, { "Retry-After": "30" }],
  [429, { Age: "1" }],
  [429, { Date: new Date(0).toUTCString() }],
])("withholds GitHub PR retry hints for %i %j", async (status, headers) => {
  const { request, read, authorize, reply } = githubPullFixture();
  authorize();
  reply({ message: "rate limit exceeded" }, headers, status);
  await expect(read()).rejects.toThrow("Could not verify reader results");
  expect(request).toHaveBeenCalledTimes(3);
});

it("derives a stable GitHub PR binding from verified IDs alone", async () => {
  const { read, recheck, authorize, reply, detail, pull, repo } =
    githubPullFixture();
  const hash = (values: unknown[]) =>
    createHash("sha256").update(JSON.stringify(values)).digest("hex");
  const binding = {
    scope: hash([5, 11, "all", null]),
    identity: hash([17, 29, 42]),
  };
  const row = { ...detail, id: 29 };
  authorize();
  reply({ ...row, binding: { scope: "forged", identity: "forged" } });
  const summary = { ...pull, updatedAt: detail.updated_at, binding };
  expect(await read()).toEqual({ ...summary, state: "draft" });
  authorize();
  reply({ ...row, draft: false });
  expect(await recheck(binding)).toEqual({ ...summary, state: "open" });
  for (const replacement of [
    detail,
    { ...row, id: 30 },
    { ...row, base: { repo: { ...repo, id: 18 } } },
  ]) {
    authorize();
    reply({ ...replacement, binding });
    await expect(recheck(binding)).rejects.toThrow();
  }
});

it("keeps the PR binding stable and exposes only a PR-scoped head digest", async () => {
  const { read, recheck, authorize, reply, detail, request } =
    githubPullFixture();
  const sha = "a".repeat(40);
  const row = { ...detail, id: 29, headDigest: "f".repeat(64) };
  authorize();
  reply({ ...row, head: { sha, repo: { full_name: "Private/Fork" } } });
  const first = pullSummary.parse(await read());
  const binding = first.binding!;
  expect(first.headDigest).toBe(
    createHash("sha256")
      .update(JSON.stringify([binding.identity, sha]))
      .digest("hex"),
  );
  expect(JSON.stringify(first)).not.toMatch(/Private|Fork|a{40}/);
  authorize();
  reply({ ...row, head: { sha }, merge_commit_sha: "b".repeat(40) });
  expect(await recheck(binding)).toEqual(first);
  authorize();
  reply({ ...row, head: { sha: "c".repeat(40) } });
  const next = pullSummary.parse(await recheck(binding));
  expect(next.binding).toEqual(binding);
  expect(next.headDigest).toBeDefined();
  expect(next.headDigest).not.toBe(first.headDigest);
  expect(request).toHaveBeenCalledTimes(9);
});

it.each([undefined, null, "a123456", "0".repeat(40), "x".repeat(40)])(
  "keeps PR status without inferring a head from %j",
  async (sha) => {
    const { read, authorize, reply, detail } = githubPullFixture();
    authorize();
    reply({
      ...detail,
      id: 29,
      head: { sha },
      headDigest: "a".repeat(64),
      merge_commit_sha: "b".repeat(40),
    });
    const summary = await read();
    expect(summary).toMatchObject({ state: "draft" });
    expect(summary).not.toHaveProperty("headDigest");
  },
);

it("stops GitHub rechecks before PR detail if the installation or selection changes", async () => {
  const { request, authorize, reply, repo, detail, read, recheck } =
    githubPullFixture();
  authorize({ repository_selection: "selected" });
  reply({ total_count: 1, repositories: [repo] });
  reply({ ...detail, id: 29 });
  const binding = pullSummary.parse(await read()).binding!;
  request.mockClear();
  await expect(recheck({ ...binding, scope: "invalid" })).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  authorize({ repository_selection: "selected", id: 12 });
  reply({ total_count: 1, repositories: [repo] });
  await expect(recheck(binding)).rejects.toThrow();
  authorize({ repository_selection: "selected" });
  reply({ total_count: 1, repositories: [{ ...repo, id: 18 }] });
  await expect(recheck(binding)).rejects.toThrow();
  authorize();
  await expect(recheck(binding)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(8);
  for (const [url] of request.mock.calls)
    expect(new Request(url).url).not.toContain("/pulls/");
});

const selectedPath =
  "https://api.github.com/user/installations/11/repositories";
const selectedUrl = selectedPath + "?per_page=10";
const nextSelection = (url: string) => ({ Link: `<${url}>; rel="next"` });
const installationsUrl =
  "https://api.github.com/user/installations?per_page=30";
const secondInstallations = nextSelection(installationsUrl + "&page=2");

function organizations(offset = 0) {
  return Array.from({ length: 30 }, (_, i) => ({
    id: 100 + offset + i,
    account: {
      id: 200 + offset + i,
      login: "Org-" + (offset + i),
      type: "Organization",
    },
    suspended_at: null,
    repository_selection: "all",
    permissions: { metadata: "read" },
  }));
}

it.each([
  "missing link",
  "wrong path",
  "owner collision",
  "denied",
  "missing count",
  "short page",
])("stops on the first GitHub installation page for %s", async (issue) => {
  const { user, reply, read, request } = githubPullFixture();
  const installations = organizations();
  if (issue === "owner collision") installations[0]!.account.login = "ORBIT";
  if (issue === "denied") installations[0]!.account = user;
  if (issue === "short page") installations.pop();
  const total_count = issue === "missing count" ? undefined : 31;
  reply(user);
  reply(
    { total_count, installations },
    issue === "missing link"
      ? {}
      : issue === "wrong path"
        ? nextSelection(selectedPath + "?per_page=30&page=2")
        : secondInstallations,
  );
  await expect(read()).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(2);
});

it.each([
  "installation ID",
  "account ID",
  "login",
  "changed count",
  "cached page",
])(
  "rejects inconsistent GitHub installation pages for %s even after a match",
  async (issue) => {
    const { user, grant, reply, read, request } = githubPullFixture();
    const first = organizations();
    reply(user);
    reply({ total_count: 32, installations: first }, secondInstallations);
    const other = organizations(30)[0]!;
    if (issue === "installation ID") other.id = first[0]!.id;
    if (issue === "account ID") other.account.id = first[0]!.account.id;
    if (issue === "login")
      other.account.login = first[0]!.account.login.toUpperCase();
    const changed = issue === "changed count";
    reply(
      {
        total_count: changed ? 31 : 32,
        installations: changed ? [grant] : [grant, other],
      },
      issue === "cached page" ? { Age: "1" } : {},
    );
    await expect(read()).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(3);
  },
);

it.each([
  [60, 3],
  [61, 0],
  [61, 4],
  [61, 3],
])(
  "requires a verified installation limit for %i grants and next page %i",
  async (total_count, next) => {
    const { user, reply, read, request } = githubPullFixture();
    reply(user);
    reply({ total_count, installations: organizations() }, secondInstallations);
    reply(
      { total_count, installations: organizations(30) },
      next ? nextSelection(installationsUrl + "&page=" + next) : {},
    );
    if (total_count === 61 && next === 3)
      expect(await read()).toStrictEqual({ installationLimit: 60 });
    else await expect(read()).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(3);
  },
);

function selectedPullFixture(secondPage = false) {
  const fixture = githubPullFixture();
  if (secondPage) {
    fixture.reply(fixture.user);
    fixture.reply(
      { total_count: 61, installations: organizations() },
      secondInstallations,
    );
    fixture.reply(
      {
        total_count: 61,
        installations: [
          ...organizations(30).slice(0, 29),
          { ...fixture.grant, repository_selection: "selected" },
        ],
      },
      nextSelection(installationsUrl + "&page=3"),
    );
  } else fixture.authorize({ repository_selection: "selected" });
  const page = (n: number) =>
    Array.from({ length: 10 }, (_, i) => ({
      ...fixture.repo,
      id: 100 + n * 10 + i,
      full_name: `Orbit/Other-${n}-${i}`,
    }));
  return { ...fixture, page };
}

it("checks a GitHub PR across two installation and three repository pages within one deadline", async () => {
  const { page, reply, read, request, repo, detail, pull } =
    selectedPullFixture(true);
  reply(
    { total_count: 21, repositories: page(1) },
    nextSelection(selectedUrl + "&page=2"),
  );
  reply(
    { total_count: 21, repositories: page(2) },
    {
      Link: [
        `<${selectedUrl}&page=1>; rel="prev"`,
        `<${selectedPath}?page=3&per_page=10>; rel="next"`,
        `<${selectedUrl}&page=3>; rel="last"`,
        `<${selectedUrl}&page=1>; rel="first"`,
      ].join(", "),
    },
  );
  reply({ total_count: 21, repositories: [repo] });
  reply(detail);
  expect(await read()).toEqual({
    ...pull,
    state: "draft",
    updatedAt: detail.updated_at,
  });
  const signal = request.mock.calls[0]?.[1]?.signal;
  expect(signal).toBeInstanceOf(AbortSignal);
  const urls = request.mock.calls.map(([url, options]) => {
    expect(options).toMatchObject({
      method: "GET",
      redirect: "error",
      cache: "no-store",
    });
    expect(options?.signal).toBe(signal);
    const target = new URL(new Request(url).url);
    target.searchParams.sort();
    return target.href;
  });
  expect(urls).toEqual([
    "https://api.github.com/user",
    installationsUrl,
    "https://api.github.com/user/installations?page=2&per_page=30",
    selectedUrl,
    selectedPath + "?page=2&per_page=10",
    selectedPath + "?page=3&per_page=10",
    "https://api.github.com/repos/Orbit/Tools/pulls/42",
  ]);
});

it("keeps the GitHub PR recheck bound to the repository when its page changes", async () => {
  const { page, reply, read, request, repo, detail, authorize, recheck } =
    selectedPullFixture();
  const next = nextSelection(selectedUrl + "&page=2");
  const rows = page(1);
  const initial = [...rows.slice(1), repo];
  reply({ total_count: 11, repositories: initial }, next);
  reply({ ...detail, id: 29 });
  const binding = pullSummary.parse(await read()).binding!;
  expect(request).toHaveBeenCalledTimes(4);
  authorize({ repository_selection: "selected" });
  reply({ total_count: 11, repositories: rows }, next);
  reply({ total_count: 11, repositories: [repo] });
  reply({ ...detail, id: 29 });
  expect(await recheck(binding)).toMatchObject({ binding, state: "draft" });
  expect(request).toHaveBeenCalledTimes(9);
});

const fourthPage = nextSelection(selectedUrl + "&page=4");
function selectionBoundary(total_count = 31) {
  const fixture = selectedPullFixture();
  for (const n of [1, 2])
    fixture.reply(
      { total_count, repositories: fixture.page(n) },
      nextSelection(selectedUrl + "&page=" + (n + 1)),
    );
  return { ...fixture, third: { total_count, repositories: fixture.page(3) } };
}

it("reports only the GitHub selection limit without fetching page four or PR detail", async () => {
  const { third, reply, read, request } = selectionBoundary();
  reply(third, fourthPage);
  expect(await read()).toStrictEqual({ selectedRepositoryLimit: 30 });
  expect(request).toHaveBeenCalledTimes(5);
  expect(new Request(request.mock.calls[4]![0]).url).toContain("page=3");
});

it("reads a GitHub PR in the 30th repository even when more pages exist", async () => {
  const { third, reply, read, request, repo, detail } = selectionBoundary();
  third.repositories[9] = repo;
  reply(third, fourthPage);
  reply(detail);
  expect(await read()).toMatchObject({ state: "draft" });
  expect(request).toHaveBeenCalledTimes(6);
  expect(new Request(request.mock.calls[5]![0]).url).toContain("/pulls/42");
});

it.each<[number, Record<string, string>]>([
  [30, {}],
  [30, fourthPage],
  [31, {}],
  [31, nextSelection(selectedUrl + "&page=5")],
  [31, { Link: fourthPage.Link + ", " + fourthPage.Link }],
  [31, { ...fourthPage, Age: "1" }],
])(
  "withholds the GitHub limit for total %i and unverified continuation %j",
  async (total, headers) => {
    const { third, reply, read, request } = selectionBoundary(total);
    reply(third, headers);
    await expect(read()).rejects.toThrow("Could not verify reader results");
    expect(request).toHaveBeenCalledTimes(5);
  },
);

it("checks the last GitHub repository before reporting the limit", async () => {
  const { third, page, reply, read, request } = selectionBoundary();
  third.repositories[9] = page(1)[0]!;
  reply(third, fourthPage);
  await expect(read()).rejects.toThrow("Could not verify reader results");
  expect(request).toHaveBeenCalledTimes(5);
});

const nextLink = nextSelection(selectedUrl + "&page=2").Link;
it.each([
  undefined,
  nextLink.replace("api.github.com", "example.test"),
  nextLink.replace("/11/", "/12/"),
  nextLink.replace("&page=2", "&page=3"),
  nextLink.replace("&page=2", "&page=2&page=3"),
  nextLink + ", " + nextLink,
])("stops before a missing or invalid GitHub continuation %s", async (link) => {
  const { page, reply, read, request } = selectedPullFixture();
  reply({ total_count: 11, repositories: page(1) }, link ? { Link: link } : {});
  await expect(read()).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(3);
});

it.each([
  "duplicate ID",
  "duplicate name",
  "wrong owner",
  "changed count",
  "missing count",
  "short page",
  "cached page",
])("rejects a GitHub selection with a %s on page two", async (issue) => {
  const { page, reply, read, request, repo } = selectedPullFixture();
  const first = page(1);
  reply(
    { total_count: 12, repositories: first },
    nextSelection(selectedUrl + "&page=2"),
  );
  const other = page(2)[0]!;
  if (issue === "duplicate ID") other.id = first[0]!.id;
  if (issue === "duplicate name")
    other.full_name = first[0]!.full_name.toUpperCase();
  if (issue === "wrong owner") other.owner = { ...other.owner, id: 99 };
  const total_count =
    issue === "changed count" ? 13 : issue === "missing count" ? undefined : 12;
  const rows = issue === "short page" ? [repo] : [repo, other];
  if (issue === "changed count") rows.push(page(2)[1]!);
  reply(
    { total_count, repositories: rows },
    issue === "cached page" ? { Age: "1" } : {},
  );
  await expect(read()).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(4);
});

it("rejects invalid GitHub selectors before fetching and checks owner before looking up installations", async () => {
  const { read, request, pull, reply, user } = githubPullFixture();
  for (const invalid of [
    { ...pull, number: 0 },
    { ...pull, number: 1.1 },
    { ...pull, repository: "Orbit/.." },
    { ...pull, repository: "Orbit/Tools?token=1" },
    { ...pull, url: "https://example.test" },
  ])
    await expect(read(invalid)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  reply({ ...user, login: "Other" });
  await expect(read()).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([
  { permissions: { metadata: "read" } },
  { permissions: { pull_requests: "write" } },
  { suspended_at: "2025-02-03T10:00:00Z" },
  { account: { id: 99, login: "Orbit", type: "User" } },
])(
  "requires the owner's active read-only pull request grant %j",
  async (override) => {
    const { read, authorize, request } = githubPullFixture();
    authorize(override);
    await expect(read()).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(2);
  },
);

it("stops before fetching even a public PR outside the installation selection", async () => {
  const { read, authorize, request, reply, repo } = githubPullFixture();
  authorize({ repository_selection: "selected" });
  reply({
    total_count: 1,
    repositories: [{ ...repo, full_name: "Orbit/Other" }],
  });
  await expect(read()).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(3);
});

it("rejects cached or undated installation evidence before reading the PR", async () => {
  const stale: Record<string, string>[] = [{ Age: "30" }, { Date: "" }];
  for (const headers of stale) {
    const { read, authorize, reply, repo, request } = githubPullFixture();
    authorize({ repository_selection: "selected" });
    reply({ total_count: 1, repositories: [repo] }, headers);
    await expect(read()).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(3);
  }
});

it("withholds unverified GitHub status even when the repository name matches", async () => {
  const { read, authorize, reply, repo, detail } = githubPullFixture();
  for (const change of [
    { number: 43 },
    { base: { repo: { ...repo, id: 18 } } },
    { merged: true },
    { closed_at: detail.updated_at },
    {
      state: "closed",
      closed_at: detail.updated_at,
      merged_at: detail.updated_at,
    },
    { updated_at: "2999-01-01T00:00:00Z" },
  ]) {
    authorize({ repository_selection: "selected" });
    reply({ total_count: 1, repositories: [repo] });
    reply({ ...detail, ...change });
    await expect(read()).rejects.toThrow("Could not verify reader results");
  }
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
