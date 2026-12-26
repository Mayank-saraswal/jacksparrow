import { randomBytes, randomUUID } from "node:crypto";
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
import { googleReaders, workspaceScopes } from "@/server/plugins/google-read";
import {
  microsoftReaders,
  microsoftScopes,
} from "@/server/plugins/microsoft-read";

const session = vi.hoisted(() => ({ userId: "test-owner", orgId: null }));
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

it("generates Google and Microsoft Corsair OAuth redirects with read-only scopes, bound state and tenant checks", async () => {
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
    const readers = [...googleReaders(), ...microsoftReaders()] as const;
    expect(microsoftScopes).toEqual({
      onedrive: "Files.Read",
      outlookcalendar: "Calendars.ReadBasic",
      powerbi: "https://analysis.windows.net/powerbi/api/Workspace.Read.All",
    });
    const scopes = { ...workspaceScopes, ...microsoftScopes };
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
      const result = await GET(new NextRequest(path + "/connect"), { params });
      const redirect = new URL(result.headers.get("location")!);
      if (plugin in microsoftScopes) {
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
      session.userId = "different-user";
      const rejected = await callback(req, { params });
      expect(
        new URL(rejected.headers.get("location")!).searchParams.get("error"),
      ).toBe("not_authorized");
      session.userId = "test-owner";
      if (plugin in microsoftScopes) {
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
          data: { clerkUserId: session.userId, tenantKind: "user", plugin },
        });
      }
    }
    expect(exchange).toHaveBeenCalledTimes(3);
    expect(send).toHaveBeenCalledTimes(3);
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
    // Read after all three accounts are linked to catch last-token-wins bugs.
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
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(exchange).toHaveBeenCalledTimes(3);
  } finally {
    exchange.mockRestore();
    syncBuiltinESMExports();
    vi.unstubAllGlobals();
    await pool.end();
    vi.doUnmock("@/server/corsair");
  }
}, 30000);
