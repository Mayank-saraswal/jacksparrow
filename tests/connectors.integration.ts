import { createHash, randomBytes, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import https, { request as sdkRequest } from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { Readable } from "node:stream";
import { Pool } from "pg";
import { createCorsair } from "corsair";
import { setupCorsair } from "corsair/setup";
import { decodeOAuthState } from "corsair/oauth";
import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { developerReaders } from "@/server/plugins/developer-read";
import { googleReaders, workspaceScopes } from "@/server/plugins/google-read";
import {
  microsoftReaders,
  microsoftScopes,
} from "@/server/plugins/microsoft-read";

vi.mock("@/server/privacy/connection",()=>({beginConnection:async()=>session.epoch,connectionProof:async()=>session.epoch,connectionGrant:async()=>"fixture-grant"}));
const session = vi.hoisted(() => ({epoch:"initial", userId: "test-owner", orgId: null }));
vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({ auth: () => session }));
vi.mock("@/env", () => ({
  env: { NODE_ENV: "test", APP_URL: "https://app.example.test" },
}));
vi.mock("@/server/billing/entitlements", () => ({}));
vi.mock("@/server/db", () => ({ db: {} }));
const send = vi.hoisted(() => vi.fn());
vi.mock("@/inngest/client", () => ({ inngest: { send } }));

// Corsair exchanges the code via node:https, independently of the readers'
// fetch calls. Only a matching synthetic exchange can return an access token.
function tokenExchange(plugin: string, callback: string) {
  const request = (
    options: https.RequestOptions,
    respond: (response: Readable) => void,
  ) => {
    const tenant = plugin === "powerbi" ? "organizations" : "common";
    expect(options).toMatchObject({
      method: "POST",
      hostname: "login.microsoftonline.com",
      path: `/${tenant}/oauth2/v2.0/token`,
    });
    let body = "";
    return Object.assign(new EventEmitter(), {
      write(chunk: string) {
        body += chunk;
      },
      end() {
        expect(Object.fromEntries(new URLSearchParams(body))).toMatchObject({
          code: "fixture",
          grant_type: "authorization_code",
          redirect_uri: callback,
          client_id: "test-client",
        });
        const data = JSON.stringify({
          access_token: "fixture-" + plugin,
          refresh_token: "refresh-" + plugin,
          expires_in: 3600,
        });
        respond(Object.assign(Readable.from([data]), { statusCode: 200 }));
      },
    });
  };
  return request as unknown as typeof https.request;
}

const developerScopes = {
  github: "",
  vercel: "",
  railway: "openid project:viewer offline_access",
};
const installation = {
  installation_id: "icfg_Synthetic123",
  team_id: "team_Synthetic123",
  token_type: "Bearer",
  expires_in: 3600,
  scope: "read:deployment",
};
const basic =
  "Basic " + Buffer.from("test-client:synthetic").toString("base64");
const vercelToken = "https://api.vercel.com/v2/oauth/access_token";

function developerExchange(plugin: string, redirect: URL) {
  return async (url: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(url, init);
    expect(req.method).toBe("POST");
    expect(req.headers.get("content-type")).toContain(
      "application/x-www-form-urlencoded",
    );
    const form = new URLSearchParams(await req.text());
    expect(form.get("code")).toBe("fixture");
    if (plugin === "railway")
      expect(req.headers.get("authorization")).toBe(basic);
    else {
      expect(form.get("client_id")).toBe("test-client");
      expect(form.get("client_secret")).toBe("synthetic");
    }
    if (plugin === "vercel") {
      expect(req.url).toBe(vercelToken);
      return Response.json({ ...installation, access_token: "initial-vercel" });
    }
    expect(form.get("redirect_uri")).toBe(
      redirect.searchParams.get("redirect_uri"),
    );
    const verifier = form.get("code_verifier")!;
    expect(verifier).toMatch(/^[A-Za-z0-9._~-]{43,128}$/);
    expect(createHash("sha256").update(verifier).digest("base64url")).toBe(
      redirect.searchParams.get("code_challenge"),
    );
    if (plugin === "github") {
      expect(req.url).toBe("https://github.com/login/oauth/access_token");
      return Response.json({
        access_token: "fixture-github",
        token_type: "bearer",
        scope: "",
      });
    }
    expect(req.url).toBe("https://backboard.railway.com/oauth/token");
    return Response.json({
      token_type: "Bearer",
      access_token: "fixture-railway",
      refresh_token: "refresh-railway",
      expires_in: 3600,
      scope: developerScopes.railway,
    });
  };
}

it("generates Google, Microsoft and developer Corsair OAuth redirects with read-only scopes, bound state and tenant checks", async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (
    !url ||
    !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w*$/.test(url)
  )
    throw Error("Loopback test database required");
  const schema = "oauth_" + randomUUID().replaceAll("-", "");
  const pool = new Pool({
    connectionString: url,
    options: "-c search_path=" + schema,
  });
  const exchange = vi.spyOn(https, "request").mockImplementation(() => {
    throw Error("Unexpected HTTPS request");
  });
  // Update the named ESM import used by the SDK as well as the default export.
  syncBuiltinESMExports();
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    throw Error("Unexpected fetch");
  });
  vi.stubGlobal("fetch", fetch);
  vi.stubEnv("VERCEL_READER_SLUG", "hedwigs-fixture");
  try {
    expect(sdkRequest).toBe(exchange);
    await pool.query("CREATE SCHEMA " + schema);
    const sql = readFileSync("prisma/neon/baseline.sql", "utf8");
    await pool.query(
      sql.slice(
        sql.indexOf('CREATE TABLE "corsair_integrations"'),
        sql.indexOf('CREATE TABLE "users"'),
      ),
    );
    const readers = [
      ...googleReaders(),
      ...microsoftReaders(),
      ...developerReaders(),
    ] as const;
    expect(microsoftScopes).toEqual({
      onedrive: "Files.Read",
      outlookcalendar: "Calendars.ReadBasic",
      powerbi: "https://analysis.windows.net/powerbi/api/Workspace.Read.All",
    });
    const scopes = {
      ...workspaceScopes,
      ...microsoftScopes,
      ...developerScopes,
    };
    const corsair = createCorsair({
      plugins: [...readers],
      database: pool,
      kek: randomBytes(32).toString("base64"),
      multiTenancy: true,
    });
    await setupCorsair(corsair, {
      credentials: Object.fromEntries(
        readers.map((p) => [
          p.id,
          { client_id: "test-client", client_secret: "synthetic" },
        ]),
      ),
    });
    vi.doMock("@/server/corsair", () => ({
      corsair,
      PLUGIN_FEATURE: {},
      USER_PLUGINS: Object.keys(scopes),
      ORG_PLUGINS: [],
      isSupportedPlugin: (id: string) => id in scopes,
      tenantId: (ref: { userId: string }) => ref.userId,
      parseTenantId: (id: string) => ({ kind: "user", userId: id }),
    }));
    const { GET } =
      await import("@/app/api/integrations/[plugin]/connect/route");
    const { GET: callback } =
      await import("@/app/api/integrations/[plugin]/callback/route");
    for (const [plugin, scope] of Object.entries(scopes)) {
      const path = "https://app.example.test/api/integrations/" + plugin;
      const params = Promise.resolve({ plugin });
      if (plugin === "vercel") {
        vi.stubEnv("VERCEL_READER_SLUG", "");
        const missing = await GET(new NextRequest(path + "/connect"), { params });
        expect(missing.status).toBe(503);
        expect(missing.headers.has("location")).toBe(false);
        vi.stubEnv("VERCEL_READER_SLUG", "hedwigs-fixture");
      }
      const result = await GET(new NextRequest(path + "/connect"), { params });
      const redirect = new URL(result.headers.get("location")!);
      const developer = plugin in developerScopes;
      if (plugin === "vercel") {
        expect(redirect.origin + redirect.pathname).toBe(
          "https://vercel.com/integrations/hedwigs-fixture/new",
        );
        expect([...redirect.searchParams.keys()]).toEqual(["state"]);
      } else if (developer) {
        expect(redirect.searchParams.get("code_challenge_method")).toBe("S256");
        expect(redirect.searchParams.get("code_challenge")).toMatch(
          /^[\w-]{43}$/,
        );
        if (plugin === "github") {
          expect(redirect.origin + redirect.pathname).toBe(
            "https://github.com/login/oauth/authorize",
          );
          expect(redirect.searchParams.has("scope")).toBe(false);
        } else {
          expect(redirect.origin + redirect.pathname).toBe(
            "https://backboard.railway.com/oauth/auth",
          );
          expect(redirect.searchParams.get("scope")).toBe(scope);
          expect(redirect.searchParams.get("prompt")).toBe("consent");
        }
      } else if (plugin in microsoftScopes) {
        const tenant = plugin === "powerbi" ? "organizations" : "common";
        expect(redirect.origin).toBe("https://login.microsoftonline.com");
        expect(redirect.pathname).toBe(`/${tenant}/oauth2/v2.0/authorize`);
        expect(redirect.searchParams.get("scope")?.split(" ").sort()).toEqual(
          ["offline_access", scope].sort(),
        );
      } else {
        expect(redirect.hostname).toBe("accounts.google.com");
        expect(redirect.searchParams.get("scope")).toBe(
          "https://www.googleapis.com/auth/" + scope,
        );
      }
      if (plugin !== "vercel")
        expect(redirect.searchParams.get("redirect_uri")).toBe(
          path + "/callback",
        );
      const state = redirect.searchParams.get("state")!;
      expect(result.cookies.get("oauth_state")?.value).toBe(state);
      expect(result.cookies.get("oauth_tenant")?.value).toBe(session.userId);
      expect(decodeOAuthState(state)).toMatchObject({
        plugin,
        tenantId: session.userId,
      });
      expect(
        (await GET(new NextRequest(path + "/connect?scope=org"), { params }))
          .status,
      ).toBe(403);
      const req = new NextRequest(
        path + "/callback?code=fixture&state=" + encodeURIComponent(state),
      );
      req.cookies.set("oauth_state", state);
      req.cookies.set("oauth_tenant", session.userId);
      const binding=result.cookies.get("oauth_authority")!;
      expect(binding.httpOnly).toBe(true);
      req.cookies.set("oauth_authority",binding.value);
      session.epoch="changed";
      expect(new URL((await callback(req,{params})).headers.get("location")!).searchParams.get("error")).toBe("not_authorized");
      session.epoch="initial";
      if (developer) {
        const proof = result.cookies.get("oauth_developer")!;
        expect(proof.httpOnly).toBe(true);
        const calls = fetch.mock.calls.length;
        for (const invalid of [
          undefined,
          "a".repeat(43) + "." + "b".repeat(43),
        ]) {
          if (invalid) req.cookies.set("oauth_developer", invalid);
          const refused = await callback(req, { params });
          const target = new URL(refused.headers.get("location")!);
          expect(target.searchParams.get("error")).toBe("invalid_grant");
        }
        expect(fetch).toHaveBeenCalledTimes(calls);
        req.cookies.set("oauth_developer", proof.value);
      }
      session.userId = "different-user";
      const rejected = await callback(req, { params });
      expect(
        new URL(rejected.headers.get("location")!).searchParams.get("error"),
      ).toBe("not_authorized");
      session.userId = "test-owner";
      if (developer) {
        // A callback must not bind unrestricted permissions or a missing installation.
        fetch.mockResolvedValueOnce(
          Response.json({
            token_type: "Bearer",
            access_token: "invalid-grant",
            ...(plugin === "railway" && {
              expires_in: 3600,
              refresh_token: "invalid-grant",
            }),
            scope:
              plugin === "github"
                ? "repo"
                : "openid project:editor offline_access",
          }),
        );
        const refused = await callback(req, { params });
        expect(
          new URL(refused.headers.get("location")!).searchParams.get("error"),
        ).toBe("invalid_grant");
        const bound = await pool.query(
          `SELECT 1 FROM corsair_integrations i JOIN corsair_accounts a ON a.integration_id = i.id
           WHERE i.name = $1 AND a.tenant_id = $2 AND a.config ? 'access_token'`,
          [plugin, session.userId],
        );
        expect(bound.rowCount).toBe(0);
        fetch.mockImplementationOnce(developerExchange(plugin, redirect));
        const accepted = await callback(req, { params });
        const location = new URL(accepted.headers.get("location")!);
        expect(location.searchParams.get("connected")).toBe(plugin);
        expect(accepted.cookies.get("oauth_developer")?.value).toBe("");
      } else if (plugin in microsoftScopes) {
        exchange.mockImplementationOnce(
          tokenExchange(plugin, path + "/callback"),
        );
        const accepted = await callback(req, { params });
        expect(
          new URL(accepted.headers.get("location")!).searchParams.get(
            "connected",
          ),
        ).toBe(plugin);
        expect(send).toHaveBeenLastCalledWith({
          name: "integration/connected",
          data: { clerkUserId: session.userId, tenantKind: "user", plugin,grant:"fixture-grant" },
        });
      }
    }
    expect(exchange).toHaveBeenCalledTimes(3);
    expect(send).toHaveBeenCalledTimes(3);
    expect(fetch).toHaveBeenCalledTimes(6);
    // Verify durable storage before the SDK reads the values back into the
    // per-tenant requests below. Never print even synthetic credential columns.
    const stored = await pool.query<{ name: string; encrypted: boolean }>(
      `SELECT i.name,
         (i.dek IS NOT NULL AND a.dek IS NOT NULL AND i.dek <> a.dek
         AND i.config ?& ARRAY['client_id','client_secret']
         AND a.config ? 'access_token'
         AND (i.config::text || a.config::text) !~ $2) AS encrypted
       FROM corsair_integrations i JOIN corsair_accounts a ON a.integration_id = i.id
       WHERE a.tenant_id = $1 AND i.name = ANY($3::text[]) ORDER BY i.name`,
      [
        session.userId,
        "test-client|synthetic|fixture-|refresh-|initial-vercel|icfg_|invalid-grant",
        Object.keys(developerScopes),
      ],
    );
    expect(stored.rows).toEqual(
      Object.keys(developerScopes)
        .sort()
        .map((name) => ({ name, encrypted: true })),
    );
    const status = (tenantId: string) =>
      corsair.manage.connectionStatus.get({ tenantId });
    const owner = await status(session.userId);
    const other = await status("different-user");
    const tenant = corsair.withTenant(session.userId);
    const window = {
      startDateTime: "2027-03-12T12:00:00.000Z",
      endDateTime: "2027-03-13T12:00:00.000Z",
    };
    const graph = "https://graph.microsoft.com/v1.0/me";
    const endpoints = {
      onedrive: graph + "/drive/root/children?$select=name,folder&$top=6",
      outlookcalendar:
        graph +
        "/calendarView?$select=subject,start,end,isCancelled&$orderby=start/dateTime&$top=6&" +
        new URLSearchParams(window).toString(),
      powerbi: "https://api.powerbi.com/v1.0/myorg/groups?$top=6",
    };
    // Read after all accounts are linked to catch last-token-wins bugs.
    for (const { id } of microsoftReaders()) {
      expect(owner[id]).toBe("connected");
      expect(other[id]).toBe("not_connected");
      const payload = { value: [{ name: "fixture " + id }] };
      fetch.mockImplementationOnce(async (url, init) => {
        expect(url).toBe(endpoints[id]);
        expect(init?.method).toBe("GET");
        expect(new Headers(init?.headers).get("Authorization")).toBe(
          "Bearer fixture-" + id,
        );
        return Response.json(payload);
      });
      const data =
        id === "outlookcalendar"
          ? await tenant.outlookcalendar.api.items.list(window)
          : await tenant[id].api.items.list({});
      expect(data).toEqual(payload);
    }
    const developerEndpoints = {
      github:
        "https://api.github.com/user/repos?affiliation=owner&sort=updated&direction=desc&per_page=6",
      vercel:
        "https://api.vercel.com/v7/deployments?limit=6&teamId=" +
        installation.team_id,
      railway: "https://backboard.railway.com/graphql/v2",
    };
    const payloads = {
      github: [{ full_name: "orbit/tools" }],
      vercel: { deployments: [{ name: "sample-web" }] },
      railway: { data: { externalWorkspaces: [] } },
    };
    for (const { id } of developerReaders()) {
      expect(owner[id]).toBe("connected");
      expect(other[id]).toBe("not_connected");
      if (id === "vercel") {
        expect(await tenant.vercel.keys.get_access_token()).toBe(
          installation.installation_id,
        );
        fetch.mockImplementationOnce(async (url, init) => {
          const req = new Request(url, init);
          expect(req.url).toBe(vercelToken);
          expect(req.method).toBe("POST");
          expect(req.headers.get("authorization")).toBe(basic);
          expect(
            Object.fromEntries(new URLSearchParams(await req.text())),
          ).toMatchObject({
            grant_type: "client_credentials",
            installation_id: installation.installation_id,
          });
          return Response.json({
            ...installation,
            access_token: "fixture-vercel",
          });
        });
      }
      fetch.mockImplementationOnce(async (url, init) => {
        const req = new Request(url, init);
        expect(req.url).toBe(developerEndpoints[id]);
        expect(req.headers.get("authorization")).toBe("Bearer fixture-" + id);
        expect(req.method).toBe(id === "railway" ? "POST" : "GET");
        if (id === "railway")
          expect(await req.json()).toEqual({
            query: "{ externalWorkspaces { projects { name } } }",
          });
        return Response.json(payloads[id]);
      });
      expect(await tenant[id].api.items.list({})).toEqual(payloads[id]);
    }
    expect(fetch).toHaveBeenCalledTimes(13);
    expect(exchange).toHaveBeenCalledTimes(3);
  } finally {
    exchange.mockRestore();
    syncBuiltinESMExports();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await pool.end();
    vi.doUnmock("@/server/corsair");
  }
}, 30000);
