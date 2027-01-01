import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  maxCloudPage,
  supabaseProjectStates,
  type CloudInput,
  type CloudPlugin,
} from "@/lib/cloud-request";
import { encodeCloudKey } from "./cloud-key";
import { cloudReader, supabaseStatusSummary } from "./cloud-read";

const requestId = "83ee7dd9-75db-4be2-a835-01937900cacb";
const token = "synthetic-key";
function credentials(id: CloudPlugin) {
  if (id === "neon") return { token, orgId: "org-test" };
  if (id === "stripe") return { token: "rk_test_synthetic" };
  if (id === "granola") return { token: "grn_synthetic_key" };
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

function requirePage(result: Awaited<ReturnType<typeof read>>) {
  if (!("items" in result)) throw Error("Expected a verified page");
  return result;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const projectRefAt = (index: number) =>
  String.fromCharCode(97 + index).repeat(20);
const project = {
  ref: projectRefAt(0),
  name: "Orchid",
  region: "us-east-1",
  database: { host: "hidden" },
};
const neonProject = {
  ...project,
  region_id: "aws-us-east-1",
  org_id: "org-test",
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
const note = {
  id: "not_123456789ABC00",
  object: "note",
  title: "Orchid",
  deleted_at: null,
  owner: { name: "Private", email: "private@example.test" },
  created_at: "2026-01-27T15:30:00Z",
  updated_at: "2026-01-27T16:45:00Z",
  transcript: "hidden",
  summary: "hidden",
  url: "https://hidden.test",
};
const notesPage = { notes: [note], hasMore: false, cursor: null };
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
      projects: [neonProject],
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
  [
    "granola",
    "https://public-api.granola.ai/v1/notes?page_size=5",
    notesPage,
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

const stripeProductId = "prod_Orchid7x";
const catalog = Array.from({ length: 11 }, (_, i) => ({
  ...product,
  id: "prod_Code" + i,
  name: "Item " + (i + 1),
  livemode: false,
}));
const stripeList = (data: unknown[], has_more = false) =>
  Response.json({ object: "list", data, has_more });

it.each([6, 10, 11])(
  "continues a verified list of %i active Stripe products",
  async (n) => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(stripeList(catalog.slice(0, 6), n > 6))
      .mockResolvedValueOnce(stripeList(catalog.slice(0, n)));
    vi.stubGlobal("fetch", request);
    const { stripeAnchor, ...first } = requirePage(await read("stripe"));
    const names = catalog.map((row) => "“" + row.name + "”");
    expect(first).toStrictEqual({ items: names.slice(0, 5), more: true });
    expect(stripeAnchor).toMatch(/^[0-9a-f]{64}$/);
    expect(await read("stripe", { stripeAnchor })).toStrictEqual({
      items: names.slice(5, Math.min(n, 10)),
      more: n > 10,
    });
    expect(request.mock.calls.map(([url]) => url)).toEqual(
      [6, 11].map(
        (limit) =>
          "https://api.stripe.com/v1/products?active=true&limit=" + limit,
      ),
    );
  },
);

it("refuses an unverifiable Stripe continuation without retrying", async () => {
  const prefix = catalog.slice(0, 6);
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(stripeList(prefix, true));
  vi.stubGlobal("fetch", request);
  const { stripeAnchor } = requirePage(await read("stripe"));
  const sixth = prefix[5]!;
  const changed = [
    prefix.slice(0, 5),
    [...prefix].reverse(),
    [...prefix, { ...sixth, name: "Duplicate ID" }],
    ...[
      { id: "prod_Replacement" },
      { name: "New" },
      { id: undefined },
      { livemode: undefined },
      { livemode: true },
      { active: false },
      { deleted: true },
    ].map((change) => [...prefix.slice(0, 5), { ...sixth, ...change }]),
  ];
  for (const rows of changed) {
    request.mockResolvedValueOnce(stripeList(rows));
    await expect(read("stripe", { stripeAnchor })).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
  }
  expect(request).toHaveBeenCalledTimes(1 + changed.length);
});

it.each([false, true])(
  "checks one Stripe product with livemode %s and omits private fields",
  async (livemode) => {
    const token = livemode ? "rk_live_synthetic" : "rk_test_synthetic";
    const key = encodeCloudKey("stripe", { token });
    const row = { ...product, id: stripeProductId, active: false, livemode };
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(row));
    vi.stubGlobal("fetch", request);
    expect(
      await cloudReader("stripe").endpoints.items.list(
        { key },
        { stripeProductId },
      ),
    ).toStrictEqual({
      stripeProductId,
      active: false,
      livemode,
    });
    expect(request.mock.calls).toMatchObject([
      [
        "https://api.stripe.com/v1/products/prod_Orchid7x",
        {
          method: "GET",
          cache: "no-store",
          redirect: "error",
          headers: { Authorization: "Bearer " + token },
        },
      ],
    ]);
  },
);

it("rejects unrelated, deleted or inconsistent Stripe responses without a broader retry", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const row = { ...product, id: stripeProductId, livemode: false };
  const cases = [
    { id: stripeProductId.toLowerCase() },
    { id: undefined },
    { object: "price" },
    { active: 1 },
    { livemode: true },
    { livemode: undefined },
    { deleted: true },
    { error: { message: "private" } },
  ];
  for (const patch of cases) {
    request.mockResolvedValueOnce(Response.json({ ...row, ...patch }));
    await expect(read("stripe", { stripeProductId })).rejects.toThrow(
      "Could not verify cloud reader results",
    );
  }
  expect(request).toHaveBeenCalledTimes(cases.length);
});

it("refuses mixed and misplaced Stripe product selectors before any GET", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const input of [
    { stripeProductId: "prod_a/b" },
    { stripeProductId: "price_7" },
    { stripeProductId, page: 1 },
    { stripeProductId: undefined },
    { stripeAnchor: "prod_Secret" },
    { stripeAnchor: undefined },
    { stripeAnchor: "a".repeat(64), stripeProductId },
    { stripeAnchor: "a".repeat(64), page: 2 },
  ])
    await expect(read("stripe", input as CloudInput)).rejects.toThrow();
  for (const [id] of fixtures)
    if (id !== "stripe")
      await expect(read(id, { stripeProductId })).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

it("reads one PagerDuty incident by number without returning private details", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
    Response.json({
      incident: { ...incident, status: "resolved", description: "private" },
    }),
  );
  vi.stubGlobal("fetch", request);
  expect(await read("pagerduty", { incidentNumber: 7 })).toStrictEqual({
    items: ["#7 · resolved"],
    more: false,
  });
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(
    "https://api.pagerduty.com/incidents/7",
    expect.objectContaining({
      method: "GET",
      redirect: "error",
      headers: {
        Authorization: "Token token=" + token,
        Accept: "application/vnd.pagerduty+json;version=2",
      },
    }),
  );
});

it.each([
  [200, { incident: { ...incident, incident_number: 8 } }],
  [200, { incident: { ...incident, status: "unknown" } }],
  [200, { incidents: [incident], more: false }],
  [404, { error: { message: "private" } }],
] as const)(
  "never falls back to a list for an unverified PagerDuty incident (case %#)",
  async (status, body) => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(body, { status }));
    vi.stubGlobal("fetch", request);
    await expect(read("pagerduty", { incidentNumber: 7 })).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[0]).toBe(
      "https://api.pagerduty.com/incidents/7",
    );
  },
);

it("rejects invalid, mixed or misplaced incident numbers before fetching", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const incidentNumber of [
    undefined,
    null,
    0,
    -1,
    1.5,
    2 ** 53,
    "7",
    "7?include[]=users",
  ])
    await expect(
      read("pagerduty", { incidentNumber } as CloudInput),
    ).rejects.toThrow();
  await expect(
    read("pagerduty", { incidentNumber: 7, incidentStatus: "open" }),
  ).rejects.toThrow();
  for (const [id] of fixtures)
    if (id !== "pagerduty")
      await expect(read(id, { incidentNumber: 7 })).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

const openIncidents = Array.from({ length: 6 }, (_, i) => ({
  ...incident,
  incident_number: 7 - i,
  status: i % 2 ? "acknowledged" : "triggered",
}));

it("rechecks the PagerDuty boundary and both filters before returning more incidents", async () => {
  const scope = { incidentStatus: "open", incidentUrgency: "high" } as const;
  const rows = openIncidents.map((row) => ({ ...row, urgency: "high" }));
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(async () =>
      Response.json({ incidents: rows, more: false }),
    );
  vi.stubGlobal("fetch", request);
  const { incidentAnchor } = requirePage(await read("pagerduty", scope));
  expect(incidentAnchor).toMatch(/^[a-f0-9]{64}$/);
  const next = { ...scope, incidentAnchor };
  expect(await read("pagerduty", next)).toStrictEqual({
    ...next,
    incidentOffset: 5,
    items: ["#2 · acknowledged"],
    more: false,
  });

  const reject = async (input: CloudInput, incidents: typeof rows) => {
    request.mockResolvedValueOnce(Response.json({ incidents, more: false }));
    await expect(read("pagerduty", input)).rejects.toThrow("Could not verify");
  };
  await reject({ incidentAnchor }, rows);
  await reject(next, rows.slice(0, 5));
  await reject(next, [...rows].reverse());
  await reject(next, [
    { ...rows[0]!, status: "acknowledged" },
    ...rows.slice(1),
  ]);
  await reject(next, [
    ...rows.slice(0, 5),
    { ...rows[5]!, incident_number: 1 },
  ]);
  for (const extra of [
    rows[0]!,
    { incident_number: 1, urgency: "low" },
    { incident_number: 1, status: "resolved" },
  ])
    await reject(next, [...rows, { ...rows[0]!, ...extra }]);
  request.mockClear();
  for (const input of [
    { incidentAnchor: "offset" },
    { incidentAnchor, incidentNumber: 7 },
    { ...next, page: 2 },
  ])
    await expect(read("pagerduty", input)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

it.each(["open", "triggered", "acknowledged", "resolved"] as const)(
  "requests %s PagerDuty incidents in one filtered GET and only shows numbers and states",
  async (incidentStatus) => {
    const open = incidentStatus === "open";
    const incidents = open
      ? openIncidents
      : [{ ...incident, status: incidentStatus }];
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ incidents, more: false }));
    vi.stubGlobal("fetch", request);
    const { incidentAnchor, ...result } = requirePage(
      await read("pagerduty", { incidentStatus }),
    );
    if (open) expect(incidentAnchor).toMatch(/^[a-f0-9]{64}$/);
    else expect(incidentAnchor).toBeUndefined();
    expect(result).toStrictEqual({
      items: incidents
        .slice(0, 5)
        .map((i) => `#${i.incident_number} · ${i.status}`),
      more: open,
      ...(open && { incidentStatus, incidentUrgency: null }),
    });
    expect(request).toHaveBeenCalledTimes(1);
    const [url, init] = request.mock.calls[0]!;
    expect(init?.method).toBe("GET");
    expect(url).toBe(
      "https://api.pagerduty.com/incidents?limit=6&sort_by=created_at:desc&statuses%5B%5D=" +
        (open ? "triggered&statuses%5B%5D=acknowledged" : incidentStatus),
    );
  },
);

it.each([
  { incidents: [], more: true },
  { incidents: openIncidents, more: false, offset: 5 },
  { incidents: openIncidents, more: true, limit: 10 },
  { incidents: openIncidents.slice(0, 5), more: true },
  {
    incidents: [...openIncidents, { ...incident, incident_number: 1 }],
    more: false,
  },
  { incidents: [incident, incident], more: false },
  {
    incidents: [
      ...openIncidents.slice(0, 5),
      { ...openIncidents[5], status: "resolved" },
    ],
    more: false,
  },
])(
  "rejects inconsistent PagerDuty results including the hidden sixth row (case %#)",
  async (body) => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(body));
    vi.stubGlobal("fetch", request);
    await expect(read("pagerduty", { incidentStatus: "open" })).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
    expect(request).toHaveBeenCalledTimes(1);
  },
);

it("keeps urgency-only reads scoped even on empty pages or permission errors", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ incidents: [], more: false }))
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  vi.stubGlobal("fetch", request);
  const input = { incidentUrgency: "low" } as const;
  expect(await read("pagerduty", input)).toStrictEqual({
    ...input,
    incidentStatus: null,
    items: [],
    more: false,
  });
  expect(await read("pagerduty", input)).toStrictEqual({
    failure: "forbidden",
  });
  expect(request.mock.calls.map(([url]) => url)).toEqual(
    Array<string>(2).fill(
      "https://api.pagerduty.com/incidents?limit=6&sort_by=created_at:desc&urgencies%5B%5D=low",
    ),
  );
});

it.each([undefined, "low", "HIGH", null])(
  "withholds all rows when the sixth PagerDuty urgency is %s",
  async (urgency) => {
    const incidents = openIncidents.map((row, i) => ({
      ...row,
      urgency: i === 5 ? urgency : "high",
    }));
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ incidents, more: false }));
    vi.stubGlobal("fetch", request);
    await expect(
      read("pagerduty", { incidentStatus: "open", incidentUrgency: "high" }),
    ).rejects.toThrow(/^Could not verify cloud reader results$/);
    expect(request).toHaveBeenCalledTimes(1);
  },
);

it("rejects malformed or misplaced PagerDuty filters before fetching", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const incidentUrgency of [
    undefined,
    null,
    "critical",
    ["high"],
    "low&limit=90",
  ])
    await expect(
      read("pagerduty", { incidentUrgency } as CloudInput),
    ).rejects.toThrow();
  await expect(
    read("pagerduty", { incidentNumber: 7, incidentUrgency: "high" }),
  ).rejects.toThrow();
  for (const [id] of fixtures)
    if (id !== "pagerduty")
      await expect(read(id, { incidentUrgency: "high" })).rejects.toThrow();
  for (const incidentStatus of [
    undefined,
    null,
    "pending",
    ["triggered"],
    "open&limit=90",
  ])
    await expect(
      read("pagerduty", { incidentStatus } as CloudInput),
    ).rejects.toThrow();
  await expect(
    read("pagerduty", { incidentStatus: "open", status: "active" }),
  ).rejects.toThrow();
  for (const [id] of fixtures)
    if (id !== "pagerduty")
      await expect(read(id, { incidentStatus: "open" })).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

it("keeps Granola note order and never follows a cursor or exposes private fields", async () => {
  const notes = [
    "Daily",
    null,
    "[click](https://hidden.test)",
    "Daily",
    "Planning",
  ].map((title, index) => ({
    ...note,
    id: `not_123456789ABC0${index}`,
    title,
  }));
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ notes, hasMore: true, cursor: "hidden" }),
    )
    .mockResolvedValueOnce(Response.json({ ...notesPage, notes: [] }))
    .mockResolvedValueOnce(
      Response.json({ notes: [note], hasMore: true, cursor: "more" }),
    );
  vi.stubGlobal("fetch", request);
  const { granolaAnchor, ...first } = requirePage(await read("granola"));
  expect(granolaAnchor).toMatch(/^[a-f0-9]{64}$/);
  expect(first).toStrictEqual({
    items: [
      "“Daily”",
      "“Untitled note”",
      "Name hidden",
      "“Daily”",
      "“Planning”",
    ],
    more: true,
  });
  expect(request).toHaveBeenCalledTimes(1);
  expect(await read("granola")).toEqual({ items: [], more: false });
  expect(await read("granola")).toStrictEqual({
    items: ["“Orchid”"],
    more: true,
  });
  expect(request).toHaveBeenCalledTimes(3);
});

const granolaRows = Array.from({ length: 10 }, (_, i) => ({
  ...note,
  id: `not_123456789ABC0${i}`,
  title: `Meeting ${i + 1}`,
}));
const firstNotes = {
  notes: granolaRows.slice(0, 5),
  hasMore: true,
  cursor: "private-cursor",
};

const granolaWindow = {
  start: "2026-01-27T00:00:00.000Z",
  end: "2026-01-28T00:00:00.000Z",
};
const beforeWindow = "2026-01-26T23:59:59.999Z";

it("includes local midnight but drops both Granola query edges", async () => {
  const notes = [
    granolaWindow.end,
    "2026-01-27T23:59:59.999999Z",
    "2026-01-27T05:30:00+05:30",
    beforeWindow,
  ].map((created_at, i) => ({ ...granolaRows[i], created_at }));
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ ...notesPage, notes }));
  vi.stubGlobal("fetch", request);
  expect(await read("granola", { granolaWindow })).toStrictEqual({
    items: ["“Meeting 2”", "“Meeting 3”"],
    more: false,
    granolaWindow,
  });
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    "https://public-api.granola.ai/v1/notes?page_size=8&created_after=2026-01-26T23%3A59%3A59.999Z&created_before=2026-01-28T00%3A00%3A00.000Z",
  ]);
});

it("offers a dated Granola continuation only with five matches and more", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ ...notesPage, notes: granolaRows.slice(0, 6) }),
    )
    .mockResolvedValueOnce(Response.json(firstNotes))
    .mockResolvedValueOnce(
      Response.json({ ...notesPage, notes: firstNotes.notes }),
    )
    .mockResolvedValueOnce(Response.json({ ...notesPage, notes: [] }));
  vi.stubGlobal("fetch", request);
  const anchor: unknown = expect.stringMatching(/^[a-f0-9]{64}$/);
  const titles = firstNotes.notes.map(({ title }) => `“${title}”`);
  for (const more of [true, true, false]) {
    expect(await read("granola", { granolaWindow })).toStrictEqual({
      items: titles,
      more,
      granolaWindow,
      ...(more && { granolaAnchor: anchor }),
    });
  }
  expect(await read("granola", { granolaWindow })).toStrictEqual({
    items: [],
    more: false,
    granolaWindow,
  });
  expect(request).toHaveBeenCalledTimes(4);
});

it("withholds dated Granola results if any row cannot be verified", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const body of [
    ...[
      undefined,
      "2026-01-27T01:00:00",
      "2026-02-30T01:00:00Z",
      "2026-01-26T23:59:59.998Z",
      "2026-01-28T00:00:00.000001Z",
    ].map((created_at) => ({
      ...notesPage,
      notes: [...firstNotes.notes, { ...granolaRows[5], created_at }],
    })),
    { ...notesPage, notes: granolaRows.slice(0, 9) },
    { ...notesPage, notes: [note, note] },
    { ...firstNotes, notes: [{ ...note, created_at: beforeWindow }] },
  ]) {
    request.mockResolvedValueOnce(Response.json(body));
    await expect(read("granola", { granolaWindow })).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
  }
});

it("rejects malformed, oversized and misplaced note windows before fetching", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const patch of [
    { start: granolaWindow.end },
    { start: "2026-01-29T00:00:00.000Z" },
    { start: "2026-01-27T00:00:00Z" },
    { start: "2026-01-26T21:59:59.999Z" },
    { end: "2026-01-28T00:00:00.000+00:00" },
    { cursor: "private" },
  ])
    await expect(
      read("granola", { granolaWindow: { ...granolaWindow, ...patch } }),
    ).rejects.toThrow();
  await expect(
    read("granola", { granolaWindow, granolaAnchor: "a".repeat(63) }),
  ).rejects.toThrow();
  for (const [id] of fixtures)
    if (id !== "granola")
      await expect(read(id, { granolaWindow })).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

it.each([6, 10, 11])(
  "continues within the original Granola day at match six of %i",
  async (count) => {
    const matches = [
      ...granolaRows,
      { ...note, id: "not_123456789ABC10", title: "Meeting 11" },
    ].slice(0, count);
    const notes = [
      { ...note, id: "not_123456789ABC11", created_at: granolaWindow.end },
      ...matches,
      { ...note, id: "not_123456789ABC12", created_at: beforeWindow },
    ];
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(firstNotes))
      .mockResolvedValueOnce(Response.json({ ...notesPage, notes }));
    vi.stubGlobal("fetch", request);
    const first = requirePage(await read("granola", { granolaWindow }));
    const input = { granolaWindow, granolaAnchor: first.granolaAnchor };
    expect(await read("granola", input)).toStrictEqual({
      items: matches.slice(5, 10).map(({ title }) => `“${title}”`),
      granolaWindow,
      more: count > 10,
    });
    expect(request.mock.calls.map(([url]) => url)).toEqual(
      [8, 13].map(
        (size) =>
          `https://public-api.granola.ai/v1/notes?page_size=${size}&created_after=2026-01-26T23%3A59%3A59.999Z&created_before=2026-01-28T00%3A00%3A00.000Z`,
      ),
    );
  },
);

it("rejects changes to the Granola day, its ordered prefix or its continuation", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(firstNotes));
  vi.stubGlobal("fetch", request);
  const first = requirePage(await read("granola", { granolaWindow }));
  const input = { granolaWindow, granolaAnchor: first.granolaAnchor };
  const change = (patch: object) => [
    { ...granolaRows[0], ...patch },
    ...granolaRows.slice(1),
  ];
  for (const notes of [
    change({ title: "Meeting 1 " }),
    change({ id: "not_123456789ABC10" }),
    change({ created_at: "2026-01-27T15:30:01Z" }),
    [...granolaRows].reverse(),
    [...firstNotes.notes, { ...granolaRows[5], created_at: beforeWindow }],
    [...granolaRows, { ...note, id: "not_123456789ABC10", created_at: null }],
  ]) {
    request.mockResolvedValueOnce(Response.json({ ...notesPage, notes }));
    await expect(read("granola", input)).rejects.toThrow();
  }
  const padding = Array.from({ length: 4 }, (_, i) => ({
    ...note,
    id: `not_123456789ABC1${i}`,
    created_at: granolaWindow.end,
  }));
  for (const notes of [granolaRows, [...padding, ...granolaRows.slice(0, 9)]]) {
    request.mockResolvedValueOnce(Response.json({ ...firstNotes, notes }));
    await expect(read("granola", input)).rejects.toThrow();
  }
  request.mockResolvedValueOnce(
    Response.json({ ...notesPage, notes: granolaRows }),
  );
  await expect(
    read("granola", {
      ...input,
      granolaWindow: { ...granolaWindow, end: "2026-01-27T23:59:00.000Z" },
    }),
  ).rejects.toThrow();
});

it.each([6, 10, 11])(
  "continues Granola once at note six of %i",
  async (count) => {
    const notes = granolaRows.slice(0, count);
    const more = count > 10;
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(firstNotes))
      .mockResolvedValueOnce(
        Response.json({ notes, hasMore: more, cursor: more ? "next" : null }),
      );
    vi.stubGlobal("fetch", request);
    const { granolaAnchor } = requirePage(await read("granola"));
    expect(await read("granola", { granolaAnchor })).toStrictEqual({
      items: notes.slice(5).map(({ title }) => `“${title}”`),
      more,
    });
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      "https://public-api.granola.ai/v1/notes?page_size=5",
      "https://public-api.granola.ai/v1/notes?page_size=10",
    ]);
  },
);

it("withholds changed, partial or invalid Granola continuations", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(firstNotes));
  vi.stubGlobal("fetch", request);
  const { granolaAnchor } = requirePage(await read("granola"));
  const change = (index: number, patch: object) =>
    granolaRows.map((row, i) => (i === index ? { ...row, ...patch } : row));
  for (const fields of [
    { hasMore: false, cursor: null },
    { notes: granolaRows, cursor: null },
    { notes: granolaRows.slice(0, 9) },
    { notes: [...firstNotes.notes.slice().reverse(), ...granolaRows.slice(5)] },
    { notes: change(0, { title: "Renamed" }) },
    { notes: change(0, { id: "not_123456789ABC10" }) },
    { notes: change(9, { id: note.id }) },
    { notes: change(5, { deleted_at: note.updated_at }) },
    { notes: change(9, { title: credentials("granola").token }) },
  ]) {
    request.mockResolvedValueOnce(Response.json({ ...firstNotes, ...fields }));
    await expect(read("granola", { granolaAnchor })).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
  }
});

it("rejects malformed or misplaced Granola anchors before a read", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const granolaAnchor of [
    undefined,
    null,
    "",
    "a".repeat(63),
    "A".repeat(64),
  ])
    await expect(
      read("granola", { granolaAnchor } as CloudInput),
    ).rejects.toThrow();
  const granolaAnchor = "a".repeat(64);
  await expect(read("granola", { granolaAnchor, page: 2 })).rejects.toThrow();
  for (const [id] of fixtures) {
    if (id === "granola") continue;
    const input = id === "higgsfield" ? { requestId } : {};
    await expect(read(id, { ...input, granolaAnchor })).rejects.toThrow();
  }
  expect(request).not.toHaveBeenCalled();
});

it.each([
  { cursor: undefined },
  { hasMore: undefined },
  { hasMore: true },
  { hasMore: true, cursor: "more", notes: [] },
  { notes: [note, note] },
  {
    notes: Array.from({ length: 6 }, (_, i) => ({
      ...note,
      id: `not_123456789ABC0${i}`,
    })),
  },
  ...[
    { object: "folder" },
    { deleted_at: undefined },
    { deleted_at: "2026-01-28T15:30:00Z" },
    { title: credentials("granola").token },
    { title: note.id },
    { title: undefined },
  ].map((fields) => ({
    notes: [note, { ...note, id: "not_123456789ABC01", ...fields }],
  })),
])(
  "withholds inconsistent or private Granola pages (case %#)",
  async (fields) => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ ...notesPage, ...fields }));
    vi.stubGlobal("fetch", request);
    await expect(read("granola")).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
    expect(request).toHaveBeenCalledTimes(1);
  },
);

const sentryOrgs = Array.from({ length: 11 }, (_, i) => ({
  id: String(7000 + i),
  name: "Team " + (i + 1),
  links: { regionUrl: "https://us.sentry.io" },
}));

it.each([6, 9, 10, 11])(
  "pages %i Sentry organizations without following a returned URL",
  async (size) => {
    const rows = sentryOrgs.slice(0, size);
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json(rows.slice(0, 6), {
          headers: { link: '<https://other.test>; rel="next"; results="true"' },
        }),
      )
      .mockResolvedValueOnce(
        Response.json(rows, {
          headers: {
            link: '<https://other.test>; rel="next"; results="false"',
          },
        }),
      );
    vi.stubGlobal("fetch", request);
    const { sentryAnchor } = requirePage(await read("sentry"));
    expect(sentryAnchor).toMatch(/^[a-f0-9]{64}$/);
    expect(await read("sentry", { sentryAnchor })).toStrictEqual({
      items: rows.slice(5, 10).map((o) => "“" + o.name + "”"),
      more: size > 10,
      sentryAnchor,
      sentryOffset: 5,
    });
    expect(request.mock.calls.map(([url]) => url)).toEqual(
      [6, 11].map(
        (limit) => "https://sentry.io/api/0/organizations/?per_page=" + limit,
      ),
    );
  },
);

it("rechecks Sentry IDs, names and region through the first unseen row", async () => {
  const first = sentryOrgs.slice(0, 6);
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(first));
  vi.stubGlobal("fetch", request);
  const { sentryAnchor } = requirePage(
    await read("sentry", { sentryRegion: "US" }),
  );
  expect(sentryAnchor).toBeDefined();
  const next = { sentryAnchor, sentryRegion: "US" } as const;
  for (const rows of [
    first.slice(0, 5),
    [...first].reverse(),
    [{ ...first[0], id: "9021" }, ...first.slice(1)],
    [...first.slice(0, 5), { ...first[5], name: "Renamed" }],
    [...first, first[0]],
    [...first, { name: "Missing ID", links: first[0]!.links }],
    [
      ...sentryOrgs.slice(0, 10),
      { ...sentryOrgs[10], links: { regionUrl: "https://de.sentry.io" } },
    ],
  ]) {
    request.mockResolvedValueOnce(Response.json(rows));
    await expect(read("sentry", next)).rejects.toThrow("Could not verify");
  }
  request.mockResolvedValueOnce(Response.json(first));
  await expect(read("sentry", { sentryAnchor })).rejects.toThrow(
    "Could not verify",
  );
  request.mockResolvedValueOnce(
    Response.json(first.map(({ name }) => ({ name }))),
  );
  expect(await read("sentry")).not.toHaveProperty("sentryAnchor");
});

it.each([
  ["EU", "https://de.sentry.io"],
  ["US", "https://us.sentry.io"],
] as const)(
  "reads Sentry organizations only from the %s endpoint",
  async (sentryRegion, regionUrl) => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json(
          [
            {
              name: "Orchid",
              slug: "private",
              links: { regionUrl, organizationUrl: "https://private.test" },
            },
          ],
          {
            headers: {
              link: '<https://private.test>; rel="next"; results="true"',
            },
          },
        ),
      );
    vi.stubGlobal("fetch", request);
    expect(await read("sentry", { sentryRegion })).toStrictEqual({
      items: ["“Orchid”"],
      more: true,
      sentryRegion,
    });
    expect(request.mock.calls).toMatchObject([
      [
        regionUrl + "/api/0/organizations/?per_page=6",
        {
          method: "GET",
          redirect: "error",
          cache: "no-store",
          headers: { Authorization: "Bearer " + token },
        },
      ],
    ]);
  },
);

it.each([
  undefined,
  "https://us.sentry.io",
  "https://de.sentry.io.private.test",
  "https://de.sentry.io/other",
])(
  "withholds even the first five Sentry organizations if the sixth region is %s",
  async (regionUrl) => {
    const rows = Array.from({ length: 6 }, (_, i) => ({
      name: "Orchid " + i,
      links: { regionUrl: i === 5 ? regionUrl : "https://de.sentry.io" },
    }));
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(rows));
    vi.stubGlobal("fetch", request);
    await expect(read("sentry", { sentryRegion: "EU" })).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
    expect(request).toHaveBeenCalledTimes(1);
  },
);

it("rejects other Sentry hosts and misplaced region arguments before reading", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const input of [
    { sentryRegion: undefined },
    { sentryAnchor: undefined },
    { sentryAnchor: "https://other.test" },
    { sentryAnchor: "a".repeat(64), page: 2 },
    { sentryRegion: "https://de.sentry.io" },
    { sentryRegion: "DE" },
    { sentryRegion: "US", page: 2 },
    { region: "EU" },
  ])
    await expect(read("sentry", input as CloudInput)).rejects.toThrow();
  await expect(read("neon", { sentryRegion: "US" })).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

it("limits the first page to five and never follows provider links", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json(
        Array.from({ length: 6 }, (_, i) => ({
          ...project,
          ref: projectRefAt(i),
        })),
      ),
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
  const first = requirePage(await read("supabase"));
  expect(first.items).toHaveLength(5);
  expect(first.more).toBe(true);
  expect(await read("sentry")).toEqual({ items: ["Name hidden"], more: true });
  expect(requirePage(await read("cloudflare")).more).toBe(true);
  expect(request).toHaveBeenCalledTimes(3);
});

it("keeps Supabase page boundaries across reorderings and includes statuses only on request", async () => {
  const projects = Array.from({ length: 11 }, (_, i) => ({
    ...project,
    ref: projectRefAt(i),
    name: `Project ${i + 1}`,
    status: i === 5 ? "ACTIVE_UNHEALTHY" : "ACTIVE_HEALTHY",
  }));
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(projects))
    .mockImplementation(async () => Response.json([...projects].reverse()));
  vi.stubGlobal("fetch", request);
  expect(await read("supabase")).toEqual({
    items: projects.slice(0, 5).map((p) => `“${p.name}” · us-east-1`),
    more: true,
  });
  expect(await read("supabase", { page: 2, statuses: true })).toEqual({
    items: projects
      .slice(5, 10)
      .map((p) => `“${p.name}” · us-east-1 · ${p.status}`),
    more: true,
  });
  expect(await read("supabase", { page: 3 })).toEqual({
    items: ["“Project 11” · us-east-1"],
    more: false,
  });
  expect(await read("supabase", { page: maxCloudPage })).toEqual({
    items: [],
    more: false,
  });
  expect(request).toHaveBeenCalledTimes(4);
  for (const [url, init] of request.mock.calls) {
    expect(url).toBe("https://api.supabase.com/v1/projects");
    expect(init?.method).toBe("GET");
  }
});

it("filters Supabase regions locally before paging, without broadening empty results", async () => {
  const region = "ap-south-1";
  const rows = [6, 5, 4, 3, 2, 1].flatMap((n) => [
    {
      ...project,
      ref: projectRefAt(n * 2),
      name: "Private",
      status: "INACTIVE",
    },
    {
      ...project,
      ref: projectRefAt(n * 2 - 1),
      name: `Project ${n}`,
      region,
      status: "ACTIVE_HEALTHY",
    },
  ]);
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => Response.json(rows));
  vi.stubGlobal("fetch", request);
  expect(await read("supabase", { region })).toEqual({
    items: [1, 2, 3, 4, 5].map((n) => `“Project ${n}” · ap-south-1`),
    more: true,
  });
  expect(await read("supabase", { region, page: 2, statuses: true })).toEqual({
    items: ["“Project 6” · ap-south-1 · ACTIVE_HEALTHY"],
    more: false,
  });
  expect(await read("supabase", { region: "eu-central-1" })).toEqual({
    items: [],
    more: false,
  });
  expect(request).toHaveBeenCalledTimes(3);
  for (const [url, init] of request.mock.calls) {
    expect(url).toBe("https://api.supabase.com/v1/projects");
    expect(init?.method).toBe("GET");
  }
});

it("selects only unhealthy or failed Supabase states and preserves their exact codes", async () => {
  const rows = supabaseProjectStates.map((status, i) => ({
    name: "Project " + i,
    ref: String.fromCharCode(97 + i).repeat(20),
    region: "ap-south-1",
    status,
  }));
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(rows));
  vi.stubGlobal("fetch", request);
  const report = await read("supabase", {
    projectStatus: "unhealthy or failed",
  });
  expect(report).toStrictEqual({
    items: [
      "“Project 2” · ap-south-1 · ACTIVE_UNHEALTHY",
      "“Project 6” · ap-south-1 · INIT_FAILED",
      "“Project 11” · ap-south-1 · RESTORE_FAILED",
      "“Project 13” · ap-south-1 · PAUSE_FAILED",
    ],
    more: false,
  });
  expect(request.mock.calls).toMatchObject([
    ["https://api.supabase.com/v1/projects", { method: "GET" }],
  ]);
});

it("restricts failed operations to the three exact Supabase failure states", async () => {
  const rows = supabaseProjectStates.map((status, i) => ({
    name: "Project " + i,
    ref: String.fromCharCode(97 + i).repeat(20),
    region: status === "PAUSE_FAILED" ? "us-east-1" : "ap-south-1",
    status,
  }));
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => Response.json(rows));
  vi.stubGlobal("fetch", request);
  const projectStatus = "failed operations";
  expect(
    await read("supabase", { projectStatus, supabaseRegionCounts: true }),
  ).toStrictEqual({
    projectStatus,
    total: 3,
    counts: { "ap-south-1": 2, "us-east-1": 1 },
  });
  expect(
    await read("supabase", { projectStatus, region: "ap-south-1" }),
  ).toStrictEqual({
    items: [
      "“Project 6” · ap-south-1 · INIT_FAILED",
      "“Project 11” · ap-south-1 · RESTORE_FAILED",
    ],
    more: false,
  });
  expect(request.mock.calls).toMatchObject(
    Array(2).fill(["https://api.supabase.com/v1/projects", { method: "GET" }]),
  );
});

it("filters Supabase by state and optional region before paging verified projects", async () => {
  const projectStatus = "ACTIVE_UNHEALTHY";
  const region = "ap-south-1";
  const rows = Array.from("abcdefgh", (letter, i) => ({
    ...project,
    name: `Project ${i}`,
    ref: letter.repeat(20),
    region: i === 1 ? project.region : region,
    status: i === 2 ? "UNKNOWN" : projectStatus,
  }));
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => Response.json(rows));
  vi.stubGlobal("fetch", request);
  expect(await read("supabase", { projectStatus, region })).toStrictEqual({
    items: [0, 3, 4, 5, 6].map(
      (i) => `“Project ${i}” · ${region} · ACTIVE_UNHEALTHY`,
    ),
    more: true,
  });
  request.mockResolvedValueOnce(Response.json([...rows].reverse()));
  expect(
    await read("supabase", { projectStatus, region, page: 2 }),
  ).toStrictEqual({
    items: ["“Project 7” · ap-south-1 · ACTIVE_UNHEALTHY"],
    more: false,
  });
  expect(await read("supabase", { projectStatus: "UNKNOWN" })).toStrictEqual({
    items: ["“Project 2” · ap-south-1 · UNKNOWN"],
    more: false,
  });
  expect(await read("supabase", { projectStatus: "INACTIVE" })).toStrictEqual({
    items: [],
    more: false,
  });
  expect(request).toHaveBeenCalledTimes(4);
  for (const [url, init] of request.mock.calls) {
    expect(url).toBe("https://api.supabase.com/v1/projects");
    expect(init?.method).toBe("GET");
  }
});

it("counts Supabase projects across regions without exposing project records", async () => {
  const rows = supabaseProjectStates.map((status, index) => ({
    ...project,
    ref: String.fromCharCode(97 + index).repeat(20),
    region: status === "ACTIVE_UNHEALTHY" ? "ap-south-1" : "us-east-1",
    status,
  }));
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => Response.json(rows));
  vi.stubGlobal("fetch", request);
  const query = { supabaseRegionCounts: true } as const;
  expect(await read("supabase", query)).toStrictEqual({
    projectStatus: null,
    total: 17,
    counts: { "us-east-1": 16, "ap-south-1": 1 },
  });
  expect(
    await read("supabase", { ...query, projectStatus: "unhealthy or failed" }),
  ).toStrictEqual({
    projectStatus: "unhealthy or failed",
    total: 4,
    counts: { "us-east-1": 3, "ap-south-1": 1 },
  });
  expect(
    await read("supabase", { ...query, projectStatus: "ACTIVE_UNHEALTHY" }),
  ).toStrictEqual({
    projectStatus: "ACTIVE_UNHEALTHY",
    total: 1,
    counts: { "ap-south-1": 1 },
  });
  const count = { supabaseCount: true } as const;
  expect(await read("supabase", count)).toStrictEqual({
    supabaseAnchor: expect.stringMatching(/^[a-f0-9]{64}$/) as unknown,
    total: 17,
    projectStatus: null,
    region: null,
  });
  const failed = {
    projectStatus: "failed operations",
    region: "us-east-1",
  } as const;
  expect(await read("supabase", { ...count, ...failed })).toStrictEqual({
    ...failed,
    supabaseAnchor: expect.stringMatching(/^[a-f0-9]{64}$/) as unknown,
    total: 3,
  });
  expect(
    await read("supabase", { ...count, ...failed, region: "ap-south-1" }),
  ).toStrictEqual({
    ...failed,
    region: "ap-south-1",
    total: 0,
  });
  expect(request).toHaveBeenCalledTimes(6);
});

it("binds a Supabase count to the matching references and filters, independent of order", async () => {
  const first = { ...project, status: "INACTIVE" };
  const second = { ...first, ref: projectRefAt(1), name: "Lily" };
  const rows = [first, second];
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => Response.json(rows));
  vi.stubGlobal("fetch", request);
  const scope = { region: first.region, projectStatus: "INACTIVE" } as const;
  const count = await read("supabase", { ...scope, supabaseCount: true });
  if (!("supabaseAnchor" in count) || !count.supabaseAnchor)
    throw Error("Missing match set");
  const { supabaseAnchor } = count;
  const query = { ...scope, supabaseAnchor };
  rows.reverse();
  expect(await read("supabase", query)).toStrictEqual({
    items: ["“Orchid” · us-east-1 · INACTIVE", "“Lily” · us-east-1 · INACTIVE"],
    more: false,
    supabaseAnchor,
  });
  await expect(read("supabase", { supabaseAnchor })).rejects.toThrow();
  rows[0] = { ...second, ref: projectRefAt(2) };
  await expect(read("supabase", query)).rejects.toThrow();
  rows.pop();
  await expect(read("supabase", query)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(5);
});

it("never widens invalid Supabase regional counts to a list", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const extra of [
    { page: 1 },
    { summary: true },
    { region: "us-east-1" },
    { projectStatus: "failed" },
    { projectStatus: undefined },
    { supabaseRegionCounts: false },
    { supabaseCount: true },
  ])
    await expect(
      read("supabase", { supabaseRegionCounts: true, ...extra } as CloudInput),
    ).rejects.toThrow();
  for (const extra of [
    { page: 1 },
    { region: "nowhere" },
    { projectStatus: "failed" },
    { summary: true },
  ])
    await expect(
      read("supabase", { supabaseCount: true, ...extra } as CloudInput),
    ).rejects.toThrow();
  for (const extra of [
    { page: 2 },
    { summary: true },
    { supabaseCount: true },
    { statuses: true },
    { supabaseAnchor: "" },
    { supabaseAnchor: undefined },
  ])
    await expect(
      read("supabase", {
        supabaseAnchor: "a".repeat(64),
        ...extra,
      } as CloudInput),
    ).rejects.toThrow();
  for (const [id] of fixtures)
    if (id !== "supabase")
      await expect(read(id, { supabaseRegionCounts: true })).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

it("counts all visible Supabase projects by status without returning any names or refs", async () => {
  const rows = Array.from("abcdefg", (letter, i) => ({
    ...project,
    ref: letter.repeat(20),
    region: i < 5 ? "us-east-1" : "ap-south-1",
    status: i < 5 ? "ACTIVE_HEALTHY" : i === 5 ? "ACTIVE_UNHEALTHY" : "UNKNOWN",
  }));
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => Response.json(rows));
  vi.stubGlobal("fetch", request);
  expect(await read("supabase", { summary: true })).toStrictEqual({
    total: 7,
    region: null,
    counts: { ACTIVE_HEALTHY: 5, ACTIVE_UNHEALTHY: 1, UNKNOWN: 1 },
  });
  expect(
    await read("supabase", { summary: true, region: "ap-south-1" }),
  ).toStrictEqual({
    total: 2,
    region: "ap-south-1",
    counts: { ACTIVE_UNHEALTHY: 1, UNKNOWN: 1 },
  });
  expect(
    await read("supabase", { summary: true, region: "eu-west-1" }),
  ).toStrictEqual({
    total: 0,
    region: "eu-west-1",
    counts: {},
  });
  expect(request).toHaveBeenCalledTimes(3);
  for (const [url, init] of request.mock.calls) {
    expect(url).toBe("https://api.supabase.com/v1/projects");
    expect(init?.method).toBe("GET");
  }
});

it("checks a Supabase ref locally when project names and regions coincide", async () => {
  const projectRef = "b".repeat(20);
  const rows = [
    { ...project, ref: "a".repeat(20), id: projectRef, status: "INACTIVE" },
    {
      ...project,
      ref: projectRef,
      organization_id: "hidden",
      status: "ACTIVE_HEALTHY",
    },
  ];
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => Response.json(rows));
  vi.stubGlobal("fetch", request);
  expect(await read("supabase", { projectRef })).toStrictEqual({
    projectRef,
    project: { region: project.region, status: "ACTIVE_HEALTHY" },
  });
  const missing = "c".repeat(20);
  expect(await read("supabase", { projectRef: missing })).toStrictEqual({
    projectRef: missing,
    project: null,
  });
  expect(request).toHaveBeenCalledTimes(2);
  for (const [url, init] of request.mock.calls) {
    expect(url).toBe("https://api.supabase.com/v1/projects");
    expect(init?.method).toBe("GET");
  }
});

it("withholds Supabase summaries, state and ref matches for incomplete or invalid lists", async () => {
  const first = { ...project, ref: "a".repeat(20), status: "INACTIVE" };
  const other = { ...first, ref: "b".repeat(20), region: "ap-south-1" };
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const response of [
    Response.json([first], {
      headers: { link: '<https://hidden.test>; rel="next"' },
    }),
    ...[
      { ref: first.ref },
      { ref: undefined },
      { ref: "B".repeat(20) },
      { status: "NEW" },
      { status: "unhealthy or failed" },
      { status: "failed operations" },
      { region: "unknown" },
      { name: "" },
    ].map((patch) => Response.json([first, { ...other, ...patch }])),
  ]) {
    request
      .mockResolvedValueOnce(response.clone())
      .mockResolvedValueOnce(response.clone())
      .mockResolvedValueOnce(response.clone())
      .mockResolvedValueOnce(response.clone())
      .mockResolvedValueOnce(response.clone())
      .mockResolvedValueOnce(response);
    await expect(
      read("supabase", { supabaseCount: true, region: first.region }),
    ).rejects.toThrow(/^Could not verify cloud reader results$/);
    await expect(
      read("supabase", {
        supabaseRegionCounts: true,
        projectStatus: "ACTIVE_UNHEALTHY",
      }),
    ).rejects.toThrow(/^Could not verify cloud reader results$/);
    await expect(read("supabase", { projectRef: first.ref })).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
    await expect(
      read("supabase", { projectStatus: "INACTIVE", region: first.region }),
    ).rejects.toThrow(/^Could not verify cloud reader results$/);
    await expect(
      read("supabase", {
        projectStatus: "unhealthy or failed",
        region: first.region,
      }),
    ).rejects.toThrow(/^Could not verify cloud reader results$/);
    await expect(
      read("supabase", { summary: true, region: first.region }),
    ).rejects.toThrow(/^Could not verify cloud reader results$/);
  }
});

it("rejects inconsistent Supabase counts, unknown states and extra fields", () => {
  const valid = { total: 1, region: null, counts: { INACTIVE: 1 } };
  for (const patch of [
    { total: 2 },
    { counts: { NEW: 1 } },
    { counts: { INACTIVE: 1, UNKNOWN: 0 } },
    { total: 2049, counts: { UNKNOWN: 2049 } },
    { items: ["private"] },
  ])
    expect(
      supabaseStatusSummary.safeParse({ ...valid, ...patch }).success,
    ).toBe(false);
});

it("checks exact Supabase names across all rows and narrows duplicates only by region", async () => {
  const first = {
    ...project,
    name: "Orchid API",
    organization_id: "hidden-a",
    status: "INACTIVE",
  };
  const second = {
    ...first,
    name: "ORCHID API",
    organization_id: "hidden-b",
    region: "ap-south-1",
    status: "ACTIVE_HEALTHY",
  };
  const others = Array.from({ length: 5 }, (_, i) => ({
    ...first,
    name: `Orchid API ${i}`,
  }));
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => Response.json([first, ...others, second]));
  vi.stubGlobal("fetch", request);
  const query = { projectName: "orchid api" };
  const ambiguous = { failure: "ambiguous_project" };
  expect(await read("supabase", query)).toStrictEqual(ambiguous);
  expect(await read("supabase", { ...query, region: second.region })).toEqual({
    items: ["“ORCHID API” · ap-south-1 · ACTIVE_HEALTHY"],
    more: false,
  });
  expect(await read("supabase", { projectName: "Orchid" })).toEqual({
    items: [],
    more: false,
  });
  first.region = second.region;
  expect(
    await read("supabase", { ...query, region: second.region }),
  ).toStrictEqual(ambiguous);
  expect(request).toHaveBeenCalledTimes(4);
  for (const [url, init] of request.mock.calls) {
    expect(url).toBe("https://api.supabase.com/v1/projects");
    expect(init?.method).toBe("GET");
  }
});

it("matches equivalent Devanagari spellings locally and keeps the Supabase label", async () => {
  const mumbai = {
    ...project,
    name: "\u0958िला API", // Precomposed QA. The query uses KA plus nukta.
    organization_id: "hidden-a",
    region: "ap-south-1",
    status: "ACTIVE_HEALTHY",
  };
  const query = { projectName: "क़िला api" };
  const other = {
    ...mumbai,
    name: query.projectName,
    organization_id: "hidden-b",
    region: "us-east-1",
    status: "INACTIVE",
  };
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => Response.json([mumbai, other]));
  vi.stubGlobal("fetch", request);
  expect(await read("supabase", query)).toStrictEqual({
    failure: "ambiguous_project",
  });
  expect(
    await read("supabase", { ...query, region: mumbai.region }),
  ).toStrictEqual({
    items: [`“${mumbai.name}” · ap-south-1 · ACTIVE_HEALTHY`],
    more: false,
  });
  expect(await read("supabase", { projectName: "किला api" })).toStrictEqual({
    items: [],
    more: false,
  });
  expect(request).toHaveBeenCalledTimes(3);
  for (const [url, init] of request.mock.calls) {
    expect(url).toBe("https://api.supabase.com/v1/projects");
    expect(init?.method).toBe("GET");
  }
});

it("withholds Supabase name checks on padded, invalid or incomplete lists", async () => {
  const row = { ...project, status: "ACTIVE_HEALTHY" };
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const response of [
    Response.json([{ ...row, name: " Orchid" }]),
    Response.json([row, { ...project, name: "Other" }]),
    Response.json([row], {
      headers: { link: '<https://hidden.test>; rel="next"' },
    }),
  ]) {
    request.mockResolvedValueOnce(response);
    await expect(
      read("supabase", { projectName: project.name }),
    ).rejects.toThrow(/^Could not verify cloud reader results$/);
  }
  expect(request).toHaveBeenCalledTimes(3);
});

it.each([{}, { statuses: true }, { region: "ap-south-1", page: 2 }] as const)(
  "withholds incomplete Supabase pages and checks references before filtering for %j",
  async (query) => {
    const rows = Array.from({ length: 6 }, (_, i) => ({
      ...project,
      ref: projectRefAt(i),
      region: "ap-south-1",
      status: "RESTORING",
    }));
    const request = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", request);
    for (const response of [
      Response.json(rows, {
        headers: { link: '<https://hidden.test>; rel="next"' },
      }),
      ...[project.ref, undefined, "A".repeat(20)].map((ref) =>
        Response.json([...rows, { ...project, ref, status: "INACTIVE" }]),
      ),
    ]) {
      request.mockResolvedValueOnce(response);
      await expect(read("supabase", query)).rejects.toThrow(
        /^Could not verify cloud reader results$/,
      );
    }
    expect(request).toHaveBeenCalledTimes(4);
  },
);

it("withholds a Supabase region page if another row cannot be verified", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json([
        project,
        { ...project, ref: projectRefAt(1), region: null },
      ]),
    );
  vi.stubGlobal("fetch", request);
  await expect(read("supabase", { region: project.region })).rejects.toThrow(
    /^Could not verify cloud reader results$/,
  );
  expect(request).toHaveBeenCalledTimes(1);
});

it("keeps unsafe labels hidden on a full final Supabase status page", async () => {
  const projects = [
    "UNKNOWN",
    "INACTIVE",
    "RESTORING",
    "PAUSE_FAILED",
    "RIGHTSIZING",
  ].map((status, i) => ({
    ...project,
    ref: projectRefAt(i),
    name: "[link](https://hidden.test)",
    status,
  }));
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(projects)),
  );
  expect(await read("supabase", { statuses: true })).toEqual({
    items: projects.map((p) => `Name hidden · us-east-1 · ${p.status}`),
    more: false,
  });
});

it.each([undefined, null, "active_healthy", "NEW_STATE", token])(
  "withholds the whole Supabase status page for an unverified status %j",
  async (status) => {
    const body = [
      { ...project, status: "COMING_UP" },
      { ...project, ref: projectRefAt(1), status },
    ];
    const request = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => Response.json(body));
    vi.stubGlobal("fetch", request);
    await expect(read("supabase", { statuses: true })).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
    expect(requirePage(await read("supabase")).items).toEqual([
      "“Orchid” · us-east-1",
      "“Orchid” · us-east-1",
    ]);
    expect(request).toHaveBeenCalledTimes(2);
  },
);

it("searches Neon once by partial name or ID and shows only five names and regions", async () => {
  const projects = [
    { ...neonProject, name: "API", id: "wild-orchid-123" },
    ...Array.from({ length: 5 }, (_, i) => ({
      ...neonProject,
      name: `Team ORCHID ${i + 1}`,
    })),
  ];
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ projects }));
  vi.stubGlobal("fetch", request);
  expect(await read("neon", { search: "OrchID" })).toEqual({
    items: projects.slice(0, 5).map((p) => `“${p.name}” · aws-us-east-1`),
    more: true,
  });
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(
    "https://console.neon.tech/api/v2/projects?limit=6&org_id=org-test&search=OrchID",
    expect.objectContaining({
      method: "GET",
      redirect: "error",
      cache: "no-store",
    }),
  );
});

const neonRows = Array.from({ length: 11 }, (_, i) => ({
  ...neonProject,
  id: `private-id-${i + 1}`,
  name: `Orchid API ${i + 1}`,
}));

const versionQuery = { neonVersions: true } as const;
const versionRows = neonRows.map((p, i) => ({
  ...p,
  pg_version: 14 + (i % 6),
}));

it("keeps Postgres versions aligned on the second Neon page and rejects a changed boundary", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const six = versionRows.slice(0, 6);
  const changed = versionRows.map((p, i) =>
    i === 5 ? { ...p, pg_version: 14 } : p,
  );
  for (const projects of [six, versionRows, changed, versionRows])
    request.mockResolvedValueOnce(Response.json({ projects }));
  const first = requirePage(await read("neon", versionQuery));
  expect(first.pgVersions).toEqual([14, 15, 16, 17, 18]);
  expect(first.neonAnchor).toMatch(/^[a-f0-9]{64}$/);
  const next = { ...versionQuery, neonAnchor: first.neonAnchor };
  const second = requirePage(await read("neon", next));
  expect(second.pgVersions).toEqual([19, 14, 15, 16, 17]);
  expect(second.items[0]).toBe("“Orchid API 6” · aws-us-east-1");
  expect(second.more).toBe(true);
  await expect(read("neon", next)).rejects.toThrow();
  await expect(
    read("neon", { neonAnchor: first.neonAnchor }),
  ).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(4);
});

it.each([
  { pg_version: undefined },
  { pg_version: "17" },
  { pg_version: 17.1 },
  { pg_version: 13 },
  { pg_version: 20 },
  { org_id: undefined },
  { org_id: "org-other" },
  { id: undefined },
  { id: versionRows[0]!.id },
])(
  "withholds Neon versions if the sixth project is unverified (%#)",
  async (patch) => {
    const projects = versionRows
      .slice(0, 6)
      .map((p, i) => (i === 5 ? { ...p, ...patch } : p));
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ projects }));
    vi.stubGlobal("fetch", request);
    await expect(read("neon", versionQuery)).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
    expect(request).toHaveBeenCalledTimes(1);
  },
);

it("never widens an incomplete Neon version request or combines unsupported filters", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const extra of [
    { search: "Orchid" },
    { neonCount: true },
    { neonRegionCounts: true },
    { neonVersions: false },
  ])
    await expect(
      read("neon", { ...versionQuery, ...extra } as CloudInput),
    ).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  for (const key of ["unavailable", "unavailable_project_ids"]) {
    request.mockResolvedValueOnce(
      Response.json({ projects: [], [key]: ["private"] }),
    );
    await expect(read("neon", versionQuery)).rejects.toThrow();
  }
  request.mockResolvedValueOnce(
    Response.json(
      { projects: [] },
      { headers: { Link: '<https://example.test>; rel="next"' } },
    ),
  );
  await expect(read("neon", versionQuery)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(3);
});

const regionQuery = { neonRegionCounts: true } as const;
const byVersion = { neonVersionCounts: true } as const;
const totalQuery = { neonCount: true } as const;
const matchQuery = { ...totalQuery, search: "OrchID" };
const regionMatches = { ...regionQuery, search: matchQuery.search };
const versionMatches = { ...byVersion, search: matchQuery.search };
const regionalProjects = Array.from({ length: 25 }, (_, i) => ({
  ...neonProject,
  id: `private-id-${i}`,
  pg_version: i === 0 ? 14 : 18,
  region_id: i === 0 ? "azure-gwc" : "aws-us-east-1",
}));

// A full first page without a cursor can only establish a lower bound.
it.each([0, 24, 25])(
  "groups %i Neon projects by major version without exposing labels or cursors",
  async (total) => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        projects: regionalProjects.slice(0, total),
        pagination: { cursor: total === 25 ? null : "private-cursor" },
      }),
    );
    vi.stubGlobal("fetch", request);
    expect(await read("neon", byVersion)).toStrictEqual({
      total,
      versionCounts: total ? { "14": 1, "18": total - 1 } : {},
      atLeast: total === 25,
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]).toMatchObject([
      "https://console.neon.tech/api/v2/projects?limit=25&org_id=org-test",
      { method: "GET", redirect: "error", cache: "no-store" },
    ]);
  },
);

it.each([0, 24, 25])(
  "counts %i Neon projects by region without exposing names or following cursors",
  async (total) => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        projects: regionalProjects.slice(0, total),
        pagination: { cursor: total === 25 ? null : "private-cursor" },
      }),
    );
    vi.stubGlobal("fetch", request);
    expect(await read("neon", regionQuery)).toStrictEqual({
      total,
      counts: total ? { "azure-gwc": 1, "aws-us-east-1": total - 1 } : {},
      atLeast: total === 25,
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]).toMatchObject([
      "https://console.neon.tech/api/v2/projects?limit=25&org_id=org-test",
      {
        method: "GET",
        redirect: "error",
        cache: "no-store",
        headers: { Authorization: "Bearer " + token },
      },
    ]);
  },
);

it.each([0, 1, 24, 25])(
  "returns only a total for %i visible Neon projects in one scoped GET",
  async (total) => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        projects: regionalProjects.slice(0, total),
        pagination: { cursor: total === 25 ? null : "private-cursor" },
      }),
    );
    vi.stubGlobal("fetch", request);
    expect(await read("neon", totalQuery)).toStrictEqual({
      total,
      atLeast: total === 25,
    });
    expect(request.mock.calls).toMatchObject([
      [
        "https://console.neon.tech/api/v2/projects?limit=25&org_id=org-test",
        { method: "GET", redirect: "error", cache: "no-store" },
      ],
    ]);
  },
);

it.each([0, 1, 24, 25])(
  "counts %i Neon matches by name or ID in one filtered GET",
  async (total) => {
    const projects = regionalProjects
      .slice(0, total)
      .map((p, i) => (i ? p : { ...p, name: "API", id: "wild-orchid-123" }));
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          projects,
          pagination: { cursor: total === 25 ? null : "private" },
        }),
      );
    vi.stubGlobal("fetch", request);
    expect(await read("neon", matchQuery)).toStrictEqual({
      total,
      atLeast: total === 25,
      searchDigest: createHash("sha256")
        .update(matchQuery.search)
        .digest("hex"),
    });
    expect(request.mock.calls).toMatchObject([
      [
        "https://console.neon.tech/api/v2/projects?limit=25&org_id=org-test&search=OrchID",
        { method: "GET", cache: "no-store", redirect: "error" },
      ],
    ]);
  },
);

for (const [query, field, first, rest] of [
  [regionMatches, "counts", "azure-gwc", "aws-us-east-1"],
  [versionMatches, "versionCounts", "14", "18"],
] as const) {
  it.each([0, 1, 24, 25])(
    `groups %i Neon matches into ${field} in one GET without exposing names or IDs`,
    async (total) => {
      const projects = regionalProjects
        .slice(0, total)
        .map((p, i) => (i ? p : { ...p, name: "API", id: "wild-orchid-123" }));
      const request = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          Response.json({
            projects,
            pagination: { cursor: total === 25 ? null : "private" },
          }),
        );
      vi.stubGlobal("fetch", request);
      expect(await read("neon", query)).toStrictEqual({
        total,
        atLeast: total === 25,
        [field]: {
          ...(total && { [first]: 1 }),
          ...(total > 1 && { [rest]: total - 1 }),
        },
        searchDigest: createHash("sha256").update(query.search).digest("hex"),
      });
      expect(request.mock.calls).toMatchObject([
        [
          "https://console.neon.tech/api/v2/projects?limit=25&org_id=org-test&search=OrchID",
          { method: "GET", cache: "no-store", redirect: "error" },
        ],
      ]);
    },
  );
}

const oneRegion = { neonCount: true, neonRegion: "aws-us-west-2" } as const;
const oneVersion = { neonCount: true, neonMajor: 16 } as const;
const regionalVersion = { ...oneRegion, ...oneVersion };
it("counts Neon projects only when both filters match on the same row", async () => {
  const rows = [
    { ...regionalProjects[0], region_id: "aws-us-east-1", pg_version: 16 },
    { ...regionalProjects[1], region_id: oneRegion.neonRegion, pg_version: 17 },
  ];
  const request = vi.fn<typeof fetch>().mockImplementation(async () =>
    Response.json({ projects: rows }),
  );
  vi.stubGlobal("fetch", request);
  const scope = { neonMajor: 16, neonRegion: oneRegion.neonRegion, atLeast: false };
  expect(await read("neon", regionalVersion)).toStrictEqual({
    ...scope,
    total: 2,
    matches: 0,
  });
  rows.push({ ...regionalProjects[2], region_id: oneRegion.neonRegion, pg_version: 16 });
  expect(await read("neon", regionalVersion)).toStrictEqual({
    ...scope,
    total: 3,
    matches: 1,
  });
  expect(request).toHaveBeenCalledTimes(2);
});

const regionalBreakdown = { ...byVersion, neonRegion: oneRegion.neonRegion };
it("groups only in-region Neon versions while counting every checked row", async () => {
  const projects = regionalProjects
    .slice(0, 4)
    .map((p, i) => (i === 2 ? p : { ...p, region_id: oneRegion.neonRegion }));
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ projects }));
  vi.stubGlobal("fetch", request);
  expect(await read("neon", regionalBreakdown)).toStrictEqual({
    neonRegion: oneRegion.neonRegion,
    total: 4,
    matches: 3,
    atLeast: false,
    versionCounts: { "14": 1, "18": 2 },
  });
  expect(request).toHaveBeenCalledTimes(1);
});

const countQueries = [
  regionalBreakdown,
  regionalVersion,
  oneVersion,
  oneRegion,
  regionQuery,
  totalQuery,
  matchQuery,
  regionMatches,
  byVersion,
  versionMatches,
];
it.each(countQueries)(
  "counts one more verified Neon page with the same query and deadline (%j)",
  async (query) => {
    const request = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", request);
    const cursor = "abc+/==";
    const url =
      "https://console.neon.tech/api/v2/projects?limit=25&org_id=org-test" +
      ("search" in query ? "&search=OrchID" : "");
    for (const size of [0, 1, 24, 25]) {
      const rows = regionalProjects
        .slice(0, size)
        .map((p, i) => ({
          ...p,
          id: "extra-" + i,
          region_id: "aws-us-west-2",
          pg_version: 16,
        }));
      request
        .mockClear()
        .mockResolvedValueOnce(
          Response.json({ projects: regionalProjects, pagination: { cursor } }),
        )
        .mockResolvedValueOnce(
          Response.json({
            projects: rows,
            pagination: { cursor: size ? "next" : cursor },
          }),
        );
      const result = await read("neon", query);
      expect(result).toStrictEqual({
        total: 25 + size,
        atLeast: size === 25,
        secondPage: true,
        ...("search" in query && {
          searchDigest: createHash("sha256")
            .update(matchQuery.search)
            .digest("hex"),
        }),
        ...("neonVersionCounts" in query && {
          versionCounts: {
            ...(!("neonRegion" in query) && { "14": 1, "18": 24 }),
            ...(size && { "16": size }),
          },
        }),
        ...("neonMajor" in query && {
          neonMajor: query.neonMajor,
          matches: size,
        }),
        ...("neonRegion" in query && {
          neonRegion: query.neonRegion,
          matches: size,
        }),
        ...("neonRegionCounts" in query && {
          counts: {
            "azure-gwc": 1,
            "aws-us-east-1": 24,
            ...(size && { "aws-us-west-2": size }),
          },
        }),
      });
      expect(request.mock.calls).toMatchObject([
        [url, { method: "GET" }],
        [
          url + "&cursor=abc%2B%2F%3D%3D",
          {
            method: "GET",
            redirect: "error",
            cache: "no-store",
            headers: { Authorization: "Bearer " + token },
          },
        ],
      ]);
      expect(request.mock.calls[1]?.[1]?.signal).toBe(
        request.mock.calls[0]?.[1]?.signal,
      );
    }
  },
);

it("withholds the entire Neon count on an unverifiable continuation", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const cursor = "private";
  const first = () =>
    Response.json({ projects: regionalProjects, pagination: { cursor } });
  const row = { ...regionalProjects[0], id: "other" };
  const second = { projects: [row], pagination: { cursor: "next" } };
  for (const response of [
    Response.json({ ...second, projects: [regionalProjects[0]] }),
    Response.json({ ...second, projects: [{ ...row, org_id: "org-other" }] }),
    Response.json({ ...second, projects: [{ ...row, name: "Rose" }] }),
    Response.json({ ...second, projects: [{ ...row, pg_version: null }] }),
    Response.json({ ...second, projects: [{ ...row, region_id: "private" }] }),
    Response.json({ ...second, unavailable_project_ids: ["hidden"] }),
    Response.json({ ...second, unavailable: ["hidden"] }),
    Response.json({ ...second, pagination: { cursor } }),
    Response.json({ ...second, projects: [] }),
    Response.json({ projects: [row] }),
    Response.json(second, {
      headers: { Link: '<https://example.test>; rel="next"' },
    }),
  ]) {
    request
      .mockClear()
      .mockResolvedValueOnce(first())
      .mockResolvedValueOnce(response);
    await expect(read("neon", versionMatches)).rejects.toThrow(
      "Could not verify cloud reader results",
    );
    expect(request).toHaveBeenCalledTimes(2);
  }
  request
    .mockClear()
    .mockResolvedValueOnce(first())
    .mockResolvedValueOnce(
      new Response("private", {
        status: 429,
        headers: { "Retry-After": "60" },
      }),
    );
  expect(await read("neon", versionMatches)).toStrictEqual({
    failure: "rate_limited",
    retryMinutes: 1,
  });
  expect(request).toHaveBeenCalledTimes(2);
});

it("checks the whole first Neon page before using its cursor", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const projects = [
    ...regionalProjects.slice(0, 24),
    { ...regionalProjects[24], region_id: "unknown" },
  ];
  request.mockResolvedValueOnce(
    Response.json({ projects, pagination: { cursor: "private" } }),
  );
  await expect(read("neon", totalQuery)).rejects.toThrow(
    "Could not verify cloud reader results",
  );
  expect(request).toHaveBeenCalledTimes(1);
});

it("never sends a malformed or credential-bearing Neon count cursor", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const cursor of [
    token,
    "unsafe\nvalue",
    "a".repeat(1025),
    "https://example.test/?key=private",
  ]) {
    request
      .mockClear()
      .mockResolvedValueOnce(
        Response.json({ projects: regionalProjects, pagination: { cursor } }),
      );
    await expect(read("neon", totalQuery)).rejects.toThrow(
      "Could not verify cloud reader results",
    );
    expect(request).toHaveBeenCalledTimes(1);
  }
});

it.each(countQueries)(
  "withholds Neon counts on partial data or an unverified final row (%j)",
  async (query) => {
    const request = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", request);
    const projects = regionalProjects.slice(0, 24);
    const last = (patch: object) => ({
      projects: [...projects, { ...regionalProjects[24], ...patch }],
    });
    const cases = [
      last({ id: undefined }),
      last({ id: " " }),
      last({ id: "private-id-0" }),
      last({ name: " " }),
      last({ org_id: undefined }),
      last({ org_id: "org-other" }),
      last({ region_id: "aws-private-name-1" }),
      last({ region_id: undefined }),
      { projects, unavailable_project_ids: ["hidden"] },
      { projects, unavailable: ["hidden"] },
      { projects: [...regionalProjects, { ...neonProject, id: "extra" }] },
    ];
    if ("search" in query) cases.push(last({ name: "Rose" }));
    if ("neonVersionCounts" in query || "neonMajor" in query)
      for (const pg_version of [undefined, null, "17", 17.5, 13, 20])
        cases.push(last({ pg_version }));
    for (const body of cases) {
      request.mockResolvedValueOnce(Response.json(body));
      await expect(read("neon", query)).rejects.toThrow(
        /^Could not verify cloud reader results$/,
      );
    }
    expect(request).toHaveBeenCalledTimes(cases.length);
  },
);

it.each(countQueries)(
  "refuses mixed or misplaced Neon counts before fetching (%j)",
  async (query) => {
    const request = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", request);
    for (const input of [
      { ...oneVersion, search: "Orchid" },
      { ...regionalVersion, search: "Orchid" },
      { ...regionalVersion, neonRegion: "unknown" },
      { ...regionalVersion, neonRegion: undefined },
      { ...regionalVersion, neonMajor: 16.2 },
      { ...regionalVersion, neonVersionCounts: true },
      { ...regionalBreakdown, search: "Orchid" },
      { ...regionalBreakdown, neonRegion: "unknown" },
      { ...regionalBreakdown, neonMajor: 17 },
      { ...oneVersion, ...byVersion },
      { ...oneVersion, neonMajor: 16.2 },
      { ...oneVersion, neonMajor: 20 },
      { ...oneVersion, neonMajor: "16" },
      { ...oneRegion, search: "Orchid" },
      { ...oneRegion, neonRegion: "unknown" },
      { ...oneRegion, neonRegionCounts: true },
      { ...regionQuery, search: "" },
      { ...query, search: "db&org_id=other" },
      { ...query, search: token },
      { ...query, search: undefined },
      { ...query, neonAnchor: "a".repeat(64) },
      { ...query, page: 2 },
      { ...regionQuery, ...totalQuery },
      { ...byVersion, ...versionQuery },
      { ...byVersion, ...totalQuery },
      { ...byVersion, ...regionQuery },
      { ...byVersion, search: "" },
      { neonCount: false },
      { neonRegionCounts: false },
    ])
      await expect(read("neon", input as CloudInput)).rejects.toThrow();
    for (const [id] of fixtures)
      if (id !== "neon") await expect(read(id, query)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  },
);

it.each([6, 10, 11])(
  "continues Neon at the sixth project out of %i",
  async (count) => {
    const input: CloudInput = count === 6 ? {} : { search: "Orchid API" };
    const request = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", request);
    for (const limit of [6, count])
      request.mockResolvedValueOnce(
        Response.json({
          projects: neonRows.slice(0, limit),
          pagination: { cursor: "private-cursor" },
        }),
      );
    const labels = neonRows
      .slice(0, count)
      .map((p) => `“${p.name}” · aws-us-east-1`);
    const { neonAnchor, ...first } = requirePage(await read("neon", input));
    expect(neonAnchor).toMatch(/^[a-f0-9]{64}$/);
    expect(first).toStrictEqual({
      items: labels.slice(0, 5),
      more: true,
    });
    expect(await read("neon", { ...input, neonAnchor })).toStrictEqual({
      items: labels.slice(5, 10),
      more: count > 10,
    });
    expect(request.mock.calls.map(([url]) => url)).toEqual(
      [6, 11].map(
        (limit) =>
          `https://console.neon.tech/api/v2/projects?limit=${limit}&org_id=org-test` +
          (input.search ? "&search=Orchid%20API" : ""),
      ),
    );
  },
);

it("rejects changed Neon prefixes and unverified rows through the eleventh", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ projects: neonRows.slice(0, 6) }));
  vi.stubGlobal("fetch", request);
  const search = "Orchid";
  const { neonAnchor } = requirePage(await read("neon", { search }));
  const change = (index: number, patch: object) =>
    neonRows.map((p, i) => (i === index ? { ...p, ...patch } : p));
  for (const projects of [
    neonRows.slice(0, 5),
    neonRows.slice().reverse(),
    change(0, { id: "different" }),
    change(1, { region_id: "aws-us-west-2" }),
    change(5, { name: "Orchid API 6 " }),
    change(10, { id: "private-id-1" }),
    change(10, { id: undefined }),
    change(10, { id: " " }),
    change(10, { org_id: "org-other" }),
    change(10, { name: "Unrelated" }),
  ]) {
    request.mockResolvedValueOnce(Response.json({ projects }));
    await expect(read("neon", { search, neonAnchor })).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
  }
  request.mockResolvedValueOnce(Response.json({ projects: neonRows }));
  await expect(read("neon", { neonAnchor })).rejects.toThrow();
});

it("encodes a Neon search and accepts no matches without following the cursor", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ projects: [], pagination: { cursor: "end" } }),
    );
  vi.stubGlobal("fetch", request);
  expect(await read("neon", { search: "Orchid API" })).toEqual({
    items: [],
    more: false,
  });
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    "https://console.neon.tech/api/v2/projects?limit=6&org_id=org-test&search=Orchid%20API",
  ]);
});

it.each([
  { org_id: "org-other" },
  { org_id: undefined },
  { name: "Other", id: "wild-flower-123" },
  { name: "Other", id: ["orchid"] },
  { name: "Other", description: "Orchid" },
])(
  "withholds all Neon matches for an unverified sixth row %j",
  async (last) => {
    const projects = [
      ...Array.from({ length: 5 }, () => neonProject),
      { ...neonProject, ...last },
    ];
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ projects }));
    vi.stubGlobal("fetch", request);
    await expect(read("neon", { search: "orchid" })).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
    expect(request).toHaveBeenCalledTimes(1);
  },
);

it("rejects unavailable Neon matches and still accepts an unfiltered list without row organization IDs", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        projects: [neonProject],
        unavailable_project_ids: ["hidden"],
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ projects: [{ ...neonProject, org_id: undefined }] }),
    );
  vi.stubGlobal("fetch", request);
  await expect(read("neon", { search: "orchid" })).rejects.toThrow(
    /^Could not verify cloud reader results$/,
  );
  expect(await read("neon")).toEqual({
    items: ["“Orchid” · aws-us-east-1"],
    more: false,
  });
  expect(request).toHaveBeenCalledTimes(2);
});

it("rejects malformed or unsupported searches before fetching", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const search of [
    undefined,
    null,
    1,
    "",
    " Orchid",
    "../invalid",
    "x&org_id=other",
    "मुंबई ऐप",
    "prefix-" + token,
    token.toUpperCase(),
  ])
    await expect(read("neon", { search } as CloudInput)).rejects.toThrow();
  for (const neonAnchor of [
    undefined,
    null,
    "",
    "a".repeat(63),
    "A".repeat(64),
  ])
    await expect(read("neon", { neonAnchor } as CloudInput)).rejects.toThrow();
  await expect(read("neon", { search: "Orchid", page: 2 })).rejects.toThrow();
  for (const [id] of fixtures) {
    if (id === "neon") continue;
    const input = id === "higgsfield" ? { requestId } : {};
    await expect(read(id, { ...input, search: "Orchid" })).rejects.toThrow();
    await expect(
      read(id, { ...input, neonAnchor: "a".repeat(64) }),
    ).rejects.toThrow();
  }
  expect(request).not.toHaveBeenCalled();
});

const countRows = Array.from({ length: 50 }, (_, i) => ({
  ...zone,
  id: (i + 1).toString(16).padStart(32, "0"),
  status: "pending",
}));
const countInfo = { page: 1, per_page: 50, count: 1 };
const zoneSummary = { zoneSummary: true } as const;
it.each([
  [0, { total_count: 0, total_pages: 0 }, false],
  [4, { total_count: 4 }, false],
  [50, { total_count: 50, total_pages: 1 }, false],
  [50, {}, true],
  [50, { total_count: 90, total_pages: 2 }, true],
] as const)(
  "summarizes %i Cloudflare zones with %j in one read",
  async (checked, meta, partial) => {
    const result = countRows.slice(0, checked).map((row, i) => ({
      ...row,
      status: ["active", "moved", "initializing"][i] ?? "pending",
    }));
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        success: true,
        result,
        result_info: { ...countInfo, count: checked, ...meta },
      }),
    );
    vi.stubGlobal("fetch", request);
    expect(await read("cloudflare", zoneSummary)).toStrictEqual({
      checked,
      partial,
      counts: checked
        ? { active: 1, moved: 1, initializing: 1, pending: checked - 3 }
        : { active: 0, moved: 0, initializing: 0, pending: 0 },
    });
    expect(request.mock.calls).toMatchObject([
      [
        "https://api.cloudflare.com/client/v4/zones?page=1&per_page=50&order=name&direction=asc",
        { method: "GET", redirect: "error", cache: "no-store" },
      ],
    ]);
  },
);

it("withholds a Cloudflare status breakdown on incomplete or inconsistent evidence", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const bodies = [
    { result_info: undefined },
    { result_info: { ...countInfo, total_count: 90 } },
    { result_info: { ...countInfo, count: 2 } },
    { result: [{ ...countRows[0], status: "paused" }] },
    { result: [{ ...countRows[0], status: undefined }] },
    {
      result: [countRows[0], countRows[0]],
      result_info: { ...countInfo, count: 2 },
    },
  ];
  for (const body of bodies) {
    request.mockResolvedValueOnce(
      Response.json({
        success: true,
        result: [countRows[0]],
        result_info: countInfo,
        ...body,
      }),
    );
    await expect(read("cloudflare", zoneSummary)).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
  }
  request.mockResolvedValueOnce(
    Response.json(
      { success: true, result: [countRows[0]], result_info: countInfo },
      { headers: { Link: '<https://hidden.test/>; rel="next"' } },
    ),
  );
  await expect(read("cloudflare", zoneSummary)).rejects.toThrow(
    /^Could not verify cloud reader results$/,
  );
  expect(request).toHaveBeenCalledTimes(bodies.length + 1);
});

it.each([
  [0, { total_count: 90, total_pages: 0 }, "pending", 0, false],
  [8, { total_count: 90, total_pages: 1 }, "pending", 8, false],
  [50, { total_count: 90, total_pages: 1 }, "pending", 50, false],
  [50, { total_count: 90, total_pages: 2 }, "pending", 50, true],
  [50, { total_count: 50 }, "pending", 50, false],
  [50, { total_count: 90 }, "pending", 50, true],
  [50, {}, "pending", 50, true],
  [50, { total_count: 90, total_pages: 2 }, null, 90, false],
  [50, {}, null, 50, true],
  [8, {}, null, 8, false],
] as const)(
  "counts %i Cloudflare rows with %j and status %s in one read",
  async (count, totals, status, total, atLeast) => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        success: true,
        result: countRows.slice(0, count),
        result_info: { ...countInfo, count, ...totals },
      }),
    );
    vi.stubGlobal("fetch", request);
    const filter = status ? { status } : {};
    expect(
      await read("cloudflare", { zoneCount: true, ...filter }),
    ).toStrictEqual({ total, status, atLeast });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      "https://api.cloudflare.com/client/v4/zones?page=1&per_page=50&order=name&direction=asc" +
        (status ? "&status=pending" : ""),
      expect.objectContaining({ method: "GET", redirect: "error" }),
    );
  },
);

it.each([
  { result_info: undefined },
  { result_info: { ...countInfo, count: 0 } },
  { result_info: { ...countInfo, page: 2 } },
  { result_info: { ...countInfo, per_page: 5 } },
  { result_info: { ...countInfo, total_count: 0 } },
  { result_info: { ...countInfo, total_pages: 0 } },
  { result_info: { ...countInfo, total_pages: 2 } },
  { result: [{ ...zone, status: "pending" }] },
  { result: [{ ...countRows[0], status: "active" }] },
  {
    result: [countRows[0], countRows[0]],
    result_info: { ...countInfo, count: 2 },
  },
])("withholds unverified Cloudflare zone counts (case %#)", async (body) => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
    Response.json({
      success: true,
      result: countRows.slice(0, 1),
      result_info: countInfo,
      ...body,
    }),
  );
  vi.stubGlobal("fetch", request);
  await expect(
    read("cloudflare", { zoneCount: true, status: "pending" }),
  ).rejects.toThrow(/^Could not verify cloud reader results$/);
  expect(request).toHaveBeenCalledTimes(1);
});

it("rejects malformed or misplaced zone count arguments before fetching", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const extra of [
    { page: 1 },
    { status: "pending" },
    { zoneCount: true },
    { zoneName: zone.name },
  ])
    await expect(
      read("cloudflare", { ...zoneSummary, ...extra } as CloudInput),
    ).rejects.toThrow();
  for (const extra of [
    { page: 1 },
    { zoneName: zone.name },
    { status: "unknown" },
    { zoneCount: false },
  ])
    await expect(
      read("cloudflare", { zoneCount: true, ...extra } as CloudInput),
    ).rejects.toThrow();
  for (const [id] of fixtures)
    if (id !== "cloudflare") {
      await expect(read(id, { zoneCount: true })).rejects.toThrow();
      await expect(read(id, zoneSummary)).rejects.toThrow();
    }
  expect(request).not.toHaveBeenCalled();
});

const zoneAccountId = "0123456789abcdef".repeat(2);
const scopedCount = {
  zoneCount: true,
  status: "pending",
  zoneAccountId,
} as const;
it.each([
  [0, 1, false],
  [2, 1, false],
  [50, 1, false],
  [50, 2, true],
  [50, undefined, true],
] as const)(
  "checks both Cloudflare filters across %i zones with %s pages",
  async (total, total_pages, atLeast) => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        success: true,
        result: countRows
          .slice(0, total)
          .map((row) => ({
            ...row,
            account: { id: zoneAccountId.toUpperCase() },
          })),
        result_info: {
          ...countInfo,
          count: total,
          total_count: 91,
          total_pages,
        },
      }),
    );
    vi.stubGlobal("fetch", request);
    expect(await read("cloudflare", scopedCount)).toStrictEqual({
      zoneAccountId,
      status: "pending",
      total,
      atLeast,
    });
    expect(request.mock.calls).toMatchObject([
      [
        "https://api.cloudflare.com/client/v4/zones?page=1&per_page=50&order=name&direction=asc&status=pending&account.id=" +
          zoneAccountId +
          "&match=all",
        { method: "GET", redirect: "error", cache: "no-store" },
      ],
    ]);
  },
);
it("withholds scoped counts when a row or continuation contradicts the filters", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const rows = countRows
    .slice(0, 2)
    .map((row) => ({ ...row, account: { id: zoneAccountId } }));
  for (const patch of [
    { account: undefined },
    { account: { id: "b".repeat(32) } },
    { status: "active" },
    { id: rows[0]?.id },
    null,
  ]) {
    const body = {
      success: true,
      result: [rows[0], { ...rows[1], ...patch }],
      result_info: { ...countInfo, count: 2, total_count: 91 },
    };
    request.mockResolvedValueOnce(
      Response.json(
        body,
        patch
          ? {}
          : { headers: { Link: '<https://private.test>; rel="next"' } },
      ),
    );
    await expect(read("cloudflare", scopedCount)).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
  }
  expect(request).toHaveBeenCalledTimes(5);
});

const accountSummary = { ...zoneSummary, zoneAccountId };

const pauseCount = { zonePauseCount: true } as const;
const pauseList = { zonePauseList: true } as const;
it("rechecks all 50 zones before returning the next five paused names", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const result = countRows.map((row, i) => ({
    ...row,
    name: `Zone-${i}.test`,
    account: { id: zoneAccountId },
    status: "active",
    paused: i % 2 === 1,
  }));
  const input = { ...pauseList, zoneAccountId };
  const respond = (last: object) =>
    request.mockResolvedValueOnce(
      Response.json({
        success: true,
        result: [...result.slice(0, -1), { ...result.at(-1), ...last }],
        result_info: {
          ...countInfo,
          count: 50,
          total_pages: 2,
          total_count: 75,
        },
      }),
    );
  for (const invalid of [
    { paused: undefined },
    { paused: "true" },
    { id: result[0]!.id },
    { name: "zone-1.test" },
    { account: { id: "e".repeat(32) } },
  ]) {
    respond(invalid);
    await expect(read("cloudflare", input)).rejects.toThrow();
  }
  respond({});
  const first = await read("cloudflare", input);
  if (!("zonePauseAnchor" in first)) throw Error("Missing pause anchor");
  const { zonePauseAnchor } = first;
  expect(zonePauseAnchor).toMatch(/^[a-f0-9]{64}$/);
  expect(first).toStrictEqual({
    zoneAccountId,
    zonePauseAnchor,
    checked: 50,
    partial: true,
    paused: 25,
    names: [1, 3, 5, 7, 9].map((i) => `zone-${i}.test`),
  });
  const next = { ...input, zonePauseAnchor };
  for (const change of [
    { paused: false },
    { name: "other.test" },
    { id: "f".repeat(32) },
  ]) {
    respond(change);
    await expect(read("cloudflare", next)).rejects.toThrow();
  }
  respond({});
  expect(await read("cloudflare", next)).toStrictEqual({
    ...first,
    offset: 5,
    names: [11, 13, 15, 17, 19].map((i) => `zone-${i}.test`),
  });
  expect(request).toHaveBeenCalledTimes(10);
  for (const call of request.mock.calls)
    expect(call).toMatchObject([
      "https://api.cloudflare.com/client/v4/zones?page=1&per_page=50&order=name&direction=asc&account.id=" +
        zoneAccountId,
      { method: "GET", cache: "no-store", redirect: "error" },
    ]);
});

it("rejects mixed paused list requests before any read", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const extra of [
    pauseCount,
    zoneSummary,
    { zonePauseAnchor: "invalid" },
    { offset: 5 },
    { page: 2 },
    { status: "active" },
    { zoneAccountId: "invalid" },
  ])
    await expect(
      read("cloudflare", { ...pauseList, ...extra } as CloudInput),
    ).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});
it.each([
  [0, 0, false],
  [3, 3, false],
  [50, 50, false],
  [50, 91, true],
  [50, undefined, true],
] as const)(
  "counts pause flags for %i of %s zones without returning names",
  async (checked, total_count, partial) => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        success: true,
        result: countRows.slice(0, checked).map((row, i) => ({
          ...row,
          status: "active",
          paused: i % 2 === 0,
        })),
        result_info: { ...countInfo, count: checked, total_count },
      }),
    );
    vi.stubGlobal("fetch", request);
    expect(await read("cloudflare", pauseCount)).toStrictEqual({
      checked,
      partial,
      paused: Math.ceil(checked / 2),
    });
    expect(request.mock.calls).toMatchObject([
      [
        "https://api.cloudflare.com/client/v4/zones?page=1&per_page=50&order=name&direction=asc",
        { method: "GET", redirect: "error", cache: "no-store" },
      ],
    ]);
  },
);

it("requires explicit pause flags, distinct rows and the selected account", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const input = { ...pauseCount, zoneAccountId };
  for (const extra of [
    { status: "active" },
    { zoneName: zone.name },
    { page: 1 },
    zoneSummary,
    { zoneCount: true },
  ])
    await expect(
      read("cloudflare", { ...input, ...extra } as CloudInput),
    ).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  const row = {
    ...countRows[0],
    paused: false,
    account: { id: zoneAccountId },
  };
  const body = {
    success: true,
    result: [row],
    result_info: { ...countInfo, total_count: 91 },
  };
  for (const invalid of [
    ...[undefined, "true", 0, null].map((paused) => ({
      result: [{ ...row, paused }],
    })),
    { result: [{ ...row, account: undefined }] },
    { result: [{ ...row, account: { id: "f".repeat(32) } }] },
    { result: [row, row], result_info: { ...countInfo, count: 2 } },
    { result_info: { ...countInfo, count: 2 } },
  ]) {
    request.mockResolvedValueOnce(Response.json({ ...body, ...invalid }));
    await expect(read("cloudflare", input)).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
  }
  request.mockResolvedValueOnce(
    Response.json(body, {
      headers: { Link: '<https://hidden.test/>; rel="next"' },
    }),
  );
  await expect(read("cloudflare", input)).rejects.toThrow();
  request.mockResolvedValueOnce(Response.json(body));
  expect(await read("cloudflare", input)).toStrictEqual({
    zoneAccountId,
    checked: 1,
    partial: false,
    paused: 0,
  });
  expect(request.mock.calls.at(-1)?.[0]).toBe(
    "https://api.cloudflare.com/client/v4/zones?page=1&per_page=50&order=name&direction=asc&account.id=" +
      zoneAccountId,
  );
});

it.each([
  [0, 0, false],
  [3, 1, false],
  [50, 1, false],
  [50, 2, true],
  [50, undefined, true],
] as const)(
  "counts %i zones in one account with %s pages",
  async (checked, total_pages, partial) => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        success: true,
        result: countRows.slice(0, checked).map((row) => ({
          ...row,
          account: { id: zoneAccountId.toUpperCase(), name: "private" },
        })),
        result_info: {
          ...countInfo,
          count: checked,
          total_count: 91,
          total_pages,
        },
      }),
    );
    vi.stubGlobal("fetch", request);
    expect(await read("cloudflare", accountSummary)).toStrictEqual({
      checked,
      partial,
      zoneAccountId,
      counts: { active: 0, moved: 0, initializing: 0, pending: checked },
    });
    expect(request.mock.calls).toMatchObject([
      [
        "https://api.cloudflare.com/client/v4/zones?page=1&per_page=50&order=name&direction=asc&account.id=" +
          zoneAccountId,
        { method: "GET", redirect: "error", cache: "no-store" },
      ],
    ]);
  },
);

it.each([undefined, {}, { id: "b".repeat(32) }, { id: "private" }])(
  "rejects an unverified account anywhere in the breakdown (case %#)",
  async (account) => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        success: true,
        result: [
          { ...countRows[0], account: { id: zoneAccountId } },
          { ...countRows[1], account },
        ],
        result_info: { ...countInfo, count: 2, total_count: 91 },
      }),
    );
    vi.stubGlobal("fetch", request);
    await expect(read("cloudflare", accountSummary)).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
    expect(request).toHaveBeenCalledTimes(1);
  },
);

const scopedLookup = { zoneName: zone.name, zoneAccountId };
const scopedZone = {
  ...zone,
  name: "ORCHID.test",
  account: { name: "hidden", id: zoneAccountId.toUpperCase() },
};

const nsQuery = { zoneName: zone.name, zoneNameservers: true } as const;
const standardPair = ["alpha.ns.cloudflare.com", "beta.ns.cloudflare.com"];
const advancedSet = [
  "red.foundationdns.org",
  "blue.foundationdns.net",
  "red.foundationdns.com",
];
it.each([standardPair, advancedSet].map((servers) => ({ servers })))(
  "returns only complete assigned Cloudflare nameservers from one full zone ($servers)",
  async ({ servers }) => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        success: true,
        result: [
          {
            ...scopedZone,
            type: "full",
            status: "pending",
            vanity_name_servers: [],
            name_servers: servers.map((s) => s.toUpperCase()),
            original_name_servers: ["private.test"],
            verification_key: "hidden",
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", request);
    expect(
      await read("cloudflare", { ...nsQuery, zoneAccountId }),
    ).toStrictEqual({
      zoneName: zone.name,
      zoneAccountId,
      nameservers: servers,
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]).toMatchObject([
      "https://api.cloudflare.com/client/v4/zones?page=1&per_page=5&order=name&direction=asc&name=orchid.test&account.id=" +
        zoneAccountId,
      { method: "GET", redirect: "error", cache: "no-store" },
    ]);
  },
);

it("gets Cloudflare status and assigned nameservers from one full zone or neither", async () => {
  const query = {
    ...nsQuery,
    zoneNameservers: "withStatus",
    zoneAccountId,
  } as const;
  const row = {
    ...scopedZone,
    type: "full",
    status: "pending",
    name_servers: advancedSet,
    original_name_servers: ["legacy.test"],
    verification_key: "private",
  };
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const respond = (result: unknown[]) =>
    request.mockResolvedValueOnce(Response.json({ success: true, result }));
  respond([row]);
  expect(await read("cloudflare", query)).toStrictEqual({
    zoneName: zone.name,
    zoneAccountId,
    status: "pending",
    nameservers: advancedSet,
  });
  expect(request).toHaveBeenCalledTimes(1);
  respond([]);
  expect(await read("cloudflare", query)).toStrictEqual({
    zoneName: zone.name,
    zoneAccountId,
    status: null,
    nameservers: null,
  });
  for (const change of [
    { status: undefined },
    { status: "unknown" },
    { type: "partial" },
    { name_servers: undefined },
    { account: { id: "e".repeat(32) } },
  ]) {
    respond([{ ...row, ...change }]);
    await expect(read("cloudflare", query)).rejects.toThrow();
  }
});

it("requires the pause flag, status and assigned servers on the same full Cloudflare zone", async () => {
  const query = {
    ...scopedLookup,
    zoneNameservers: "withStatusAndPause",
  } as const;
  const row = {
    ...scopedZone,
    type: "full",
    paused: false,
    name_servers: advancedSet,
    original_name_servers: ["legacy.test"],
  };
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const respond = (result: unknown[]) =>
    request.mockResolvedValueOnce(Response.json({ success: true, result }));
  respond([row]);
  expect(await read("cloudflare", query)).toStrictEqual({
    ...scopedLookup,
    status: "active",
    paused: false,
    nameservers: advancedSet,
  });
  expect(request).toHaveBeenCalledTimes(1);
  respond([]);
  expect(await read("cloudflare", query)).toStrictEqual({
    ...scopedLookup,
    status: null,
    paused: null,
    nameservers: null,
  });
  for (const change of [
    { paused: undefined },
    { paused: "false" },
    { paused: null },
    { status: undefined },
    { type: "partial" },
    { name_servers: ["only.ns.cloudflare.com"] },
    { name: "other.test" },
    { account: { id: "e".repeat(32) } },
  ]) {
    respond([{ ...row, ...change }]);
    await expect(read("cloudflare", query)).rejects.toThrow();
  }
});

it("rejects mixed queries and unverifiable Cloudflare nameservers", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const input of [
    { zoneNameservers: true },
    { ...nsQuery, zonePause: true },
    { ...nsQuery, page: 1 },
    { ...nsQuery, zoneNameservers: false },
  ] as const)
    await expect(read("cloudflare", input as CloudInput)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  const row = { ...scopedZone, type: "full", name_servers: standardPair };
  for (const change of [
    { type: "partial" },
    { type: "secondary" },
    { type: undefined },
    { vanity_name_servers: ["ns.orchid.test"] },
    { account: { id: "e".repeat(32) } },
    { name: "rose.test" },
    { name_servers: undefined, original_name_servers: standardPair },
    { name_servers: null },
    { name_servers: [standardPair[0]] },
    { name_servers: [standardPair[0], standardPair[0]!.toUpperCase()] },
    { name_servers: [standardPair[0], "alpha.ns.cloudflare.com.private.test"] },
    { name_servers: [standardPair[0], "https://beta.ns.cloudflare.com"] },
    { name_servers: [...advancedSet.slice(0, 2), "blue.foundationdns.org"] },
    { name_servers: [...standardPair, advancedSet[0]] },
  ]) {
    request.mockResolvedValueOnce(
      Response.json({ success: true, result: [{ ...row, ...change }] }),
    );
    await expect(
      read("cloudflare", { ...nsQuery, zoneAccountId }),
    ).rejects.toThrow();
  }
  request.mockResolvedValueOnce(Response.json({ success: true, result: [] }));
  expect(await read("cloudflare", nsQuery)).toStrictEqual({
    zoneName: zone.name,
    nameservers: null,
  });
});

const pauseQuery = { zoneName: zone.name, zonePause: true } as const;
it.each([true, false, null])(
  "checks Cloudflare pause separately from zone status (%s)",
  async (paused) => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        success: true,
        result: paused === null ? [] : [{ ...scopedZone, paused }],
        result_info: {
          page: 1,
          count: paused === null ? 0 : 1,
          total_count: 91,
        },
      }),
    );
    vi.stubGlobal("fetch", request);
    expect(await read("cloudflare", pauseQuery)).toStrictEqual({
      zoneName: zone.name,
      paused,
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]).toMatchObject([
      "https://api.cloudflare.com/client/v4/zones?page=1&per_page=5&order=name&direction=asc&name=orchid.test",
      { method: "GET", redirect: "error", cache: "no-store" },
    ]);
  },
);

it("requires status and an explicit boolean on the same Cloudflare zone", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const input = { ...pauseQuery, zonePause: "withStatus" } as const;
  for (const paused of [true, false, null]) {
    request.mockResolvedValueOnce(
      Response.json({
        success: true,
        result:
          paused === null ? [] : [{ ...scopedZone, status: "active", paused }],
      }),
    );
    expect(await read("cloudflare", input)).toStrictEqual({
      zoneName: zone.name,
      status: paused === null ? null : "active",
      paused,
    });
  }
  for (const row of [
    { ...scopedZone, status: undefined, paused: true },
    { ...scopedZone, status: "unknown", paused: false },
    { ...scopedZone, status: "active" },
    { ...scopedZone, paused: "false" },
  ]) {
    request.mockResolvedValueOnce(
      Response.json({ success: true, result: [row] }),
    );
    await expect(read("cloudflare", input)).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
  }
  expect(request).toHaveBeenCalledTimes(7);
});

it("rejects ambiguous or unverified Cloudflare pause flags without inferring from active status", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const row = { ...scopedZone, paused: false };
  for (const input of [
    { zonePause: true },
    { ...pauseQuery, page: 1 },
    { ...pauseQuery, status: "active" },
    { ...pauseQuery, zoneCount: true },
    { ...pauseQuery, zonePause: false },
    { ...pauseQuery, zonePause: "withStatus", zoneNameservers: true },
    { ...pauseQuery, zonePause: "withStatus", page: 1 },
  ])
    await expect(read("cloudflare", input as CloudInput)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  const cases = [
    { result: [scopedZone] },
    { result: [{ ...row, paused: null }] },
    { result: [{ ...row, paused: "false" }] },
    { result: [{ ...row, paused: 0 }] },
    { result: [{ ...row, name: "other.test" }] },
    { result: [row, row] },
    { result: [{ ...row, account: { id: "a".repeat(32) } }] },
    { result: [{ ...row, account: undefined }] },
    { result_info: { total_pages: 2 } },
  ];
  for (const body of cases) {
    request.mockResolvedValueOnce(
      Response.json({ success: true, result: [row], ...body }),
    );
    await expect(
      read("cloudflare", { ...pauseQuery, zoneAccountId }),
    ).rejects.toThrow(/^Could not verify cloud reader results$/);
  }
  expect(request).toHaveBeenCalledTimes(cases.length);
});

it.each([true, false])(
  "binds the exact Cloudflare zone result to the requested account (match %s)",
  async (found) => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        success: true,
        result: found ? [scopedZone] : [],
        result_info: { page: 1, count: found ? 1 : 0, total_count: 91 },
      }),
    );
    vi.stubGlobal("fetch", request);
    expect(
      await read("cloudflare", {
        zoneName: "Orchid.Test",
        zoneAccountId: zoneAccountId.toUpperCase(),
      }),
    ).toStrictEqual({ ...scopedLookup, status: found ? "active" : null });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      "https://api.cloudflare.com/client/v4/zones?page=1&per_page=5&order=name&direction=asc&name=orchid.test&account.id=" +
        zoneAccountId,
      expect.objectContaining({ method: "GET", redirect: "error" }),
    );
  },
);

it.each([
  { result: [zone] },
  { result: [{ ...scopedZone, account: { id: "a".repeat(32) } }] },
  { result: [{ ...scopedZone, name: "sub.orchid.test" }] },
  { result: [{ ...scopedZone, status: undefined }] },
  { result: [scopedZone, scopedZone] },
  { result_info: { page: 2 } },
  { result_info: { count: 0 } },
  { result_info: { total_count: 0 } },
  { result_info: { total_pages: 2 } },
])("withholds unverified account-specific zones (case %#)", async (body) => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
    Response.json({ success: true, result: [scopedZone], ...body }),
  );
  vi.stubGlobal("fetch", request);
  await expect(read("cloudflare", scopedLookup)).rejects.toThrow(
    /^Could not verify cloud reader results$/,
  );
  expect(request).toHaveBeenCalledTimes(1);
});

it("never follows a continuation on an account-specific zone check", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
    Response.json(
      { success: true, result: [] },
      { headers: { Link: '<https://hidden.test/>; rel="next"' } },
    ),
  );
  vi.stubGlobal("fetch", request);
  await expect(read("cloudflare", scopedLookup)).rejects.toThrow(
    /^Could not verify cloud reader results$/,
  );
  expect(request).toHaveBeenCalledTimes(1);
});

it("requires a valid account ID with one zone and no extra filters", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const input of [
    { zoneAccountId },
    { ...accountSummary, zoneAccountId: undefined },
    { zoneAccountId, zoneCount: true },
    { ...scopedCount, zoneAccountId: zoneAccountId.slice(1) },
    { ...scopedCount, status: "paused" },
    { ...scopedCount, page: 2 },
    { ...scopedCount, zoneSummary: true },
    { ...accountSummary, zoneAccountId: zoneAccountId.slice(1) },
    { ...accountSummary, status: "pending" },
    { ...accountSummary, page: 2 },
    { ...accountSummary, zoneName: zone.name },
    { ...scopedLookup, page: 1 },
    { ...scopedLookup, status: "pending" },
    { ...scopedLookup, zoneCount: true },
    { ...scopedLookup, zoneAccountId: undefined },
    { ...scopedLookup, zoneAccountId: "g".repeat(32) },
    { ...scopedLookup, zoneAccountId: zoneAccountId.slice(1) },
    { ...scopedLookup, zoneAccountId: zoneAccountId + "&match=any" },
  ])
    await expect(read("cloudflare", input as CloudInput)).rejects.toThrow();
  const key = encodeCloudKey("cloudflare", {
    token: zoneAccountId.toUpperCase(),
  });
  await expect(
    cloudReader("cloudflare").endpoints.items.list({ key }, scopedLookup),
  ).rejects.toThrow();
  await expect(
    cloudReader("cloudflare").endpoints.items.list({ key }, accountSummary),
  ).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

it("checks one exact Cloudflare name and never widens an empty result", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        success: true,
        result: [{ ...zone, name: "ORCHID.test", id: "hidden" }],
        result_info: { page: 1, count: 1, total_count: 1 },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        success: true,
        result: [],
        result_info: { total_count: 0 },
      }),
    );
  vi.stubGlobal("fetch", request);
  const args = { zoneName: "Orchid.Test" };
  expect(await read("cloudflare", args)).toEqual({
    items: ["“orchid.test” · active"],
    more: false,
  });
  expect(request).toHaveBeenCalledTimes(1);
  expect(await read("cloudflare", args)).toEqual({ items: [], more: false });
  expect(request).toHaveBeenCalledTimes(2);
  for (const [url, init] of request.mock.calls) {
    expect(url).toBe(
      "https://api.cloudflare.com/client/v4/zones?page=1&per_page=5&order=name&direction=asc&name=orchid.test",
    );
    expect(init).toMatchObject({
      method: "GET",
      redirect: "error",
      cache: "no-store",
    });
  }
});

it.each([
  { result: [{ ...zone, name: "sub.orchid.test" }] },
  { result: [{ ...zone, status: undefined }] },
  { result: [{ ...zone, status: "unknown" }] },
  { result: [zone, { ...zone, status: "pending" }] },
  { result: [zone, zone] },
  { result: [scopedZone, scopedZone] },
  {
    result: [
      scopedZone,
      { ...scopedZone, name: "other.test", account: { id: "b".repeat(32) } },
    ],
  },
  { result: [zone], result_info: { total_count: 2 } },
  { result: [zone], result_info: { total_pages: 2 } },
  { result: [], result_info: { page: 2 } },
])(
  "withholds unverified or ambiguous exact Cloudflare results %j",
  async (body) => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ success: true, ...body }));
    vi.stubGlobal("fetch", request);
    await expect(read("cloudflare", { zoneName: zone.name })).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
    expect(request).toHaveBeenCalledTimes(1);
  },
);

it("rejects invalid, mixed and misplaced zone names before fetching", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const zoneName of [
    undefined,
    null,
    1,
    "",
    " orchid.test",
    "*.test",
    "127.0.0.1",
    "https://orchid.test",
    "contains:orchid.test",
    "orchid.test&status=pending",
    "orchid.test%26page=2",
    "x." + token.toUpperCase() + ".test",
  ])
    await expect(
      read("cloudflare", { zoneName } as CloudInput),
    ).rejects.toThrow();
  const exact = { zoneName: zone.name };
  await expect(read("cloudflare", { ...exact, page: 1 })).rejects.toThrow();
  await expect(
    read("cloudflare", { ...exact, status: "pending" }),
  ).rejects.toThrow();
  for (const [id] of fixtures) {
    if (id === "cloudflare") continue;
    const input = id === "higgsfield" ? { requestId } : {};
    await expect(read(id, { ...input, ...exact })).rejects.toThrow();
  }
  expect(request).not.toHaveBeenCalled();
});

it.each(["initializing", "pending", "active", "moved"] as const)(
  "requests only %s Cloudflare zones on page two",
  async (status) => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        success: true,
        result: [{ ...zone, status }],
        result_info: { page: 2, total_count: 90, total_pages: 2 },
      }),
    );
    vi.stubGlobal("fetch", request);
    expect(await read("cloudflare", { page: 2, status })).toEqual({
      items: [`“orchid.test” · ${status}`],
      more: false,
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      `https://api.cloudflare.com/client/v4/zones?page=2&per_page=5&order=name&direction=asc&status=${status}`,
      expect.objectContaining({
        method: "GET",
        redirect: "error",
        cache: "no-store",
      }),
    );
  },
);

it("keeps an empty Cloudflare status result without retrying unfiltered", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
    Response.json({
      success: true,
      result: [],
      result_info: { page: 1, total_count: 0 },
    }),
  );
  vi.stubGlobal("fetch", request);
  expect(await read("cloudflare", { status: "pending" })).toEqual({
    items: [],
    more: false,
  });
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    "https://api.cloudflare.com/client/v4/zones?page=1&per_page=5&order=name&direction=asc&status=pending",
  ]);
});

it.each([undefined, "active", "PENDING", "unknown"])(
  "withholds a pending Cloudflare page if a row has status %j",
  async (status) => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        success: true,
        result: [
          { ...zone, status: "pending" },
          { name: "other.test", status },
        ],
      }),
    );
    vi.stubGlobal("fetch", request);
    await expect(read("cloudflare", { status: "pending" })).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
    expect(request).toHaveBeenCalledTimes(1);
  },
);

it("rejects invalid and misplaced zone filters before fetching", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  for (const status of [
    undefined,
    null,
    "",
    "disabled",
    "pending&status=active",
    ["active"],
  ])
    await expect(
      read("cloudflare", { status } as CloudInput),
    ).rejects.toThrow();
  for (const [id] of fixtures) {
    if (id === "cloudflare") continue;
    const input = id === "higgsfield" ? { requestId } : {};
    await expect(read(id, { ...input, status: "pending" })).rejects.toThrow();
  }
  expect(request).not.toHaveBeenCalled();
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
  const first = requirePage(await read("cloudflare"));
  expect(first.more).toBe(true);
  expect(request).toHaveBeenCalledTimes(1);
  const second = requirePage(await read("cloudflare", { page: 2 }));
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
  [maxCloudPage, 0, { total_pages: 2 }, false],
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
    const result = requirePage(await read("cloudflare", { page }));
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

it("restricts page numbers, Supabase regions and status requests before fetching", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const projectRef = "a".repeat(20);
  for (const invalid of [
    null,
    undefined,
    "",
    "a".repeat(19),
    projectRef + "b",
    projectRef.toUpperCase(),
    projectRef + "?x",
  ]) {
    await expect(
      read("supabase", { projectRef: invalid } as CloudInput),
    ).rejects.toThrow();
  }
  for (const extra of [
    { page: 1 },
    { projectName: project.name },
    { region: project.region },
    { statuses: true },
    { summary: true },
    { projectStatus: "INACTIVE" },
  ] as const)
    await expect(read("supabase", { projectRef, ...extra })).rejects.toThrow();
  const key = encodeCloudKey("supabase", { token: projectRef });
  await expect(
    cloudReader("supabase").endpoints.items.list({ key }, { projectRef }),
  ).rejects.toThrow();
  for (const id of ["supabase", "cloudflare"] as const) {
    for (const page of [
      0,
      -1,
      1.5,
      maxCloudPage + 1,
      "2",
      "2&per_page=50",
      null,
    ])
      await expect(read(id, { page } as CloudInput)).rejects.toThrow();
    await expect(read(id, { page: 2, requestId })).rejects.toThrow();
  }
  for (const extra of [
    { projectStatus: undefined },
    { projectStatus: "inactive" },
    { projectStatus: "NEW" },
    { page: maxCloudPage + 1 },
    { region: "Mumbai" },
    { summary: true },
    { statuses: true },
    { projectName: project.name },
    { status: "active" },
  ])
    await expect(
      read("supabase", { projectStatus: "INACTIVE", ...extra } as CloudInput),
    ).rejects.toThrow();
  for (const statuses of [false, 1, "true", null])
    await expect(
      read("supabase", { statuses } as CloudInput),
    ).rejects.toThrow();
  for (const extra of [
    { page: 1 },
    { projectName: project.name },
    { statuses: true },
    { region: "Mumbai" },
    { summary: false },
    { summary: "true" },
  ])
    await expect(
      read("supabase", { summary: true, ...extra } as CloudInput),
    ).rejects.toThrow();
  for (const projectName of [
    undefined,
    null,
    "",
    " Orchid",
    "A/B",
    "मुंबई\u200b ऐप",
    "मुंबई\u202e API",
    "मुंबई sbp_example",
    "मुंबई " + token,
    token.toUpperCase(),
  ])
    await expect(
      read("supabase", { projectName } as CloudInput),
    ).rejects.toThrow();
  for (const extra of [
    { page: 1 },
    { statuses: true as const },
    { region: "Mumbai" },
  ])
    await expect(
      read("supabase", { projectName: project.name, ...extra }),
    ).rejects.toThrow();
  for (const region of [
    undefined,
    "",
    null,
    "Mumbai",
    "us-east-9",
    "us-east-1&limit=1",
  ])
    await expect(read("supabase", { region } as CloudInput)).rejects.toThrow();
  await expect(
    read("supabase", { region: project.region, status: "active" }),
  ).rejects.toThrow();
  for (const [id] of fixtures) {
    if (id === "supabase") continue;
    const input = id === "higgsfield" ? { requestId } : {};
    await expect(
      read(id, { ...input, region: project.region }),
    ).rejects.toThrow();
    await expect(read(id, { ...input, statuses: true })).rejects.toThrow();
    await expect(read(id, { ...input, summary: true })).rejects.toThrow();
    await expect(
      read(id, { ...input, projectStatus: "INACTIVE" }),
    ).rejects.toThrow();
    await expect(
      read(id, { ...input, projectName: project.name }),
    ).rejects.toThrow();
    await expect(read(id, { ...input, projectRef })).rejects.toThrow();
    if (id !== "cloudflare")
      await expect(read(id, { ...input, page: 2 })).rejects.toThrow();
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

it.each(fixtures)(
  "discards %s error bodies and returns only safe HTTP guidance without retries",
  async (id) => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    vi.stubGlobal("fetch", fetch);
    for (const [status, expected] of [
      [401, { failure: "unauthorized" }],
      [403, { failure: "forbidden" }],
      [429, { failure: "rate_limited", retryMinutes: 2 }],
      [503, { failure: "unavailable", retryMinutes: 2 }],
    ] as const) {
      const cancel = vi.fn();
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(token));
        },
        cancel,
      });
      fetch.mockResolvedValueOnce(
        new Response(body, {
          status,
          headers: { "Retry-After": "61", "WWW-Authenticate": token },
        }),
      );
      expect(await read(id)).toStrictEqual(expected);
      expect(cancel).toHaveBeenCalledTimes(1);
    }
    expect(fetch).toHaveBeenCalledTimes(4);
  },
);

it.each([
  [undefined, undefined],
  ["0", undefined],
  ["1", 1],
  ["60", 1],
  ["86400", 1440],
  ["86401", undefined],
  ["-1", undefined],
  ["1.5", undefined],
  ["15, 30", undefined],
  ["Sat, 13 Jun 2026 10:01:01 GMT", 2],
  ["Sat, 13 Jun 2026 09:59:59 GMT", undefined],
  ["Sun, 13 Jun 2026 10:01:01 GMT", undefined],
  [token, undefined],
] as const)(
  "bounds the Retry-After hint %j without exposing raw headers",
  async (value, minutes) => {
    const clock = vi
      .spyOn(Date, "now")
      .mockReturnValue(Date.UTC(2026, 5, 13, 10));
    try {
      const headers = value ? { "Retry-After": value } : undefined;
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(new Response(null, { status: 429, headers }));
      vi.stubGlobal("fetch", fetch);
      expect(await read("cloudflare")).toStrictEqual({
        failure: "rate_limited",
        ...(minutes && { retryMinutes: minutes }),
      });
      expect(fetch).toHaveBeenCalledTimes(1);
    } finally {
      clock.mockRestore();
    }
  },
);

it("limits implicit Higgsfield expiry warnings to verified completed jobs within 24 hours or past due", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const clock = vi
    .spyOn(Date, "now")
    .mockReturnValue(Date.parse("2026-03-07T12:00:00Z"));
  try {
    for (const [status, expires_at, warning] of [
      ["completed", "2026-03-08T08:00:00-04:00", "2026-03-08T12:00:00.000Z"],
      ["completed", "2026-03-08T12:00:00.001Z", null],
      ["completed", "2026-03-07T12:00:00Z", "2026-03-07T12:00:00.000Z"],
      ["completed", "2026-03-07T11:59:59Z", "2026-03-07T11:59:59.000Z"],
      ["completed", "2026-02-29T12:00:00Z", null],
      ["completed", "2026-03-07T12:00:00", null],
      ["completed", "https://private.test/media", null],
      ["completed", null, null],
      ["queued", "2026-03-07T14:00:00Z", null],
      ["in_progress", "2026-03-07T14:00:00Z", null],
      ["failed", "2026-03-07T14:00:00Z", null],
      ["canceled", "2026-03-07T14:00:00Z", null],
      ["nsfw", "2026-03-07T14:00:00Z", null],
    ] as const) {
      request.mockResolvedValueOnce(
        Response.json({ ...job, status, expires_at }),
      );
      expect(await read("higgsfield")).toStrictEqual({
        items: [status],
        more: false,
        ...(warning ? { higgsfieldExpiresAt: warning } : {}),
      });
    }
  } finally {
    clock.mockRestore();
  }
});

it("keeps distant Higgsfield expiry metadata exclusive to explicit requests", async () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const input = { requestId, higgsfieldExpiry: true } as const;
  const expires_at = "2098-12-31T23:45:12-05:00";
  const data = { ...job, expires_at, error: "hidden" };
  const page = { items: ["completed"], more: false };
  const respond = (changes: object) =>
    request.mockResolvedValueOnce(Response.json({ ...data, ...changes }));
  respond({});
  expect(await read("higgsfield")).toStrictEqual(page);
  respond({});
  expect(await read("higgsfield", input)).toStrictEqual({
    ...page,
    higgsfieldExpiresAt: "2099-01-01T04:45:12.000Z",
  });
  for (const status of ["queued", "in_progress"]) {
    respond({ status });
    expect(await read("higgsfield", input)).toStrictEqual({
      items: [status],
      more: false,
      higgsfieldExpiresAt: null,
    });
  }
  for (const value of [null, undefined]) {
    respond({ expires_at: value });
    expect(await read("higgsfield", input)).toStrictEqual({
      ...page,
      higgsfieldExpiresAt: null,
    });
  }
  for (const invalid of [
    { request_id: "a".repeat(8) + requestId.slice(8) },
    { expires_at: "2099-02-29T12:00:00Z" },
    { expires_at: "2099-01-01T04:45:12" },
    { expires_at: "https://private.test/media" },
    { expires_at: 123 },
  ]) {
    respond(invalid);
    await expect(read("higgsfield", input)).rejects.toThrow(
      /^Could not verify cloud reader results$/,
    );
  }
  expect(request).toHaveBeenCalledTimes(11);
  for (const call of request.mock.calls)
    expect(call).toMatchObject([
      "https://api.higgsfield.ai/requests/" + requestId + "/status",
      { method: "GET", redirect: "error", cache: "no-store" },
    ]);
});

it("never accepts HTTP guidance from a successful provider body", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      Response.json(
        { ...job, failure: "rate_limited", retryMinutes: 2 },
        { headers: { "Retry-After": "120" } },
      ),
    );
  vi.stubGlobal("fetch", fetch);
  expect(await read("higgsfield")).toStrictEqual({
    items: ["completed"],
    more: false,
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it.each([400, 404, 500, 502])(
  "never retries or exposes an unclassified provider error (%s)",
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
