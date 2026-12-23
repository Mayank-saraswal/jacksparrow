import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { createCorsair } from "corsair";
import { setupCorsair } from "corsair/setup";
import { decodeOAuthState } from "corsair/oauth";
import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { googleReaders, workspaceScopes } from "@/server/plugins/google-read";

const session = vi.hoisted(() => ({ userId: "test-owner", orgId: null }));
vi.mock("@clerk/nextjs/server", () => ({ auth: () => session }));
vi.mock("@/env", () => ({
  env: { NODE_ENV: "test", APP_URL: "https://app.example.test" },
}));
vi.mock("@/server/billing/entitlements", () => ({}));
vi.mock("@/server/db", () => ({ db: {} }));
vi.mock("@/inngest/client", () => ({ inngest: {} }));

it("generates real Corsair OAuth redirects with read-only scopes, bound state and tenant checks", async () => {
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
  try {
    await pool.query("CREATE SCHEMA " + schema);
    const sql = readFileSync("prisma/neon/baseline.sql", "utf8");
    await pool.query(
      sql.slice(
        sql.indexOf('CREATE TABLE "corsair_integrations"'),
        sql.indexOf('CREATE TABLE "users"'),
      ),
    );
    const readers = googleReaders();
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
      USER_PLUGINS: Object.keys(workspaceScopes),
      ORG_PLUGINS: [],
      isSupportedPlugin: (id: string) => id in workspaceScopes,
      tenantId: (ref: { userId: string }) => ref.userId,
      parseTenantId: (id: string) => ({ kind: "user", userId: id }),
    }));
    const { GET } =
      await import("@/app/api/integrations/[plugin]/connect/route");
    const { GET: callback } =
      await import("@/app/api/integrations/[plugin]/callback/route");
    for (const [plugin, scope] of Object.entries(workspaceScopes)) {
      const path = "https://app.example.test/api/integrations/" + plugin;
      const params = Promise.resolve({ plugin });
      const result = await GET(new NextRequest(path + "/connect"), { params });
      const redirect = new URL(result.headers.get("location")!);
      expect(redirect.hostname).toBe("accounts.google.com");
      expect(redirect.searchParams.get("scope")).toBe(
        "https://www.googleapis.com/auth/" + scope,
      );
      expect(redirect.searchParams.get("redirect_uri")).toBe(
        path + "/callback",
      );
      const state = redirect.searchParams.get("state")!;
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
    }
  } finally {
    await pool.end();
    vi.doUnmock("@/server/corsair");
  }
}, 15000);
