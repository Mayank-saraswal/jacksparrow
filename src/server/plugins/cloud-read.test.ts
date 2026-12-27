import { afterEach, expect, it, vi } from "vitest";
import {
  maxCloudflarePage,
  type CloudInput,
  type CloudPlugin,
} from "@/lib/cloud-request";
import { encodeCloudKey } from "./cloud-key";
import { cloudReader } from "./cloud-read";

const requestId = "83ee7dd9-75db-4be2-a835-01937900cacb";
const token = "synthetic-key";
function credentials(id: CloudPlugin) {
  if (id === "neon") return { token, orgId: "org-test" };
  if (id === "stripe") return { token: "rk_test_synthetic" };
  if (id === "higgsfield") return { token: "synthetic-key:synthetic-secret" };
  return { token };
}

function read(
  id: CloudPlugin,
  input: CloudInput = id === "higgsfield" ? { requestId } : {},
) {
  const key = encodeCloudKey(id, credentials(id));
  return cloudReader(id).endpoints.items.list({ key }, input);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const project = {
  name: "Orchid",
  region: "us-east-1",
  database: { host: "hidden" },
};
const product = {
  object: "product",
  active: true,
  name: "Orchid",
  metadata: { private: "hidden" },
};
const job = {
  request_id: requestId,
  status: "completed",
  video: { url: "https://hidden.test" },
};
const zone = {
  name: "orchid.test",
  status: "active",
  account: { name: "hidden" },
};
const zones = Array.from({ length: 6 }, (_, i) => ({
  ...zone,
  name: `zone${i + 1}.test`,
}));
const incident = { incident_number: 7, status: "triggered", title: "hidden" };
const fixtures: [CloudPlugin, string, unknown, string][] = [
  [
    "supabase",
    "https://api.supabase.com/v1/projects",
    [project],
    "“Orchid” · us-east-1",
  ],
  [
    "neon",
    "https://console.neon.tech/api/v2/projects?limit=6&org_id=org-test",
    {
      projects: [
        { ...project, region_id: "aws-us-east-1", org_id: "org-test" },
      ],
      pagination: { cursor: "end" },
    },
    "“Orchid” · aws-us-east-1",
  ],
  [
    "cloudflare",
    "https://api.cloudflare.com/client/v4/zones?page=1&per_page=5&order=name&direction=asc",
    { success: true, errors: [], result: [zone] },
    "“orchid.test” · active",
  ],
  [
    "higgsfield",
    "https://api.higgsfield.ai/requests/" + requestId + "/status",
    job,
    "completed",
  ],
  [
    "sentry",
    "https://sentry.io/api/0/organizations/?per_page=6",
    [{ name: "Orchid", slug: "hidden" }],
    "“Orchid”",
  ],
  [
    "pagerduty",
    "https://api.pagerduty.com/incidents?limit=6&sort_by=created_at:desc",
    { incidents: [incident], more: false },
    "#7 · triggered",
  ],
  [
    "stripe",
    "https://api.stripe.com/v1/products?active=true&limit=6",
    { object: "list", data: [product], has_more: false },
    "“Orchid”",
  ],
];

it.each(fixtures)(
  "limits %s to one fixed read and safe fields",
  async (id, url, body, item) => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(body));
    vi.stubGlobal("fetch", request);
    expect(await read(id)).toEqual({ items: [item], more: false });
    const scheme =
      id === "pagerduty"
        ? "Token token="
        : id === "higgsfield"
          ? "Key "
          : "Bearer ";
    expect(request).toHaveBeenCalledTimes(1);
    const [target, options] = request.mock.calls[0]!;
    expect(target).toBe(url);
    expect(options).toMatchObject({
      method: "GET",
      redirect: "error",
      cache: "no-store",
      headers: { Authorization: scheme + credentials(id).token },
    });
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(cloudReader(id).endpointMeta["items.list"].riskLevel).toBe("read");
  },
);

it("limits the first page to five and never follows provider links", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json(Array.from({ length: 6 }, () => project)),
    )
    .mockResolvedValueOnce(
      Response.json([{ name: "[click](https://hidden.test)" }], {
        headers: { link: '<https://hidden.test>; rel="next"; results="true"' },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        success: true,
        result: zones.slice(0, 5),
        result_info: { total_pages: 2 },
      }),
    );
  vi.stubGlobal("fetch", request);
  const first = await read("supabase");
  expect(first.items).toHaveLength(5);
  expect(first.more).toBe(true);
  expect(await read("sentry")).toEqual({ items: ["Name hidden"], more: true });
  expect((await read("cloudflare")).more).toBe(true);
  expect(request).toHaveBeenCalledTimes(3);
});

it("returns the sixth zone first on page two with one fixed GET per page", async () => {
  const request = vi.fn<typeof fetch>().mockImplementation(async (target) => {
    const query = new URL(target instanceof Request ? target.url : target)
      .searchParams;
    const page = Number(query.get("page"));
    const per_page = Number(query.get("per_page"));
    const result = zones.slice((page - 1) * per_page, page * per_page);
    return Response.json({
      success: true,
      result,
      result_info: {
        page,
        per_page,
        count: result.length,
        total_count: zones.length,
        total_pages: 2,
      },
    });
  });
  vi.stubGlobal("fetch", request);
  const first = await read("cloudflare");
  expect(first.more).toBe(true);
  expect(request).toHaveBeenCalledTimes(1);
  const second = await read("cloudflare", { page: 2 });
  expect(second).toEqual({ items: ["“zone6.test” · active"], more: false });
  expect([...first.items, ...second.items]).toEqual(
    zones.map(({ name }) => `“${name}” · active`),
  );
  expect(request.mock.calls.map(([url, init]) => [url, init?.method])).toEqual(
    [1, 2].map((page) => [
      `https://api.cloudflare.com/client/v4/zones?page=${page}&per_page=5&order=name&direction=asc`,
      "GET",
    ]),
  );
});

it.each([
  [1, 0, { total_count: 0, total_pages: 0 }, false],
  [1, 0, { total_count: 0, total_pages: 1 }, false],
  [2, 5, { total_count: 10 }, false],
  [2, 5, { total_count: 11 }, true],
  [2, 5, { total_pages: 2 }, false],
  [2, 5, { total_pages: 3 }, true],
  [2, 5, {}, true],
  [2, 2, {}, false],
  [2, 0, { total_count: 5, total_pages: 1 }, false],
  [maxCloudflarePage, 0, { total_pages: 2 }, false],
] as const)(
  "checks Cloudflare page %i with %i zones and totals %j",
  async (page, count, totals, more) => {
    const body = {
      success: true,
      result: zones.slice(0, count),
      result_info: { page, ...totals },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(body)),
    );
    const result = await read("cloudflare", { page });
    expect(result.items).toHaveLength(count);
    expect(result.more).toBe(more);
  },
);

it.each([
  [1, 1, { page: 2 }],
  [2, 1, undefined],
  [2, 1, { total_pages: 2 }],
  [2, 1, { page: 1 }],
  [2, 1, { page: 2, per_page: 6 }],
  [2, 1, { page: 2, count: 2 }],
  [2, 1, { page: 2, total_count: 7 }],
  [2, 1, { page: 2, total_count: 5 }],
  [2, 1, { page: 2, total_pages: 3 }],
  [2, 1, { page: 2, total_pages: 1 }],
  [2, 5, { page: 2, total_count: 11, total_pages: 2 }],
  [2, 0, { page: 2, total_pages: 2 }],
  [2, 0, { page: 2, total_count: 6 }],
  [2, 6, { page: 2 }],
] as const)(
  "withholds Cloudflare page %i with %i zones and inconsistent metadata %j",
  async (page, count, result_info) => {
    const body = { success: true, result: zones.slice(0, count), result_info };
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(body));
    vi.stubGlobal("fetch", request);
    await expect(read("cloudflare", { page })).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
    expect(request).toHaveBeenCalledTimes(1);
  },
);

it("accepts only bounded integer pages for Cloudflare and no page for other readers", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const page of [
    0,
    -1,
    1.5,
    maxCloudflarePage + 1,
    "2",
    "2&per_page=50",
    null,
  ])
    await expect(read("cloudflare", { page } as CloudInput)).rejects.toThrow();
  await expect(read("cloudflare", { page: 2, requestId })).rejects.toThrow();
  for (const [id] of fixtures) {
    if (id === "cloudflare") continue;
    const input = id === "higgsfield" ? { requestId, page: 2 } : { page: 2 };
    await expect(read(id, input)).rejects.toThrow();
  }
  expect(request).not.toHaveBeenCalled();
});

const invalid: [CloudPlugin, unknown][] = [
  ["supabase", [{ ...project, name: token }]],
  ["supabase", [{ ...project, region: token }]],
  [
    "neon",
    {
      projects: [
        { ...project, region_id: "aws-us-east-1", org_id: "org-other" },
      ],
    },
  ],
  ["neon", { projects: [], unavailable_project_ids: ["private"] }],
  [
    "cloudflare",
    { result: [], success: true, errors: [{ message: "private" }] },
  ],
  [
    "higgsfield",
    { ...job, request_id: "53be9c13-d234-404e-b106-93912380920c" },
  ],
  ["higgsfield", { ...job, status: "unknown" }],
  ["sentry", [{ name: "" }]],
  [
    "pagerduty",
    { incidents: [{ ...incident, status: "private" }], more: false },
  ],
  [
    "stripe",
    { object: "list", data: [{ ...product, active: false }], has_more: false },
  ],
];
it.each(invalid)("withholds inconsistent %s pages", async (id, body) => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(body)),
  );
  await expect(read(id)).rejects.toThrow(
    "Could not verify cloud reader results",
  );
});

it.each([401, 403, 429, 503])(
  "never retries or exposes a provider error (%s)",
  async (status) => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ message: token }, { status }));
    vi.stubGlobal("fetch", fetch);
    await expect(read("supabase")).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  },
);

it("rejects arbitrary paths, unexpected arguments and cross-scope reads before fetching", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  await expect(
    read("higgsfield", { requestId: "../cancel" }),
  ).rejects.toThrow();
  await expect(read("supabase", { requestId })).rejects.toThrow();
  const reader = cloudReader("neon");
  const get_api_key = vi.fn();
  for (const tenantId of ["", "default", "org:workspace"]) {
    const ctx = {
      tenantId,
      authType: "api_key",
      keys: { get_api_key },
    } as unknown as Parameters<typeof reader.keyBuilder>[0];
    await expect(reader.keyBuilder(ctx, "endpoint")).rejects.toThrow();
  }
  expect(get_api_key).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});
