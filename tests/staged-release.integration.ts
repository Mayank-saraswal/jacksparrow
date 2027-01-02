import { createHmac, randomBytes } from "node:crypto";
import { NextRequest, type NextFetchEvent } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import manifest from "../docs/inngest-release.json";

vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({
  env: { NODE_ENV: "production", APP_URL: "https://www.hedwigs.site" },
}));
vi.mock("@clerk/nextjs/server", () => ({
  clerkMiddleware: () => () => {
    throw Error("Unexpected sign-in");
  },
  createRouteMatcher: () => () => false,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("health-only candidate refuses app, intake, worker dispatch, sync and publishing", async () => {
  const fetch = vi.fn().mockRejectedValue(Error("no network"));
  vi.stubGlobal("fetch", fetch);
  vi.stubEnv("HEDWIGS_BUILD_STAGE", "verify");
  const { default: middleware } = await import("@/middleware");
  const request = (path: string, method: string) =>
    new NextRequest("https://www.hedwigs.site" + path, { method });
  const check = (path: string, method: string) =>
    middleware(request(path, method), {} as NextFetchEvent);
  for (const path of [
    "/",
    "/dashboard",
    "/dashboard/c/fixture.js",
    "/sign-in/stage.png",
    "/api/chat",
    "/api/health",
    "/api/health/",
    "/api/inngest",
    "/api/webhooks/clerk",
    "/api/channels/telegram",
    "/trpc",
    "/api/test.js",
  ])
    for (const method of ["GET", "HEAD", "POST", "PUT"]) {
      const health = path === "/api/health" && ["HEAD", "GET"].includes(method);
      const response = await check(path, method);
      expect(response?.status).toBe(health ? 200 : 503);
    }
  const route = await import("@/app/api/inngest/route");
  for (const method of ["GET", "PUT", "POST"] as const)
    expect(
      (await route[method](request("/api/inngest", method), {})).status,
    ).toBe(503);
  const { inngest } = await import("@/inngest/client");
  expect(inngest.mode).toBe("cloud");
  await expect(inngest.fetch("https://invalid.test")).rejects.toThrow(
    "maintenance",
  );
  const { sendChannelText } = await import("@/server/channels/dispatch");
  for (const channel of ["whatsapp", "telegram"])
    await expect(sendChannelText(channel, "fixture", "Test")).rejects.toThrow(
      "maintenance",
    );
  expect(fetch).not.toHaveBeenCalled();
});

it("production requires signed sync and advertises only the pinned canonical functions", async () => {
  const fetch = vi.fn().mockRejectedValue(Error("no network"));
  vi.stubGlobal("fetch", fetch);
  const secret = randomBytes(32).toString("hex");
  const version = "a".repeat(40);
  vi.stubEnv("INNGEST_SIGNING_KEY", "signkey-prod-" + secret);
  vi.stubEnv("HEDWIGS_BUILD_STAGE", "active");
  vi.stubEnv("HEDWIGS_BUILD_SHA", version);
  const { default: middleware } = await import("@/middleware");
  for (const hostname of ["hedwigs.site", "other.invalid"]) {
    const req = new NextRequest("https://" + hostname + "/api/inngest", {
      method: "PUT",
    });
    expect((await middleware(req, {} as NextFetchEvent))?.status).toBe(503);
  }
  for (const path of ["/", "/dashboard", "/api/chat", "/api/health"]) {
    const req = new NextRequest("https://unpromoted.invalid" + path);
    expect((await middleware(req, {} as NextFetchEvent))?.status).toBe(
      path === "/api/health" ? 200 : 503,
    );
  }
  const { PUT } = await import("@/app/api/inngest/route");
  const body = JSON.stringify({ url: manifest.url });
  const time = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", secret)
    .update(body + time)
    .digest("hex");
  const sync = (sig?: string) =>
    PUT(
      new NextRequest(manifest.url, {
        method: "PUT",
        body,
        headers: {
          "content-type": "application/json",
          "x-inngest-sync-kind": "in_band",
          ...(sig ? { "x-inngest-signature": "t=" + time + "&s=" + sig } : {}),
        },
      }),
      {},
    );
  expect((await sync()).status).toBe(401);
  expect((await sync("0000")).status).toBe(401);
  const result = await sync(signature);
  expect(result.status).toBe(200);
  const data = (await result.json()) as {
    app_id: string;
    appVersion: string;
    sdk: string;
    url: string;
    functions: {
      id: string;
      triggers: unknown[];
      steps: Record<string, { runtime: { url: string } }>;
    }[];
  };
  expect(data.appVersion).toBe(version);
  const handlers = data.functions
    .map(({ id, triggers, steps }) => {
      for (const step of Object.values(steps)) {
        const url = new URL(step.runtime.url);
        expect(url.origin + url.pathname).toBe(manifest.url);
        expect(url.searchParams.get("fnId")).toBe(id);
      }
      return { id, triggers };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
  expect({
    app_id: data.app_id,
    sdk: data.sdk,
    url: data.url,
    handlers,
  }).toEqual(manifest);
  expect(fetch).not.toHaveBeenCalled();
});
