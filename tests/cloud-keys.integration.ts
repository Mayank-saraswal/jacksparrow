import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { expect, it, vi } from "vitest";
import { cloudPlugins } from "@/lib/cloud-request";
import { encodeCloudKey } from "@/server/plugins/cloud-key";

const session = vi.hoisted(() => ({
  userId: null as string | null, revoked:false,
  orgId: "active-workspace",
}));
vi.mock("@/server/privacy/access",()=>({available:async()=>!session.revoked}));
vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({ auth: () => session }));

it("isolates encrypted cloud keys by Clerk user through save, rotation and disconnect", async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (
    !url ||
    !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w*$/.test(url)
  )
    throw Error("Loopback test database required");
  const schema = "cloud_" + randomUUID().replaceAll("-", "");
  const pool = new Pool({
    connectionString: url,
    options: "-c search_path=" + schema,
  });
  const origin = "https://app.example.test";
  vi.doMock("@/env", () => ({
    env: {
      NODE_ENV: "test",
      APP_URL: origin,
      DATABASE_URL: url,
      CORSAIR_KEK: randomBytes(32).toString("base64"),
    },
  }));
  // Use the app's real Corsair factory with its pool confined to this schema.
  vi.stubGlobal("corsairPool", pool);
  vi.stubGlobal("corsair", undefined);
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    throw Error("Unexpected provider call");
  });
  vi.stubGlobal("fetch", fetch);
  try {
    await pool.query("CREATE SCHEMA " + schema);
    const sql = readFileSync("prisma/neon/baseline.sql", "utf8");
    await pool.query(
      sql.slice(
        sql.indexOf('CREATE TABLE "corsair_integrations"'),
        sql.indexOf('CREATE TABLE "users"'),
      ),
    );
    const { POST, DELETE } =
      await import("@/app/api/integrations/[plugin]/key/route");
    const {
      getCloudTenant,
      getCloudStatus,
      getCloudBindings,
      isConnected,
      setCloudKey,
    } = await import("@/server/corsair");

    async function change(
      plugin: string,
      expected: number,
      input?: unknown,
      init: RequestInit = {},
      query = "",
    ) {
      const path = origin + "/api/integrations/" + plugin + "/key" + query;
      const request = new Request(path, {
        method: input === undefined ? "DELETE" : "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify(input),
        ...init,
      });
      const handler = request.method === "POST" ? POST : DELETE;
      const response = await handler(request, {
        params: Promise.resolve({ plugin }),
      });
      expect(response.status).toBe(expected);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.text()).toBe("");
    }

    const first = { token: "synthetic-first" };
    const owner = "user_fixture";
    const other = "user_other";
    await change("supabase", 401, first);
    session.userId = owner;
    session.revoked=true;
    await change("supabase",403,first);
    session.revoked=false;
    await change("gmail", 404, first);
    await change("supabase", 403, first, {}, "?scope=org");
    await change("supabase", 403, first, { headers: {} });
    await change("supabase", 415, first, { headers: { origin } });
    await change("supabase", 400, first, { body: '{"token":"synthetic' });
    await change("supabase", 400, first, {
      body: " ".repeat(8192) + JSON.stringify(first),
    });
    await change("supabase", 400, { ...first, userId: other });
    await change("supabase", 400, { token: "secret\r\nsecond" });
    await change("higgsfield", 400, { token: "incomplete:" });
    await change("neon", 400, first);
    await change("neon", 400, { ...first, orgId: "org-X&limit=10" });
    await change("stripe", 400, { token: "sk_test_synthetic" });
    await change("granola", 400, first);
    await change("supabase", 204);
    expect((await pool.query("SELECT id FROM corsair_accounts")).rowCount).toBe(
      0,
    );
    expect(await getCloudStatus(other)).toEqual([]);

    // Two tabs and a second tenant race the first installation.
    await Promise.all([
      change("supabase", 204, first),
      change("supabase", 204, first),
      setCloudKey(
        other,
        "supabase",
        encodeCloudKey("supabase", { token: "synthetic-other" }),
      ),
    ]);
    expect(
      (await pool.query("SELECT id FROM corsair_integrations")).rowCount,
    ).toBe(1);
    expect((await pool.query("SELECT id FROM corsair_accounts")).rowCount).toBe(
      2,
    );

    const credentials = {
      neon: { ...first, orgId: "org-private" },
      higgsfield: { token: "synthetic-key:synthetic-secret" },
      stripe: { token: "rk_test_synthetic" },
      granola: { token: "grn_syntheticGranolaKey123" },
      cloudflare: first,
      sentry: first,
      pagerduty: first,
    };
    for (const plugin of cloudPlugins)
      if (plugin !== "supabase") await change(plugin, 204, credentials[plugin]);
    const accounts = await pool.query("SELECT config FROM corsair_accounts");
    expect(accounts.rowCount).toBe(cloudPlugins.length + 1);
    expect(JSON.stringify(accounts.rows)).not.toMatch(/synthetic|org-private/);
    expect((await getCloudStatus(owner)).sort()).toEqual(
      [...cloudPlugins].sort(),
    );
    expect(await getCloudStatus(other)).toEqual(["supabase"]);
    const ref = { kind: "user", userId: owner } as const;
    expect(await isConnected(ref, "supabase")).toBe(true);
    expect(await getCloudStatus("org:active-workspace")).toEqual([]);
    const before = await getCloudBindings(owner, "supabase");
    expect(before).toHaveLength(1);
    await change("supabase", 204, { token: "synthetic-replacement" });
    const after = await getCloudBindings(owner, "supabase");
    expect(after[0]?.id).toBe(before[0]?.id);
    expect(after[0]?.revision).not.toBe(before[0]?.revision);
    expect(fetch).not.toHaveBeenCalled();

    // Use the production tenant gateway and the real encrypted Corsair SDK.
    // Its isolated keys schema is separate from the loopback admission DB.
    vi.stubEnv("DATABASE_URL", url);
    vi.stubEnv("DIRECT_URL", url);
    const { db } = await import("@/server/db");
    const gateway = await import("@/server/scale/tenant");
    await db.user.create({ data: { id: owner } });
    const sentry = gateway.getCloudTenant(owner, "sentry");
    fetch.mockResolvedValueOnce(
      Response.json([
        {
          name: "Orchid",
          slug: "private",
          links: { regionUrl: "https://de.sentry.io" },
        },
      ]),
    );
    expect(await sentry.api.items.list({ sentryRegion: "EU" })).toStrictEqual({
      items: ["“Orchid”"],
      more: false,
      sentryRegion: "EU",
    });
    expect(fetch.mock.calls).toMatchObject([
      [
        "https://de.sentry.io/api/0/organizations/?per_page=6",
        { method: "GET", headers: { Authorization: "Bearer " + first.token } },
      ],
    ]);
    const organizations = Array.from({ length: 6 }, (_, i) => ({
      id: String(1000 + i),
      name: "Team " + (i + 1),
      links: { regionUrl: "https://de.sentry.io" },
    }));
    fetch.mockResolvedValueOnce(Response.json(organizations));
    const orgs = await sentry.api.items.list({ sentryRegion: "EU" });
    if (!("sentryAnchor" in orgs) || !orgs.sentryAnchor)
      throw Error("Expected a Sentry continuation");
    fetch.mockResolvedValueOnce(Response.json(organizations));
    const orgPage = {
      sentryRegion: "EU",
      sentryAnchor: orgs.sentryAnchor,
    } as const;
    expect(await sentry.api.items.list(orgPage)).toStrictEqual({
      ...orgPage,
      sentryOffset: 5,
      items: ["“Team 6”"],
      more: false,
    });
    expect(fetch.mock.calls.at(-1)).toMatchObject([
      "https://de.sentry.io/api/0/organizations/?per_page=11",
      { method: "GET", headers: { Authorization: "Bearer " + first.token } },
    ]);
    fetch.mockResolvedValueOnce(
      new Response(null, { status: 429, headers: { "Retry-After": "95" } }),
    );
    await sentry.api.items.list({ sentryRegion: "EU" }).catch(() => undefined);
    await expect(
      sentry.api.items.list({ sentryRegion: "EU" }),
    ).rejects.toMatchObject({ retryAfterMs: expect.any(Number) });
    expect(fetch).toHaveBeenCalledTimes(4);
    const usage = await db.$queryRaw<
      { outcome: string; n: number }[]
    >`SELECT outcome,count(*)::int n FROM assistant_slots WHERE provider='sentry' AND owner_id=${owner} GROUP BY outcome ORDER BY outcome`;
    expect(usage).toEqual([
      { outcome: "ok", n: 3 },
      { outcome: "quota", n: 1 },
    ]);
    await db.$disconnect();
    fetch.mockClear();

    fetch.mockResolvedValueOnce(
      Response.json({
        success: true,
        result: [
          {
            name: "sixth.test",
            status: "active",
            account: { name: "private" },
          },
        ],
        result_info: {
          page: 2,
          per_page: 5,
          count: 1,
          total_count: 6,
          total_pages: 2,
        },
      }),
    );
    const zones = getCloudTenant(owner, "cloudflare");
    expect(await zones.api.items.list({ page: 2 })).toEqual({
      items: ["“sixth.test” · active"],
      more: false,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [target, options] = fetch.mock.calls[0]!;
    const zonePage =
      "https://api.cloudflare.com/client/v4/zones?page=2&per_page=5&order=name&direction=asc";
    expect(target).toBe(zonePage);
    expect(options?.headers).toMatchObject({
      Authorization: "Bearer " + first.token,
    });

    // The filtered page must stay on the same encrypted Cloudflare binding.
    const pending = { page: 2, status: "pending" } as const;
    fetch.mockResolvedValueOnce(
      Response.json(
        { message: "private provider detail", account: "private-account" },
        { status: 429, headers: { "Retry-After": "75" } },
      ),
    );
    expect(await zones.api.items.list(pending)).toStrictEqual({
      failure: "rate_limited",
      retryMinutes: 2,
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenLastCalledWith(
      zonePage + "&status=pending",
      expect.objectContaining({ method: "GET", headers: options?.headers }),
    );

    // A later explicit read can succeed without reconnecting.
    fetch.mockResolvedValueOnce(
      Response.json({
        success: true,
        result: [{ name: "pending.test", status: "pending" }],
        result_info: { page: 2, count: 1, per_page: 5, total_count: 6 },
      }),
    );
    expect(await zones.api.items.list(pending)).toStrictEqual({
      items: ["“pending.test” · pending"],
      more: false,
    });
    expect(fetch).toHaveBeenLastCalledWith(
      zonePage + "&status=pending",
      expect.objectContaining({ method: "GET", headers: options?.headers }),
    );

    async function checkRead(userId: string, token: string) {
      fetch.mockImplementationOnce(async (url, init) => {
        const request = new Request(url, init);
        expect(request.method).toBe("GET");
        expect(request.url).toBe("https://api.supabase.com/v1/projects");
        expect(request.headers.get("authorization")).toBe("Bearer " + token);
        return Response.json([
          { ref: "a".repeat(20), name: "Orchid", region: "us-east-1" },
        ]);
      });
      const tenant = getCloudTenant(userId, "supabase");
      expect(await tenant.api.items.list({})).toEqual({
        items: ["“Orchid” · us-east-1"],
        more: false,
      });
    }
    await change("supabase", 403, undefined, {
      headers: { origin: "https://foreign.test" },
    });
    await checkRead(owner, "synthetic-replacement");
    expect(await getCloudBindings(owner, "supabase")).toEqual(after);
    // Exercise the opt-in status read through the real encrypted Corsair binding.
    fetch.mockResolvedValueOnce(
      Response.json(
        Array.from({ length: 6 }, (_, i) => ({
          ref: String.fromCharCode(97 + i).repeat(20),
          name: "Project " + (i + 1),
          region: "us-east-1",
          status: "RESTORING",
          database: { host: "hidden.test" },
        })),
      ),
    );
    const projects = getCloudTenant(owner, "supabase");
    expect(await projects.api.items.list({ page: 2, statuses: true })).toEqual({
      items: ["“Project 6” · us-east-1 · RESTORING"],
      more: false,
    });
    expect(fetch).toHaveBeenLastCalledWith(
      "https://api.supabase.com/v1/projects",
      expect.objectContaining({ method: "GET" }),
    );
    // Use the same read permission and filter before taking the second page.
    const calls = fetch.mock.calls.length;
    fetch.mockResolvedValueOnce(
      Response.json(
        Array.from({ length: 12 }, (_, i) => ({
          ref: String.fromCharCode(97 + i).repeat(20),
          name: "Project " + (i + 1),
          region: i % 2 ? "ap-south-1" : "us-east-1",
          status: "ACTIVE_HEALTHY",
        })),
      ),
    );
    expect(
      await projects.api.items.list({ region: "ap-south-1", page: 2 }),
    ).toStrictEqual({
      items: ["“Project 12” · ap-south-1"],
      more: false,
    });
    expect(fetch).toHaveBeenCalledTimes(calls + 1);
    const supabaseRead = [
      "https://api.supabase.com/v1/projects",
      {
        method: "GET",
        headers: { Authorization: "Bearer synthetic-replacement" },
      },
    ];
    expect(fetch.mock.calls[calls]).toMatchObject(supabaseRead);
    // A shared name must not select the first organization or require admin access.
    const sameName = [
      { organization_id: "private-a", region: "us-east-1", status: "INACTIVE" },
      {
        organization_id: "private-b",
        region: "ap-south-1",
        status: "RESTORING",
      },
    ].map((row, i) => ({
      ...row,
      name: "Orchid API",
      ref: (i ? "b" : "a").repeat(20),
    }));
    const named = { projectName: "Orchid API" };
    fetch.mockResolvedValueOnce(Response.json(sameName));
    expect(await projects.api.items.list(named)).toStrictEqual({
      failure: "ambiguous_project",
    });
    expect(fetch).toHaveBeenCalledTimes(calls + 2);
    expect(fetch.mock.calls[calls + 1]).toMatchObject(supabaseRead);
    fetch.mockResolvedValueOnce(Response.json(sameName));
    expect(
      await projects.api.items.list({ ...named, region: "ap-south-1" }),
    ).toStrictEqual({
      items: ["“Orchid API” · ap-south-1 · RESTORING"],
      more: false,
    });
    expect(fetch).toHaveBeenCalledTimes(calls + 3);
    expect(fetch.mock.calls[calls + 2]).toMatchObject(supabaseRead);
    fetch.mockResolvedValueOnce(Response.json(sameName));
    expect(
      await projects.api.items.list({ summary: true, region: "ap-south-1" }),
    ).toStrictEqual({
      total: 1,
      region: "ap-south-1",
      counts: { RESTORING: 1 },
    });
    expect(fetch).toHaveBeenCalledTimes(calls + 4);
    expect(fetch.mock.calls[calls + 3]).toMatchObject(supabaseRead);
    fetch.mockResolvedValueOnce(Response.json(sameName));
    expect(
      await projects.api.items.list({
        projectStatus: "RESTORING",
        region: "ap-south-1",
      }),
    ).toStrictEqual({
      items: ["“Orchid API” · ap-south-1 · RESTORING"],
      more: false,
    });
    expect(fetch).toHaveBeenCalledTimes(calls + 5);
    expect(fetch.mock.calls[calls + 4]).toMatchObject(supabaseRead);
    fetch.mockResolvedValueOnce(
      Response.json(sameName.map((row) => ({ ...row, name: "क़िला API" }))),
    );
    expect(
      await projects.api.items.list({
        projectName: "क़िला api",
        region: "ap-south-1",
      }),
    ).toStrictEqual({
      items: ["“क़िला API” · ap-south-1 · RESTORING"],
      more: false,
    });
    expect(fetch).toHaveBeenCalledTimes(calls + 6);
    expect(fetch.mock.calls[calls + 5]).toMatchObject(supabaseRead);
    const projectRef = "b".repeat(20);
    fetch.mockResolvedValueOnce(
      Response.json(sameName.map((row) => ({ ...row, region: "ap-south-1" }))),
    );
    expect(await projects.api.items.list({ projectRef })).toStrictEqual({
      projectRef,
      project: { region: "ap-south-1", status: "RESTORING" },
    });
    expect(fetch).toHaveBeenCalledTimes(calls + 7);
    expect(fetch.mock.calls[calls + 6]).toMatchObject(supabaseRead);
    fetch.mockResolvedValueOnce(
      Response.json([
        sameName[0],
        { ...sameName[1], status: "RESTORE_FAILED" },
      ]),
    );
    expect(
      await projects.api.items.list({ projectStatus: "unhealthy or failed" }),
    ).toStrictEqual({
      items: ["“Orchid API” · ap-south-1 · RESTORE_FAILED"],
      more: false,
    });
    expect(fetch).toHaveBeenCalledTimes(calls + 8);
    expect(fetch.mock.calls[calls + 7]).toMatchObject(supabaseRead);
    fetch.mockResolvedValueOnce(Response.json(sameName));
    expect(
      await projects.api.items.list({
        supabaseRegionCounts: true,
        projectStatus: "RESTORING",
      }),
    ).toStrictEqual({
      projectStatus: "RESTORING",
      total: 1,
      counts: { "ap-south-1": 1 },
    });
    expect(fetch).toHaveBeenCalledTimes(calls + 9);
    expect(fetch.mock.calls[calls + 8]).toMatchObject(supabaseRead);
    fetch.mockResolvedValueOnce(
      Response.json([
        { ...sameName[0], status: "ACTIVE_UNHEALTHY" },
        { ...sameName[1], status: "PAUSE_FAILED" },
      ]),
    );
    expect(
      await projects.api.items.list({ projectStatus: "failed operations" }),
    ).toStrictEqual({
      items: ["“Orchid API” · ap-south-1 · PAUSE_FAILED"],
      more: false,
    });
    expect(fetch).toHaveBeenCalledTimes(calls + 10);
    expect(fetch.mock.calls[calls + 9]).toMatchObject(supabaseRead);
    fetch.mockResolvedValueOnce(Response.json(sameName));
    const scope = { region: "ap-south-1", projectStatus: "RESTORING" } as const;
    const counted = await projects.api.items.list({
      supabaseCount: true,
      ...scope,
    });
    expect(counted).toStrictEqual({
      total: 1,
      ...scope,
      supabaseAnchor: expect.stringMatching(/^[a-f0-9]{64}$/) as unknown,
    });
    if (!("supabaseAnchor" in counted) || !counted.supabaseAnchor)
      throw Error("Missing match set");
    const { supabaseAnchor } = counted;
    fetch.mockResolvedValueOnce(Response.json(sameName));
    expect(
      await projects.api.items.list({ ...scope, supabaseAnchor }),
    ).toStrictEqual({
      items: ["“Orchid API” · ap-south-1 · RESTORING"],
      more: false,
      supabaseAnchor,
    });
    expect(fetch).toHaveBeenCalledTimes(calls + 12);
    expect(fetch.mock.calls[calls + 10]).toMatchObject(supabaseRead);
    expect(fetch.mock.calls[calls + 11]).toMatchObject(supabaseRead);
    // Use only the organization in the owner's encrypted Neon binding.
    fetch.mockResolvedValueOnce(
      Response.json({
        projects: [
          {
            id: "hidden-id",
            name: "Orchid API",
            region_id: "aws-us-east-1",
            org_id: "org-private",
          },
        ],
      }),
    );
    const neon = getCloudTenant(owner, "neon");
    expect(await neon.api.items.list({ search: "Orchid API" })).toEqual({
      items: ["“Orchid API” · aws-us-east-1"],
      more: false,
    });
    expect(fetch).toHaveBeenLastCalledWith(
      "https://console.neon.tech/api/v2/projects?limit=6&org_id=org-private&search=Orchid%20API",
      expect.objectContaining({ method: "GET" }),
    );
    const six = Array.from({ length: 6 }, (_, i) => ({
      name: "Orchid API " + (i + 1),
      id: "private-id-" + i,
      region_id: "aws-us-east-1",
      org_id: "org-private",
    }));
    fetch.mockResolvedValueOnce(
      Response.json({ projects: [{ ...six[0], pg_version: 17 }] }),
    );
    expect(await neon.api.items.list({ neonVersions: true })).toStrictEqual({
      items: ["“Orchid API 1” · aws-us-east-1"],
      more: false,
      pgVersions: [17],
    });
    expect(fetch.mock.calls.at(-1)).toMatchObject([
      "https://console.neon.tech/api/v2/projects?limit=6&org_id=org-private",
      { method: "GET", headers: { Authorization: "Bearer " + first.token } },
    ]);
    const versionedProjects = {
      projects: six.map((p, i) => ({ ...p, pg_version: i < 2 ? 16 : 17 })),
    };
    fetch.mockResolvedValueOnce(Response.json(versionedProjects));
    expect(
      await neon.api.items.list({ neonVersionCounts: true }),
    ).toStrictEqual({
      versionCounts: { "16": 2, "17": 4 },
      total: 6,
      atLeast: false,
    });
    expect(fetch.mock.calls.at(-1)).toMatchObject([
      "https://console.neon.tech/api/v2/projects?limit=25&org_id=org-private",
      { method: "GET", headers: { Authorization: "Bearer " + first.token } },
    ]);
    fetch.mockResolvedValueOnce(Response.json(versionedProjects));
    expect(
      await neon.api.items.list({ neonCount: true, neonMajor: 16 }),
    ).toStrictEqual({ neonMajor: 16, matches: 2, total: 6, atLeast: false });
    expect(fetch.mock.calls.at(-1)).toMatchObject([
      "https://console.neon.tech/api/v2/projects?limit=25&org_id=org-private",
      { method: "GET", headers: { Authorization: "Bearer " + first.token } },
    ]);
    const neonRegion = "aws-ap-southeast-1";
    const beforeRegional = fetch.mock.calls.length;
    const mixedRegions = {
      projects: versionedProjects.projects.map((p, i) =>
        i % 2 ? { ...p, region_id: neonRegion } : p,
      ),
    };
    fetch.mockResolvedValueOnce(Response.json(mixedRegions));
    expect(
      await neon.api.items.list({ neonVersionCounts: true, neonRegion }),
    ).toStrictEqual({
      neonRegion,
      versionCounts: { "16": 1, "17": 2 },
      matches: 3,
      total: 6,
      atLeast: false,
    });
    expect(fetch).toHaveBeenCalledTimes(beforeRegional + 1);
    expect(fetch.mock.calls.at(-1)).toMatchObject([
      "https://console.neon.tech/api/v2/projects?limit=25&org_id=org-private",
      { method: "GET", headers: { Authorization: "Bearer " + first.token } },
    ]);
    fetch.mockResolvedValueOnce(Response.json(mixedRegions));
    expect(
      await neon.api.items.list({ neonCount: true, neonMajor: 16, neonRegion }),
    ).toStrictEqual({ neonRegion, neonMajor: 16, matches: 1, total: 6, atLeast: false });
    expect(fetch.mock.calls.at(-1)).toMatchObject([
      "https://console.neon.tech/api/v2/projects?limit=25&org_id=org-private",
      { method: "GET", headers: { Authorization: "Bearer " + first.token } },
    ]);
    const full = Array.from({ length: 25 }, (_, i) => ({
      ...six[0],
      id: "project-" + i,
    }));
    fetch
      .mockResolvedValueOnce(
        Response.json({
          projects: full,
          pagination: { cursor: "private-cursor" },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          projects: [],
          pagination: { cursor: "private-cursor" },
        }),
      );
    expect(
      await neon.api.items.list({ neonCount: true, search: "Orchid API" }),
    ).toMatchObject({
      total: 25,
      atLeast: false,
      secondPage: true,
    });
    expect(fetch.mock.calls.at(-1)).toMatchObject([
      "https://console.neon.tech/api/v2/projects?limit=25&org_id=org-private&search=Orchid%20API&cursor=private-cursor",
      { method: "GET", headers: { Authorization: "Bearer " + first.token } },
    ]);
    // The saved organization and original filter apply to both reads.
    fetch.mockResolvedValueOnce(Response.json({ projects: six }));
    const query = { search: "Orchid API" };
    const chunk = await neon.api.items.list(query);
    if (!("neonAnchor" in chunk) || !chunk.neonAnchor)
      throw Error("No next page");
    fetch.mockResolvedValueOnce(Response.json({ projects: six }));
    expect(
      await neon.api.items.list({ ...query, neonAnchor: chunk.neonAnchor }),
    ).toStrictEqual({
      items: ["“Orchid API 6” · aws-us-east-1"],
      more: false,
    });
    expect(fetch.mock.calls.at(-1)).toMatchObject([
      "https://console.neon.tech/api/v2/projects?limit=11&org_id=org-private&search=Orchid%20API",
      {
        method: "GET",
        headers: { Authorization: "Bearer " + first.token },
      },
    ]);
    await change("supabase", 204);
    await change("supabase", 204);
    expect(await isConnected(ref, "supabase")).toBe(false);
    expect(await getCloudStatus(owner)).not.toContain("supabase");
    expect(await getCloudStatus(other)).toEqual(["supabase"]);
    expect(
      await getCloudTenant(owner, "supabase").keys.get_api_key(),
    ).toBeNull();
    await checkRead(other, "synthetic-other");
    expect(fetch).toHaveBeenCalledTimes(28);

    fetch.mockClear();
    const stripeProductId = "prod_Orchid7x";
    fetch.mockResolvedValueOnce(
      Response.json({
        object: "product",
        id: stripeProductId,
        active: false,
        livemode: false,
        name: "private",
        metadata: { private: "hidden" },
      }),
    );
    const stripe = getCloudTenant(owner, "stripe");
    expect(await stripe.api.items.list({ stripeProductId })).toStrictEqual({
      stripeProductId,
      active: false,
      livemode: false,
    });
    expect(fetch.mock.calls).toMatchObject([
      [
        "https://api.stripe.com/v1/products/" + stripeProductId,
        {
          method: "GET",
          headers: { Authorization: "Bearer rk_test_synthetic" },
        },
      ],
    ]);

    fetch.mockClear();
    const active = Array.from({ length: 6 }, (_, i) => ({
      object: "product",
      id: "prod_Test" + i,
      name: "Item " + (i + 1),
      active: true,
      livemode: false,
    }));
    for (let i = 0; i < 2; i++)
      fetch.mockResolvedValueOnce(
        Response.json({ object: "list", data: active, has_more: false }),
      );
    const catalog = await stripe.api.items.list({});
    if (!("stripeAnchor" in catalog) || !catalog.stripeAnchor)
      throw Error("Expected a verified Stripe continuation");
    expect(
      await stripe.api.items.list({ stripeAnchor: catalog.stripeAnchor }),
    ).toStrictEqual({ items: ["“Item 6”"], more: false });
    expect(fetch.mock.calls).toMatchObject(
      [6, 11].map((limit) => [
        "https://api.stripe.com/v1/products?active=true&limit=" + limit,
        { method: "GET", headers: { Authorization: "Bearer rk_test_synthetic" } },
      ]),
    );

    fetch.mockClear();
    fetch.mockResolvedValueOnce(
      Response.json({
        projects: six,
        pagination: { cursor: "private" },
        unavailable_project_ids: [],
      }),
    );
    fetch.mockResolvedValueOnce(Response.json({ projects: six }));
    expect(await neon.api.items.list({ neonRegionCounts: true })).toStrictEqual(
      {
        total: 6,
        counts: { "aws-us-east-1": 6 },
        atLeast: false,
      },
    );
    expect(await neon.api.items.list({ neonCount: true })).toStrictEqual({
      total: 6,
      atLeast: false,
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const call of fetch.mock.calls)
      expect(call).toMatchObject([
        "https://console.neon.tech/api/v2/projects?limit=25&org_id=org-private",
        { method: "GET", headers: { Authorization: "Bearer " + first.token } },
      ]);

    fetch.mockClear();
    fetch.mockResolvedValueOnce(Response.json({ projects: six }));
    expect(
      await neon.api.items.list({ ...query, neonCount: true }),
    ).toStrictEqual({
      total: 6,
      atLeast: false,
      searchDigest: createHash("sha256").update(query.search).digest("hex"),
    });
    fetch.mockResolvedValueOnce(Response.json({ projects: six }));
    expect(
      await neon.api.items.list({ ...query, neonRegionCounts: true }),
    ).toStrictEqual({
      total: 6,
      atLeast: false,
      counts: { "aws-us-east-1": 6 },
      searchDigest: createHash("sha256").update(query.search).digest("hex"),
    });
    fetch.mockResolvedValueOnce(
      Response.json({
        projects: six.map((p, i) => ({ ...p, pg_version: i < 2 ? 16 : 17 })),
      }),
    );
    expect(
      await neon.api.items.list({ ...query, neonVersionCounts: true }),
    ).toStrictEqual({
      total: 6,
      atLeast: false,
      versionCounts: { "16": 2, "17": 4 },
      searchDigest: createHash("sha256").update(query.search).digest("hex"),
    });
    expect(fetch).toHaveBeenCalledTimes(3);
    for (const call of fetch.mock.calls)
      expect(call).toMatchObject([
        "https://console.neon.tech/api/v2/projects?limit=25&org_id=org-private&search=Orchid%20API",
        { method: "GET", headers: { Authorization: "Bearer " + first.token } },
      ]);

    fetch.mockClear();
    fetch.mockResolvedValueOnce(
      Response.json({
        incident: {
          incident_number: 1763,
          status: "resolved",
          title: "private",
        },
      }),
    );
    const pagerDuty = getCloudTenant(owner, "pagerduty");
    expect(
      await pagerDuty.api.items.list({ incidentNumber: 1763 }),
    ).toStrictEqual({
      items: ["#1763 · resolved"],
      more: false,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]).toMatchObject([
      "https://api.pagerduty.com/incidents/1763",
      {
        method: "GET",
        headers: { Authorization: "Token token=" + first.token },
      },
    ]);

    fetch.mockClear();
    fetch.mockResolvedValueOnce(
      Response.json({
        incidents: [
          {
            incident_number: 1763,
            status: "triggered",
            urgency: "high",
            title: "private",
          },
        ],
        more: false,
      }),
    );
    const filter = { incidentStatus: "open", incidentUrgency: "high" } as const;
    expect(await pagerDuty.api.items.list(filter)).toStrictEqual({
      ...filter,
      items: ["#1763 · triggered"],
      more: false,
    });
    expect(fetch.mock.calls).toMatchObject([
      [
        "https://api.pagerduty.com/incidents?limit=6&sort_by=created_at:desc&statuses%5B%5D=triggered&statuses%5B%5D=acknowledged&urgencies%5B%5D=high",
        {
          method: "GET",
          headers: { Authorization: "Token token=" + first.token },
        },
      ],
    ]);

    const incidents = Array.from({ length: 6 }, (_, i) => ({
      incident_number: 1763 - i,
      status: "triggered",
      urgency: "high",
    }));
    fetch.mockResolvedValueOnce(Response.json({ incidents, more: false }));
    const result = await pagerDuty.api.items.list(filter);
    if (!("incidentAnchor" in result) || !result.incidentAnchor)
      throw Error("Expected a PagerDuty continuation");
    fetch.mockResolvedValueOnce(Response.json({ incidents, more: false }));
    const next = { ...filter, incidentAnchor: result.incidentAnchor };
    expect(await pagerDuty.api.items.list(next)).toStrictEqual({
      ...next,
      incidentOffset: 5,
      items: ["#1758 · triggered"],
      more: false,
    });
    expect(fetch.mock.calls.at(-1)).toMatchObject([
      "https://api.pagerduty.com/incidents?limit=10&sort_by=created_at:desc&statuses%5B%5D=triggered&statuses%5B%5D=acknowledged&urgencies%5B%5D=high",
      {
        method: "GET",
        headers: { Authorization: "Token token=" + first.token },
      },
    ]);

    fetch.mockClear();
    fetch.mockResolvedValueOnce(
      Response.json({
        success: true,
        result: [
          {
            name: "orchid.test",
            status: "active",
            account: { name: "private" },
          },
        ],
        result_info: { page: 1, count: 1, per_page: 5, total_count: 1 },
      }),
    );
    expect(
      await zones.api.items.list({ zoneName: "orchid.test" }),
    ).toStrictEqual({
      items: ["“orchid.test” · active"],
      more: false,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]).toMatchObject([
      "https://api.cloudflare.com/client/v4/zones?page=1&per_page=5&order=name&direction=asc&name=orchid.test",
      { method: "GET", headers: { Authorization: "Bearer " + first.token } },
    ]);

    fetch.mockClear();
    const zoneAccountId = "a1".repeat(16);
    const scopedZone = { zoneName: "orchid.test", zoneAccountId };
    fetch.mockResolvedValueOnce(
      Response.json({
        success: true,
        result: [
          {
            name: scopedZone.zoneName,
            status: "pending",
            account: { id: zoneAccountId, name: "private" },
          },
        ],
        result_info: { page: 1, count: 1, per_page: 5, total_count: 91 },
      }),
    );
    expect(await zones.api.items.list(scopedZone)).toStrictEqual({
      ...scopedZone,
      status: "pending",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]).toMatchObject([
      "https://api.cloudflare.com/client/v4/zones?page=1&per_page=5&order=name&direction=asc&name=orchid.test&account.id=" +
        zoneAccountId,
      { method: "GET", headers: { Authorization: "Bearer " + first.token } },
    ]);

    for (const zonePause of [true, "withStatus"] as const) {
      fetch.mockClear();
      fetch.mockResolvedValueOnce(
        Response.json({
          success: true,
          result: [
            {
              name: scopedZone.zoneName,
              status: "active",
              paused: true,
              account: { id: zoneAccountId, name: "private" },
            },
          ],
        }),
      );
      expect(
        await zones.api.items.list({ ...scopedZone, zonePause }),
      ).toStrictEqual({
        ...scopedZone,
        paused: true,
        ...(zonePause === "withStatus" && { status: "active" }),
      });
      expect(fetch.mock.calls).toMatchObject([
        [
          "https://api.cloudflare.com/client/v4/zones?page=1&per_page=5&order=name&direction=asc&name=orchid.test&account.id=" +
            zoneAccountId,
          {
            method: "GET",
            headers: { Authorization: "Bearer " + first.token },
          },
        ],
      ]);
    }

    for (const zoneNameservers of [
      "withStatus",
      "withStatusAndPause",
    ] as const) {
      fetch.mockClear();
      const nameservers = ["alpha.ns.cloudflare.com", "beta.ns.cloudflare.com"];
      fetch.mockResolvedValueOnce(
        Response.json({
          success: true,
          result: [
            {
              name: scopedZone.zoneName,
              type: "full",
              status: "pending",
              paused: false,
              name_servers: nameservers,
              original_name_servers: ["legacy.test"],
              account: { id: zoneAccountId, name: "private" },
            },
          ],
        }),
      );
      expect(
        await zones.api.items.list({ ...scopedZone, zoneNameservers }),
      ).toStrictEqual({
        ...scopedZone,
        status: "pending",
        nameservers,
        ...(zoneNameservers === "withStatusAndPause" && { paused: false }),
      });
      expect(fetch.mock.calls).toMatchObject([
        [
          "https://api.cloudflare.com/client/v4/zones?page=1&per_page=5&order=name&direction=asc&name=orchid.test&account.id=" +
            zoneAccountId,
          {
            method: "GET",
            headers: { Authorization: "Bearer " + first.token },
          },
        ],
      ]);
    }

    fetch.mockClear();
    const accountSummary = { zoneAccountId, zoneSummary: true } as const;
    fetch.mockResolvedValueOnce(
      Response.json({
        success: true,
        result: [true, false].map((paused, i) => ({
          id: (i ? "a" : "b").repeat(32),
          name: i ? "hidden.test" : "orchid.test",
          status: "active",
          paused,
          account: { id: zoneAccountId },
        })),
        result_info: { page: 1, count: 2, per_page: 50, total_count: 91 },
      }),
    );
    expect(
      await zones.api.items.list({ zonePauseList: true, zoneAccountId }),
    ).toStrictEqual({
      zoneAccountId,
      checked: 2,
      partial: false,
      paused: 1,
      names: ["orchid.test"],
    });
    fetch.mockResolvedValueOnce(
      Response.json({
        success: true,
        result: [
          {
            id: "b".repeat(32),
            name: "private.test",
            status: "pending",
            account: { id: zoneAccountId },
          },
        ],
        result_info: { page: 1, count: 1, per_page: 50, total_count: 91 },
      }),
    );
    expect(await zones.api.items.list(accountSummary)).toStrictEqual({
      zoneAccountId,
      checked: 1,
      partial: false,
      counts: { active: 0, pending: 1, initializing: 0, moved: 0 },
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const call of fetch.mock.calls)
      expect(call).toMatchObject([
        "https://api.cloudflare.com/client/v4/zones?page=1&per_page=50&order=name&direction=asc&account.id=" +
          zoneAccountId,
        { method: "GET", headers: { Authorization: "Bearer " + first.token } },
      ]);

    fetch.mockClear();
    fetch.mockResolvedValueOnce(
      Response.json({
        success: true,
        result: [
          {
            id: "a".repeat(32),
            name: "private.test",
            status: "pending",
            account: { id: zoneAccountId },
          },
        ],
        result_info: { page: 1, count: 1, per_page: 50, total_count: 91 },
      }),
    );
    expect(
      await zones.api.items.list({
        zoneCount: true,
        status: "pending",
        zoneAccountId,
      }),
    ).toStrictEqual({
      zoneAccountId,
      status: "pending",
      total: 1,
      atLeast: false,
    });
    expect(fetch.mock.calls).toMatchObject([
      [
        "https://api.cloudflare.com/client/v4/zones?page=1&per_page=50&order=name&direction=asc&status=pending&account.id=" +
          zoneAccountId +
          "&match=all",
        { method: "GET", headers: { Authorization: "Bearer " + first.token } },
      ],
    ]);

    fetch.mockClear();
    fetch.mockResolvedValueOnce(
      Response.json({
        success: true,
        result: [],
        result_info: { page: 1, count: 0, per_page: 50, total_count: 91 },
      }),
    );
    expect(
      await zones.api.items.list({ zoneCount: true, status: "pending" }),
    ).toStrictEqual({ total: 0, status: "pending", atLeast: false });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]).toMatchObject([
      "https://api.cloudflare.com/client/v4/zones?page=1&per_page=50&order=name&direction=asc&status=pending",
      { method: "GET", headers: { Authorization: "Bearer " + first.token } },
    ]);

    fetch.mockClear();
    fetch.mockResolvedValueOnce(
      Response.json({
        success: true,
        result: [
          { id: "a".repeat(32), name: "private.test", status: "active" },
        ],
        result_info: { page: 1, count: 1, per_page: 50, total_count: 1 },
      }),
    );
    expect(await zones.api.items.list({ zoneSummary: true })).toStrictEqual({
      checked: 1,
      partial: false,
      counts: { active: 1, pending: 0, initializing: 0, moved: 0 },
    });
    expect(fetch.mock.calls).toMatchObject([
      [
        "https://api.cloudflare.com/client/v4/zones?page=1&per_page=50&order=name&direction=asc",
        { method: "GET", headers: { Authorization: "Bearer " + first.token } },
      ],
    ]);

    fetch.mockClear();
    fetch.mockResolvedValueOnce(
      Response.json({
        notes: [
          {
            id: "not_1d3tmYTlCICgjy",
            object: "note",
            title: "Orchid",
            owner: { name: null, email: "synthetic@example.test" },
            created_at: "2026-12-21T12:00:00Z",
            updated_at: "2026-12-21T12:15:00Z",
            deleted_at: null,
          },
        ],
        hasMore: false,
        cursor: null,
      }),
    );
    const granola = getCloudTenant(owner, "granola");
    expect(await granola.api.items.list({})).toStrictEqual({
      items: ["“Orchid”"],
      more: false,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]).toMatchObject([
      "https://public-api.granola.ai/v1/notes?page_size=5",
      {
        method: "GET",
        headers: { Authorization: "Bearer " + credentials.granola.token },
      },
    ]);

    const notes = Array.from({ length: 6 }, (_, i) => ({
      id: "not_" + String(i).padStart(14, "0"),
      object: "note",
      title: "Meeting " + (i + 1),
      deleted_at: null,
    }));
    fetch.mockClear();
    fetch
      .mockResolvedValueOnce(
        Response.json({
          notes: notes.slice(0, 5),
          hasMore: true,
          cursor: "private",
        }),
      )
      .mockResolvedValueOnce(
        Response.json({ notes, hasMore: false, cursor: null }),
      );
    const start = await granola.api.items.list({});
    if (!("granolaAnchor" in start) || !start.granolaAnchor)
      throw Error("Missing Granola continuation");
    expect(
      await granola.api.items.list({ granolaAnchor: start.granolaAnchor }),
    ).toStrictEqual({
      items: ["“Meeting 6”"],
      more: false,
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]).toMatchObject([
      "https://public-api.granola.ai/v1/notes?page_size=10",
      {
        method: "GET",
        headers: { Authorization: "Bearer " + credentials.granola.token },
      },
    ]);
    const granolaWindow = {
      start: "2027-03-14T05:00:00.000Z",
      end: "2027-03-15T04:00:00.000Z",
    };
    fetch.mockClear();
    fetch.mockResolvedValueOnce(
      Response.json({
        notes: [
          { ...notes[0], created_at: granolaWindow.end },
          { ...notes[1], created_at: granolaWindow.start },
        ],
        hasMore: false,
        cursor: null,
      }),
    );
    expect(await granola.api.items.list({ granolaWindow })).toStrictEqual({
      items: ["“Meeting 2”"],
      more: false,
      granolaWindow,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]).toMatchObject([
      "https://public-api.granola.ai/v1/notes?page_size=8&created_after=2027-03-14T04%3A59%3A59.999Z&created_before=2027-03-15T04%3A00%3A00.000Z",
      {
        method: "GET",
        headers: { Authorization: "Bearer " + credentials.granola.token },
      },
    ]);
    fetch.mockClear();
    const dated = notes.map((row) => ({
      ...row,
      created_at: granolaWindow.start,
    }));
    fetch.mockImplementation(async () =>
      Response.json({ notes: dated, hasMore: false, cursor: null }),
    );
    const partial = await granola.api.items.list({ granolaWindow });
    if (!("granolaAnchor" in partial) || !partial.granolaAnchor)
      throw Error("Missing dated Granola continuation");
    expect(
      await granola.api.items.list({
        granolaWindow,
        granolaAnchor: partial.granolaAnchor,
      }),
    ).toStrictEqual({ items: ["“Meeting 6”"], more: false, granolaWindow });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]).toMatchObject([
      "https://public-api.granola.ai/v1/notes?page_size=13&created_after=2027-03-14T04%3A59%3A59.999Z&created_before=2027-03-15T04%3A00%3A00.000Z",
      {
        method: "GET",
        headers: { Authorization: "Bearer " + credentials.granola.token },
      },
    ]);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.doUnmock("@/env");
    await pool
      .query("DROP SCHEMA IF EXISTS " + schema + " CASCADE")
      .finally(() => pool.end());
  }
}, 30000);
