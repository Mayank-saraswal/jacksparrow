import { createCorsair, runReadonly } from "corsair/core";
import { buildOAuthAuthorizeUrl } from "corsair/oauth";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { microsoftReaders } from "./microsoft-read";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const range = {
  startDateTime: "2026-12-25T18:30:00.000Z",
  endDateTime: "2026-12-26T18:30:00.000Z",
};

function fixture() {
  const plugins = microsoftReaders();
  for (const plugin of plugins)
    vi.spyOn(plugin, "keyBuilder").mockImplementation(
      async ({ tenantId }) => "test-" + tenantId + "-" + plugin.id,
    );
  const tenant = createCorsair({
    plugins,
    kek: "synthetic",
    multiTenancy: true,
  }).withTenant("reader");
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  return { tenant, request };
}

it("uses independent Microsoft OAuth readers with one delegated read scope each", () => {
  const urls = microsoftReaders().map(
    ({ id, oauthConfig, options, endpoints }) => {
      expect(options.authType).toBe("oauth_2");
      expect(Object.keys(endpoints)).toEqual(["items"]);
      expect(Object.keys(endpoints.items)).toEqual(["list"]);
      const url = new URL(
        buildOAuthAuthorizeUrl({
          oauthConfig,
          clientId: "example",
          redirectUri: "https://example.test/callback",
          state: "synthetic",
        }),
      );
      expect(url.origin).toBe("https://login.microsoftonline.com");
      expect(oauthConfig.tokenUrl).toEqual(
        url.origin + url.pathname.replace(/authorize$/, "token"),
      );
      return [id, url.pathname, url.searchParams.get("scope")];
    },
  );
  expect(urls).toEqual([
    ["onedrive", "/common/oauth2/v2.0/authorize", "offline_access Files.Read"],
    [
      "outlookcalendar",
      "/common/oauth2/v2.0/authorize",
      "offline_access Calendars.ReadBasic",
    ],
    [
      "powerbi",
      "/organizations/oauth2/v2.0/authorize",
      "offline_access https://analysis.windows.net/powerbi/api/Workspace.Read.All",
    ],
  ]);
});

it("binds read-only list endpoints to fixed URLs, separate tenant tokens and one page", async () => {
  const { tenant, request } = fixture();
  const result = { value: [], "@odata.nextLink": "https://example.test/next" };
  request.mockImplementation(async () => Response.json(result));
  await runReadonly(async () => {
    expect(await tenant.onedrive.api.items.list({})).toEqual(result);
    expect(await tenant.outlookcalendar.api.items.list(range)).toEqual(result);
    expect(await tenant.powerbi.api.items.list({})).toEqual(result);
  });
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    "https://graph.microsoft.com/v1.0/me/drive/root/children?$select=name,folder&$top=6",
    "https://graph.microsoft.com/v1.0/me/calendarView?$select=subject,start,end,isCancelled&$orderby=start/dateTime&$top=6&" +
      new URLSearchParams(range).toString(),
    "https://api.powerbi.com/v1.0/myorg/groups?$top=6",
  ]);
  for (const [i, plugin] of microsoftReaders().entries()) {
    expect(request.mock.calls[i]?.[1]).toMatchObject({
      method: "GET",
      headers: { Authorization: "Bearer test-reader-" + plugin.id },
      cache: "no-store",
      redirect: "error",
    });
    expect(request.mock.calls[i]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  }
  expect(request.mock.calls[1]?.[1]?.headers).toMatchObject({
    Prefer: 'outlook.timezone="UTC"',
  });
});

it("rejects extra arguments, malformed or unbounded date windows before fetching", async () => {
  const { tenant, request } = fixture();
  const list = tenant.outlookcalendar.api.items.list;
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  for (const input of [
    { ...range, endDateTime: range.startDateTime },
    { ...range, endDateTime: "2026-12-26T18:30:00.001Z" },
    { ...range, startDateTime: range.startDateTime + "&$top=200" },
    { ...range, url: "https://example.test" },
  ])
    await expect(list(input)).rejects.toThrow(
      "Could not verify Microsoft results",
    );
  expect(request).not.toHaveBeenCalled();
  expect(log).not.toHaveBeenCalled();
});

it("stops a timed-out read without surfacing a provider error or retrying", async () => {
  const { tenant, request } = fixture();
  const timeout = vi
    .spyOn(AbortSignal, "timeout")
    .mockReturnValue(AbortSignal.abort(Error("sensitive detail")));
  request.mockImplementation(async (_, init) => {
    init?.signal?.throwIfAborted();
    return Response.json({ value: [] });
  });
  await expect(tenant.powerbi.api.items.list({})).rejects.toThrow(
    "Could not verify Microsoft results",
  );
  expect(timeout).toHaveBeenCalledWith(6000);
  expect(request).toHaveBeenCalledTimes(1);
});

it("fails closed without logging, following redirects or retrying failed or oversized reads", async () => {
  const { tenant, request } = fixture();
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const responses = [
    Response.redirect("https://example.test/redirect"),
    new Response("private", { status: 403 }),
    new Response("private", { status: 429 }),
    new Response("not-json"),
    Response.json([]),
    Response.json({}, { headers: { "Content-Length": "1000000" } }),
    Response.json({ value: ["é".repeat(65536)] }),
  ];
  for (const response of responses) {
    request.mockResolvedValueOnce(response);
    await expect(tenant.onedrive.api.items.list({})).rejects.toThrow(
      "Could not verify Microsoft results",
    );
  }
  expect(request).toHaveBeenCalledTimes(responses.length);
  expect(log).not.toHaveBeenCalled();
});
