import { providerFetch } from "@/server/scale/scope";
import { createHash } from "node:crypto";
import type { KeyBuilderContext } from "corsair/core";
import { z } from "zod";
import {
  cloudflareStatuses,
  incidentStatuses,
  matchesSupabaseStatus,
  maxCloudPage,
  neonRegions,
  pagerDutyStatuses,
  pagerDutyUrgencies,
  sentryRegions,
  supabaseFailureFilter,
  supabaseIssueFilter,
  supabaseProjectStates,
  supabaseRegions,
  validCloudflareAccountId,
  validCloudflareZoneName,
  validNeonSearch,
  supabaseNameKey,
  validSupabaseProjectName,
  validSupabaseProjectRef,
  validStripeProductId,
  type CloudFailure,
  type CloudInput,
  type CloudPage,
  type CloudPlugin,
} from "@/lib/cloud-request";
import { label } from "../agent/reader-label";
import { parseRetryAfter } from "../rate-limit";
import { decodeCloudKey } from "./cloud-key";
import { readPage } from "./reader-page";

const sentryOrigins = {
  US: "https://us.sentry.io",
  EU: "https://de.sentry.io",
};
const request = z.strictObject({
  requestId: z.guid(),
  higgsfieldExpiry: z.literal(true).exactOptional(),
});
// Cloudflare's fetch size and Supabase's local offsets must match the display limit.
const pageSize = 5;
const pageNumber = z.int().positive().max(maxCloudPage).default(1);
const zoneStatus = z.enum(cloudflareStatuses);
const exactZoneName = z.string().refine(validCloudflareZoneName).toLowerCase();
const accountId = z.string().refine(validCloudflareAccountId).toLowerCase();
export const cloudflareAccountZone = z.strictObject({
  zoneName: exactZoneName,
  zoneAccountId: accountId,
  status: zoneStatus.nullable(),
});
// Only Cloudflare-branded sets. A list of arbitrary hostnames or the
// registrar's previous servers cannot establish the current assignment.
const assignedServers = z
  .array(exactZoneName)
  .min(2)
  .max(3)
  .refine((hosts) => {
    if (hosts.length === 2)
      return (
        hosts[0] !== hosts[1] &&
        hosts.every((host) => /^[a-z]+\.ns\.cloudflare\.com$/.test(host))
      );
    return (
      hosts.every((host) =>
        /^[a-z]+\.foundationdns\.(com|net|org)$/.test(host),
      ) && new Set(hosts.map((host) => host.split(".").pop())).size === 3
    );
  });
const assignedZone = z.object({
  type: z.literal("full"),
  vanity_name_servers: z.array(z.never()).nullish(),
  name_servers: assignedServers,
});
export const cloudflareNameservers = z.strictObject({
  zoneName: exactZoneName,
  zoneAccountId: accountId.exactOptional(),
  nameservers: assignedServers.nullable(),
});
export const cloudflareNameserversWithStatus = cloudflareNameservers
  .extend({ status: zoneStatus.nullable() })
  .refine(
    ({ status, nameservers }) => (status === null) === (nameservers === null),
  );
export const cloudflareZoneSetup = cloudflareNameserversWithStatus
  .safeExtend({ paused: z.boolean().nullable() })
  .refine(({ status, paused }) => (status === null) === (paused === null));
export const cloudflareZonePause = z.strictObject({
  zoneName: exactZoneName,
  zoneAccountId: accountId.exactOptional(),
  paused: z.boolean().nullable(),
});
export const cloudflareZonePauseWithStatus = cloudflareZonePause
  .extend({ status: zoneStatus.nullable() })
  .refine(({ status, paused }) => (status === null) === (paused === null));
const anchorDigest = z.string().regex(/^[a-f0-9]{64}$/);
const pageAnchor = anchorDigest.exactOptional();
const sentryRequest = z.strictObject({
  sentryRegion: z.enum(sentryRegions).exactOptional(),
  sentryAnchor: pageAnchor,
});
const zoneRequest = z.union([
  z.strictObject({
    zonePauseList: z.literal(true),
    zonePauseAnchor: pageAnchor,
    zoneAccountId: accountId.exactOptional(),
  }),
  z.strictObject({
    zonePauseCount: z.literal(true),
    zoneAccountId: accountId.exactOptional(),
  }),
  z.strictObject({
    zoneSummary: z.literal(true),
    zoneAccountId: accountId.exactOptional(),
  }),
  z.strictObject({ page: pageNumber, status: zoneStatus.exactOptional() }),
  z.strictObject({
    zoneCount: z.literal(true),
    zoneAccountId: accountId,
    status: zoneStatus,
  }),
  z.strictObject({
    zoneCount: z.literal(true),
    status: zoneStatus.exactOptional(),
  }),
  z.strictObject({
    zoneName: exactZoneName,
    zoneAccountId: accountId.exactOptional(),
    zoneNameservers: z.literal([true, "withStatus", "withStatusAndPause"]),
  }),
  z.strictObject({
    zoneName: exactZoneName,
    zoneAccountId: accountId.exactOptional(),
    zonePause: z.literal([true, "withStatus"]).exactOptional(),
  }),
]);
const specificRegion = z.enum(supabaseRegions);
const projectRegion = specificRegion.exactOptional();
const supabaseRef = z.string().refine(validSupabaseProjectRef);
export const supabaseProjectStatus = z.enum(supabaseProjectStates);
const statusFilter = z.union([
  supabaseProjectStatus,
  z.literal(supabaseIssueFilter),
  z.literal(supabaseFailureFilter),
]);
export const supabaseProjectByRef = z.strictObject({
  projectRef: supabaseRef,
  project: z
    .strictObject({ region: specificRegion, status: supabaseProjectStatus })
    .nullable(),
});
const projectRequest = z.union([
  z.strictObject({ projectRef: supabaseRef }),
  z.strictObject({
    projectStatus: statusFilter,
    region: projectRegion,
    page: pageNumber,
  }),
  z.strictObject({
    supabaseAnchor: anchorDigest,
    projectStatus: statusFilter.exactOptional(),
    region: projectRegion,
  }),
  z.strictObject({
    supabaseCount: z.literal(true),
    projectStatus: statusFilter.exactOptional(),
    region: projectRegion,
  }),
  z.strictObject({
    supabaseRegionCounts: z.literal(true),
    projectStatus: statusFilter.exactOptional(),
  }),
  z.strictObject({ summary: z.literal(true), region: projectRegion }),
  z.strictObject({
    page: pageNumber,
    region: projectRegion,
    statuses: z.literal(true).optional(),
  }),
  z.strictObject({
    projectName: z.string().refine(validSupabaseProjectName),
    region: projectRegion,
  }),
]);
const neonSearch = z.string().refine(validNeonSearch).exactOptional();
const neonRegion = z.enum(neonRegions);
// Neon v2 ProjectListItem.pg_version is the server major version.
export const neonPgVersion = z.int().min(14).max(19);
const neonRequest = z.union([
  z.strictObject({
    neonCount: z.literal(true),
    neonMajor: neonPgVersion,
    neonRegion: neonRegion.exactOptional(),
  }),
  z.strictObject({ neonCount: z.literal(true), neonRegion }),
  z.strictObject({ neonVersionCounts: z.literal(true), neonRegion }),
  z.strictObject({ neonVersionCounts: z.literal(true), search: neonSearch }),
  z.strictObject({ neonVersions: z.literal(true), neonAnchor: pageAnchor }),
  z.strictObject({ neonCount: z.literal(true), search: neonSearch }),
  z.strictObject({ neonRegionCounts: z.literal(true), search: neonSearch }),
  z.strictObject({
    search: neonSearch,
    neonAnchor: pageAnchor,
  }),
]);
const boundary = z.iso.datetime({ precision: 3 });
const noteWindow = z
  .strictObject({ start: boundary, end: boundary })
  .refine(({ start, end }) => {
    const duration = Date.parse(end) - Date.parse(start);
    return duration > 0 && duration <= 26 * 3600_000;
  });
const granolaRequest = z.strictObject({
  granolaAnchor: pageAnchor,
  granolaWindow: noteWindow.exactOptional(),
});
const createdAt = z.iso.datetime({ offset: true }).regex(/T\d\d:\d\d:\d\d/);
const incidentNumber = z.int().positive();
const incidentRequest = z.union([
  z.strictObject({ incidentNumber }),
  z.strictObject({
    incidentStatus: z
      .enum([...pagerDutyStatuses, "open"] as const)
      .exactOptional(),
    incidentUrgency: z.enum(pagerDutyUrgencies).exactOptional(),
    incidentAnchor: pageAnchor,
  }),
]);
const noErrors = z.object({
  error: z.never().optional(),
  errors: z.array(z.never()).optional(),
});
const name = z.string().trim().min(1).max(1024);
const region = z.string().regex(/^[a-z0-9-]{1,64}$/);
const named = z.object({ name });
const project = named.extend({ region });
const projectWithStatus = project.extend({ status: supabaseProjectStatus });
// Validate references across the full response before filtering. Names may repeat.
function distinctProjects(rows: { ref: string }[]) {
  return new Set(rows.map((row) => row.ref)).size === rows.length;
}
const projects = z
  .array(project.extend({ ref: supabaseRef }))
  .refine(distinctProjects);
const projectsWithStatus = z
  .array(projectWithStatus.extend({ ref: supabaseRef }))
  .refine(distinctProjects);
const verifiedProjects = z
  .array(projectWithStatus.extend({ ref: supabaseRef, region: specificRegion }))
  .refine(distinctProjects);
// Even a minimal valid project takes over 64 bytes in the 128 KiB body.
const projectTotal = z.int().min(0).max(2048);
function matchesTotal({
  counts,
  total,
}: {
  counts: Record<string, number>;
  total: number;
}) {
  return Object.values(counts).reduce((sum, count) => sum + count, 0) === total;
}
export const supabaseStatusSummary = z
  .strictObject({
    total: projectTotal,
    region: specificRegion.nullable(),
    counts: z.partialRecord(supabaseProjectStatus, z.int().positive()),
  })
  .refine(matchesTotal);
export const supabaseProjectCount = z
  .strictObject({
    total: projectTotal,
    projectStatus: statusFilter.nullable(),
    region: specificRegion.nullable(),
    supabaseAnchor: pageAnchor,
  })
  .refine(({ total, supabaseAnchor }) => Boolean(supabaseAnchor) === (total > 0));
export const supabaseRegionCounts = z
  .strictObject({
    total: projectTotal,
    projectStatus: statusFilter.nullable(),
    counts: z.partialRecord(specificRegion, z.int().positive()),
  })
  .refine(matchesTotal);
type SupabaseStatusSummary = z.infer<typeof supabaseStatusSummary>;

// Trimming a provider name could turn a different project into an exact match.
const exactProjects = z.array(
  projectWithStatus.extend({
    name: z
      .string()
      .min(1)
      .max(1024)
      .refine((n) => n === n.trim()),
  }),
);
const neon = z.object({
  projects: z
    .array(
      z.object({
        // Keep the full name for comparison before formatting the label.
        name: z
          .string()
          .max(1024)
          .refine((n) => n.trim().length > 0),
        region_id: region,
        org_id: z.string().optional(),
        id: z
          .string()
          .regex(/^[a-z0-9][a-z0-9_-]{0,127}$/i)
          .optional(),
      }),
    )
    .max(2 * pageSize + 1),
  unavailable_project_ids: z.array(z.never()).optional(),
  pagination: z.object({ cursor: z.string().min(1).nullish() }).optional(),
});
const neonCountLimit = 25;
const countedNeon = neon.extend({
  projects: z.array(neon.shape.projects.element.required()).max(neonCountLimit),
  unavailable: z.array(z.never()).optional(),
});
const versionedNeon = countedNeon.extend({
  projects: z
    .array(
      countedNeon.shape.projects.element.extend({ pg_version: neonPgVersion }),
    )
    .max(neonCountLimit),
});
export const neonProjectCount = z
  .strictObject({
    total: z
      .int()
      .min(0)
      .max(2 * neonCountLimit),
    atLeast: z.boolean(),
    secondPage: z.literal(true).exactOptional(),
  })
  .refine(({ total, atLeast, secondPage }) =>
    secondPage
      ? total >= neonCountLimit && atLeast === (total === 2 * neonCountLimit)
      : total <= neonCountLimit && atLeast === (total === neonCountLimit),
  );
// Bind a count to the original filter without returning project labels.
export function neonSearchDigest(search: string) {
  return createHash("sha256").update(search).digest("hex");
}
export const neonMatchCount = neonProjectCount.safeExtend({
  searchDigest: z.string().regex(/^[a-f0-9]{64}$/),
});
export const neonSingleVersionCount = neonProjectCount
  .safeExtend({
    neonMajor: neonPgVersion,
    neonRegion: neonRegion.exactOptional(),
    matches: z.int().nonnegative(),
  })
  .refine(({ matches, total }) => matches <= total);
export const neonSingleRegionCount = neonProjectCount
  .safeExtend({ neonRegion, matches: z.int().nonnegative() })
  .refine(({ matches, total }) => matches <= total);
export const neonRegionCounts = neonProjectCount
  .safeExtend({
    counts: z.partialRecord(neonRegion, z.int().positive()),
  })
  .refine(
    ({ counts, total }) =>
      Object.values(counts).reduce((sum, count) => sum + count, 0) === total,
  );
type NeonRegionCounts = z.infer<typeof neonRegionCounts>;
// Keep even an empty version report distinct from a regional breakdown.
const majorKey = z
  .string()
  .regex(/^\d{2}$/)
  .refine((key) => neonPgVersion.safeParse(Number(key)).success);
export const neonVersionCounts = neonProjectCount
  .safeExtend({ versionCounts: z.record(majorKey, z.int().positive()) })
  .refine(({ versionCounts, total }) =>
    matchesTotal({ counts: versionCounts, total }),
  );
export const neonRegionalVersionCounts = neonSingleRegionCount
  .safeExtend({ versionCounts: neonVersionCounts.shape.versionCounts })
  .refine(({ versionCounts, matches }) =>
    matchesTotal({ counts: versionCounts, total: matches }),
  );
export const neonMatchVersionCounts = neonVersionCounts.safeExtend({
  searchDigest: neonMatchCount.shape.searchDigest,
});
export const neonMatchRegionCounts = neonRegionCounts.safeExtend({
  searchDigest: neonMatchCount.shape.searchDigest,
});
const zoneAccount = z.object({ id: accountId });
const zone = z.object({
  account: z.unknown().optional(),
  name: z
    .string()
    .max(253)
    .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/i),
  status: zoneStatus.optional(),
});
const zones = z.object({
  success: z.literal(true),
  result: z.array(zone).max(pageSize),
  result_info: z
    .object({
      page: z.int().positive().optional(),
      per_page: z.literal(pageSize).optional(),
      count: z.int().nonnegative().optional(),
      total_pages: z.int().nonnegative().optional(),
      total_count: z.int().nonnegative().optional(),
    })
    .optional(),
});
const accountZones = zones.extend({
  result: z
    .array(
      zone.extend({
        account: zoneAccount,
        paused: z.unknown().optional(),
        type: z.unknown().optional(),
        name_servers: z.unknown().optional(),
        vanity_name_servers: z.unknown().optional(),
      }),
    )
    .max(pageSize),
});
const countLimit = 50;
const countedZones = zones
  .extend({
    result: z
      .array(
        zone.extend({
          id: z
            .string()
            .regex(/^[a-f0-9]{32}$/i)
            .toLowerCase(),
          status: zoneStatus,
          paused: z.unknown().optional(),
        }),
      )
      .max(countLimit),
    result_info: zones.shape.result_info.unwrap().extend({
      page: z.literal(1),
      per_page: z.literal(countLimit),
      count: z.int().nonnegative(),
    }),
  })
  .refine(
    ({ result }) => new Set(result.map((row) => row.id)).size === result.length,
  );
const zoneCoverage = z.strictObject({
  zoneAccountId: accountId.exactOptional(),
  checked: z.int().min(0).max(countLimit),
  partial: z.boolean(),
});
export const cloudflareZonePauseCount = zoneCoverage
  .extend({ paused: z.int().nonnegative() })
  .refine(
    ({ checked, partial, paused }) =>
      (!partial || checked === countLimit) && paused <= checked,
  );
export const cloudflareZonePauseList = cloudflareZonePauseCount
  .safeExtend({
    names: z.array(exactZoneName).max(pageSize),
    offset: z.literal(pageSize).exactOptional(),
    zonePauseAnchor: pageAnchor,
  })
  .refine(
    ({ names, paused, offset = 0, zonePauseAnchor }) =>
      paused > pageSize === !!zonePauseAnchor &&
      (!offset || paused > offset) &&
      names.length === Math.min(paused - offset, pageSize) &&
      new Set(names).size === names.length,
  );
export const cloudflareZoneSummary = zoneCoverage
  .extend({ counts: z.record(zoneStatus, z.int().nonnegative()) })
  .refine(
    ({ checked, partial, counts }) =>
      (!partial || checked === countLimit) &&
      Object.values(counts).reduce((sum, value) => sum + value, 0) === checked,
  );
export const cloudflareZoneCount = z
  .strictObject({
    zoneAccountId: accountId.exactOptional(),
    total: z.int().nonnegative(),
    status: zoneStatus.nullable(),
    atLeast: z.boolean(),
  })
  .refine(
    ({ total, status, atLeast, zoneAccountId }) =>
      (!zoneAccountId || status !== null) &&
      (!atLeast || total === countLimit) &&
      (!status || total <= countLimit),
  );
export const higgsfieldStatus = z.enum([
  "queued",
  "in_progress",
  "completed",
  "failed",
  "nsfw",
  "canceled",
]);
const generation = z.object({
  request_id: z.guid(),
  status: higgsfieldStatus,
  expires_at: z.unknown().optional(),
});
export const higgsfieldExpiryPage = z
  .strictObject({
    items: z.tuple([higgsfieldStatus]),
    more: z.literal(false),
    higgsfieldExpiresAt: z.iso.datetime({ precision: 3 }).nullable(),
  })
  .refine(
    ({ items: [state], higgsfieldExpiresAt }) =>
      higgsfieldExpiresAt === null ||
      (state !== "queued" && state !== "in_progress"),
  );
// Use elapsed hours even across a local daylight-saving transition.
export const higgsfieldWarningPage = higgsfieldExpiryPage.refine(
  ({ items: [state], higgsfieldExpiresAt }) =>
    state === "completed" &&
    higgsfieldExpiresAt !== null &&
    Date.parse(higgsfieldExpiresAt) <= Date.now() + 24 * 60 * 60 * 1000,
);
const incident = z.object({
  incident_number: incidentNumber,
  status: z.enum(pagerDutyStatuses),
});
const singleIncident = z.object({ incident });
const incidents = z.object({
  offset: z.literal(0).optional(),
  limit: z.int().positive().optional(),
  incidents: z
    .array(incident.extend({ urgency: z.unknown().optional() }))
    .max(2 * pageSize),
  more: z.boolean(),
});
const stripeId = z.string().refine(validStripeProductId);
const stripeRequest = z.union([
  z.strictObject({ stripeProductId: stripeId }),
  z.strictObject({ stripeAnchor: pageAnchor }),
]);
const product = z.object({
  object: z.literal("product"),
  id: stripeId,
  active: z.boolean(),
  livemode: z.boolean(),
  deleted: z.literal(false).optional(),
});
export const stripeProductStatus = z.strictObject({
  stripeProductId: stripeId,
  active: z.boolean(),
  livemode: z.boolean(),
});
const products = z.object({
  object: z.literal("list"),
  data: z
    .array(
      named.extend({
        object: z.literal("product"),
        active: z.literal(true),
        deleted: z.literal(false).optional(),
        id: z.string().min(1).max(255).optional(),
        livemode: z.boolean().optional(),
      }),
    )
    .max(2 * pageSize + 1),
  has_more: z.boolean(),
});
// Include room for both query edges and one more match beyond the page.
const notePadding = 3;
const granolaNotes = z.object({
  notes: z
    .array(
      z.object({
        id: z.string().regex(/^not_[a-z0-9]{14}$/i),
        object: z.literal("note"),
        // Keep the raw title for dated comparisons. Validate before display.
        title: z.string().nullable(),
        // Only dated requests require a timestamp.
        created_at: z.unknown().optional(),
        // A workspace-wide key can include deleted notes. Withhold the page.
        deleted_at: z.null(),
      }),
    )
    .max(pageSize * 2 + notePadding),
  hasMore: z.boolean(),
  cursor: z.string().trim().min(1).nullable(),
});

function page(items: string[], more = false): CloudPage {
  return {
    items: items.slice(0, pageSize),
    more: more || items.length > pageSize,
  };
}

// Each page reads the whole list again. Keep page boundaries stable when
// Supabase reorders the same projects and keep refs out of the rendered rows.
function projectPage<T extends { ref: string }>(
  visible: T[],
  requested: number,
  render: (row: T) => string,
) {
  const start = (requested - 1) * pageSize;
  visible.sort((a, b) => (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0));
  return page(
    visible.slice(start, start + pageSize).map(render),
    visible.length > start + pageSize,
  );
}

function hasMoreZones(
  requested: number,
  { result, result_info: info }: z.infer<typeof zones | typeof countedZones>,
  filtered: boolean,
) {
  const count = result.length;
  if (
    (info?.page ?? 1) !== requested ||
    (info?.count !== undefined && info.count !== count)
  )
    throw Error("Unexpected zone page");

  const total = info?.total_count;
  const pages = info?.total_pages;
  const size = info?.per_page ?? pageSize;
  const offset = (requested - 1) * size;
  if (!filtered && total !== undefined) {
    const expected = Math.max(0, Math.min(size, total - offset));
    if (
      count !== expected ||
      (pages !== undefined &&
        pages !== Math.ceil(total / size) &&
        !(total === 0 && pages === 1))
    )
      throw Error("Inconsistent zone totals");
    return total > offset + count;
  }
  // Cloudflare documents total_count without search parameters. It only
  // bounds a filtered set, even when the whole account has many zones.
  if (
    total !== undefined &&
    ((count > 0 && offset + count > total) ||
      (pages !== undefined && pages > Math.max(1, Math.ceil(total / size))))
  )
    throw Error("Inconsistent filtered zone totals");
  if (pages === undefined)
    return count === size && (total === undefined || offset + count < total);
  if (
    (requested < pages && count !== size) ||
    (requested > pages && count !== 0) ||
    (requested === pages && requested > 1 && count === 0)
  )
    throw Error("Inconsistent zone page count");
  return requested < pages;
}

// Only the actual HTTP response can supply recovery guidance. Keep the body,
// raw headers and any thrown SDK error out of the Corsair result.
class CloudHttpError extends Error {
  constructor(readonly result: CloudFailure) {
    super();
  }
}

function rejectResponse({ status, headers, body }: Response): never {
  void body?.cancel().catch(() => undefined);
  if (status === 401) throw new CloudHttpError({ failure: "unauthorized" });
  if (status === 403) throw new CloudHttpError({ failure: "forbidden" });
  if (status !== 429 && status !== 503) throw Error("Unexpected HTTP status");

  const wait = parseRetryAfter(headers.get("retry-after")) ?? 0;
  throw new CloudHttpError({
    failure: status === 429 ? "rate_limited" : "unavailable",
    ...(wait > 0 &&
      wait <= 86_400_000 && {
        retryMinutes: Math.ceil(wait / 60_000),
      }),
  });
}

async function readCloud(id: CloudPlugin, key: string, input: CloudInput) {
  const { token, orgId } = decodeCloudKey(id, key);
  // A continuation shares the original read deadline.
  const signal = AbortSignal.timeout(6000);
  const get = async (url: string) => {
    signal.throwIfAborted();
    const response = await providerFetch(url, {
      method: "GET",
      headers: {
        Authorization:
          (id === "pagerduty"
            ? "Token token="
            : id === "higgsfield"
              ? "Key "
              : "Bearer ") + token,
        Accept:
          id === "pagerduty"
            ? "application/vnd.pagerduty+json;version=2"
            : "application/json",
      },
      cache: "no-store",
      redirect: "error",
      signal,
    });
    if (response.status !== 200) rejectResponse(response);
    const data = await readPage(response);
    // A failed Higgsfield job can include its own error. Never return that text.
    if (id !== "higgsfield" && !Array.isArray(data)) noErrors.parse(data);
    return { data, next: response.headers.get("link") };
  };
  const display = (value: string, detail?: string) => {
    if (value.includes(token) || detail?.includes(token))
      throw Error("Invalid label");
    return label(value, false) + (detail ? " · " + detail : "");
  };
  switch (id) {
    case "supabase": {
      const {
        page: requested = 1,
        statuses,
        summary,
        supabaseRegionCounts: byRegion,
        supabaseCount,
        supabaseAnchor,
        region: selected,
        projectName,
        projectRef,
        projectStatus,
      }: CloudInput = projectRequest.parse(input);
      const term = projectName && supabaseNameKey(projectName);
      if ((projectRef ?? term)?.includes(token.toLowerCase()))
        throw Error("Invalid project");
      const { data, next } = await get("https://api.supabase.com/v1/projects");
      if (next !== null) throw Error("Incomplete project list");
      const matches = (p: { region: string }) =>
        selected === undefined || p.region === selected;
      const displayStatus = (p: z.infer<typeof projectWithStatus>) =>
        display(p.name, p.region + " · " + p.status);
      if (
        summary ||
        byRegion ||
        supabaseCount ||
        supabaseAnchor ||
        projectStatus ||
        projectRef
      ) {
        const rows = verifiedProjects.parse(data);
        if (projectRef) {
          // Keep the ref out of the URL and reuse the token's Projects Read grant.
          const match = rows.find((row) => row.ref === projectRef);
          return supabaseProjectByRef.parse({
            projectRef,
            project: match
              ? { region: match.region, status: match.status }
              : null,
          });
        }
        const visible = rows.filter(
          (row) =>
            matches(row) &&
            (!projectStatus ||
              matchesSupabaseStatus(row.status, projectStatus)),
        );
        if (supabaseCount || supabaseAnchor) {
          // Bind the entire match set, including projects beyond page one.
          // A replacement can leave the total unchanged. Order is immaterial.
          const scope = {
            projectStatus: projectStatus ?? null,
            region: selected ?? null,
          };
          const anchor = createHash("sha256")
            .update(
              JSON.stringify([scope, visible.map((row) => row.ref).sort()]),
            )
            .digest("hex");
          if (supabaseCount)
            return supabaseProjectCount.parse({
              total: visible.length,
              ...scope,
              ...(visible.length && { supabaseAnchor: anchor }),
            });
          if (!visible.length || anchor !== supabaseAnchor)
            throw Error("Supabase matches changed");
          return {
            ...projectPage(
              visible,
              1,
              projectStatus ? displayStatus : (p) => display(p.name, p.region),
            ),
            supabaseAnchor,
          };
        }
        if (byRegion) {
          const counts: z.infer<typeof supabaseRegionCounts>["counts"] = {};
          for (const { region } of visible)
            counts[region] = (counts[region] ?? 0) + 1;
          return supabaseRegionCounts.parse({
            total: visible.length,
            projectStatus: projectStatus ?? null,
            counts,
          });
        }
        if (projectStatus)
          return projectPage(visible, requested, displayStatus);
        const counts: SupabaseStatusSummary["counts"] = {};
        for (const { status } of visible)
          counts[status] = (counts[status] ?? 0) + 1;
        return supabaseStatusSummary.parse({
          total: visible.length,
          region: selected ?? null,
          counts,
        });
      }
      if (term) {
        // Names may repeat across organizations, even within one region.
        const found = exactProjects
          .parse(data)
          .filter(
            (p) =>
              matches(p) &&
              validSupabaseProjectName(p.name) &&
              supabaseNameKey(p.name) === term,
          );
        if (found.length > 1) return { failure: "ambiguous_project" } as const;
        const [p] = found;
        return page(p ? [displayStatus(p)] : []);
      }
      if (statuses)
        return projectPage(
          projectsWithStatus.parse(data).filter(matches),
          requested,
          displayStatus,
        );
      return projectPage(projects.parse(data).filter(matches), requested, (p) =>
        display(p.name, p.region),
      );
    }
    case "neon": {
      if (!orgId) throw Error("Missing organization");
      const {
        search,
        neonAnchor,
        neonVersions,
        neonCount,
        neonRegion: targetRegion,
        neonMajor,
        neonVersionCounts: countByVersion,
        neonRegionCounts: countByRegion,
      }: CloudInput = neonRequest.parse(input);
      const term = search?.toLowerCase();
      if (term?.includes(token.toLowerCase())) throw Error("Invalid search");
      const offset = neonAnchor ? pageSize : 0;
      const counting = neonCount ?? countByRegion ?? countByVersion;
      const limit = counting ? neonCountLimit : offset + pageSize + 1;
      const url =
        `https://console.neon.tech/api/v2/projects?limit=${limit}&org_id=` +
        encodeURIComponent(orgId) +
        (search ? "&search=" + encodeURIComponent(search) : "");
      const ids = new Set<string>();
      let regionMatches = 0;
      const counts: NeonRegionCounts["counts"] = {};
      const versionCounts: Record<string, number> = {};
      const readBatch = async (after?: string) => {
        const { data, next } = await get(
          after ? url + "&cursor=" + encodeURIComponent(after) : url,
        );
        if ((counting || neonVersions) && next !== null)
          throw Error("Incomplete project list");
        const versioned =
          neonVersions || countByVersion || neonMajor
            ? versionedNeon.parse(data)
            : undefined;
        const result = versioned ?? (counting ? countedNeon : neon).parse(data);
        const { projects, pagination } = result;
        if (projects.length > limit) throw Error("Unexpected project count");
        for (const p of projects) {
          if ((term || p.org_id !== undefined) && p.org_id !== orgId)
            throw Error("Different organization");
          if (p.id) {
            if (ids.has(p.id)) throw Error("Duplicate project");
            ids.add(p.id);
          }
          if (
            term &&
            !p.name.toLowerCase().includes(term) &&
            !p.id?.toLowerCase().includes(term)
          )
            throw Error("Different project");
          if (counting) {
            const code = neonRegion.parse(p.region_id);
            if (code === targetRegion) regionMatches++;
            if (countByRegion) counts[code] = (counts[code] ?? 0) + 1;
          }
        }
        if ((countByVersion || neonMajor) && versioned)
          for (const { pg_version, region_id } of versioned.projects) {
            // Filter only the tally. Coverage still includes every checked row.
            if (targetRegion && region_id !== targetRegion) continue;
            versionCounts[pg_version] = (versionCounts[pg_version] ?? 0) + 1;
          }
        return {
          projects,
          versionRows: versioned?.projects,
          cursor: pagination?.cursor,
        };
      };
      const { projects, versionRows, cursor } = await readBatch();
      if (counting) {
        // Neon can return a cursor on the last page. Only a full page
        // needs another read, and an empty continuation repeats its cursor.
        let lastSize = projects.length;
        const secondPage = lastSize === limit && !!cursor;
        if (secondPage) {
          if (
            !/^[!-~]{1,1024}$/.test(cursor) ||
            cursor.includes("://") ||
            cursor.includes(token)
          )
            throw Error("Invalid project cursor");
          const more = await readBatch(cursor);
          lastSize = more.projects.length;
          const expectedRepeat = lastSize === 0;
          if (!more.cursor || (more.cursor === cursor) !== expectedRepeat)
            throw Error("Inconsistent project cursor");
        }
        const report = {
          total: ids.size,
          atLeast: lastSize === limit,
          ...(secondPage && { secondPage: true as const }),
        };
        if (countByVersion) {
          const versions = { ...report, versionCounts };
          if (targetRegion)
            return neonRegionalVersionCounts.parse({
              ...versions,
              neonRegion: targetRegion,
              matches: regionMatches,
            });
          return search === undefined
            ? neonVersionCounts.parse(versions)
            : neonMatchVersionCounts.parse({
                ...versions,
                searchDigest: neonSearchDigest(search),
              });
        }
        if (countByRegion) {
          const regional = { ...report, counts };
          return search === undefined
            ? neonRegionCounts.parse(regional)
            : neonMatchRegionCounts.parse({
                ...regional,
                searchDigest: neonSearchDigest(search),
              });
        }
        if (neonMajor)
          return neonSingleVersionCount.parse({
            ...report,
            neonMajor,
            ...(targetRegion && { neonRegion: targetRegion }),
            matches: versionCounts[neonMajor] ?? 0,
          });
        if (targetRegion)
          return neonSingleRegionCount.parse({
            ...report,
            neonRegion: targetRegion,
            matches: regionMatches,
          });
        if (search !== undefined)
          return neonMatchCount.parse({
            ...report,
            searchDigest: neonSearchDigest(search),
          });
        return neonProjectCount.parse(report);
      }
      const versions = versionRows?.map((p) => p.pg_version);
      // Following the provider cursor would skip the sixth (undisplayed)
      // project. Re-read one bounded prefix and check it before advancing.
      let anchor: string | undefined;
      if (
        projects.length > pageSize &&
        projects.every((p) => p.id && p.org_id === orgId)
      ) {
        const prefix = projects
          .slice(0, pageSize + 1)
          .map((p, i) =>
            versions
              ? [p.id, p.name, p.region_id, versions[i]]
              : [p.id, p.name, p.region_id],
          );
        anchor = createHash("sha256")
          .update(JSON.stringify([orgId, search ?? null, prefix]))
          .digest("hex");
      }
      if (neonAnchor && anchor !== neonAnchor)
        throw Error("Project list changed");
      const items = projects.map((p) => display(p.name, p.region_id));
      const result = page(items.slice(offset));
      if (versions)
        result.pgVersions = versions.slice(offset, offset + pageSize);
      if (anchor && !neonAnchor) result.neonAnchor = anchor;
      return result;
    }
    case "cloudflare": {
      const {
        page: requested = 1,
        status,
        zoneCount,
        zonePauseCount,
        zonePauseList,
        zonePauseAnchor,
        zoneSummary,
        zoneName,
        zoneNameservers,
        zonePause,
        zoneAccountId,
      }: CloudInput = zoneRequest.parse(input);
      if (
        zoneName?.includes(token.toLowerCase()) ||
        zoneAccountId?.includes(token.toLowerCase())
      )
        throw Error("Invalid zone filter");
      const pauseReport = zonePauseCount ?? zonePauseList;
      const counting = zoneCount ?? zoneSummary ?? pauseReport;
      const limit = counting ? countLimit : pageSize;
      const { data, next } = await get(
        `https://api.cloudflare.com/client/v4/zones?page=${requested}&per_page=${limit}&order=name&direction=asc` +
          (status ? "&status=" + status : "") +
          (zoneName ? "&name=" + encodeURIComponent(zoneName) : "") +
          (zoneAccountId ? "&account.id=" + zoneAccountId : "") +
          (zoneCount && zoneAccountId ? "&match=all" : ""),
      );
      const parsed = (counting ? countedZones : zones).parse(data);
      if (
        zoneName &&
        (zonePause ||
          zoneNameservers ||
          zoneAccountId ||
          parsed.result.length > 1)
      ) {
        // Only verified, distinct accounts justify asking for an ID. Never
        // disclose the account list or choose a status based on row order.
        const scoped = accountZones.parse(data);
        const needsPause =
          zonePause !== undefined || zoneNameservers === "withStatusAndPause";
        if (
          next !== null ||
          hasMoreZones(1, scoped, true) ||
          scoped.result.some(
            (row) =>
              row.name.toLowerCase() !== zoneName ||
              (zonePause !== true && !row.status) ||
              (needsPause && typeof row.paused !== "boolean"),
          )
        )
          throw Error("Unverified account zone");
        if (!zoneAccountId && scoped.result.length > 1) {
          const ids = new Set(scoped.result.map((row) => row.account.id));
          if (ids.size !== scoped.result.length) throw Error("Repeated zone");
          return { failure: "ambiguous_zone" } as const;
        }
        const [match] = scoped.result;
        if (
          scoped.result.length > 1 ||
          (match && zoneAccountId && match.account.id !== zoneAccountId)
        )
          throw Error("Unexpected zone account");
        if (zoneNameservers) {
          const nameservers = match
            ? assignedZone.parse(match).name_servers
            : null;
          if (
            match &&
            nameservers?.some(
              (host) =>
                host.includes(token.toLowerCase()) ||
                host.includes(match.account.id),
            )
          )
            throw Error("Invalid nameserver label");
          const report = {
            zoneName,
            ...(zoneAccountId && { zoneAccountId }),
            nameservers,
          };
          if (zoneNameservers === true) return report;
          const status = match?.status ?? null;
          return zoneNameservers === "withStatusAndPause"
            ? cloudflareZoneSetup.parse({
                ...report,
                status,
                paused: match ? match.paused : null,
              })
            : { ...report, status };
        }
        // A zone can be active and paused. Only an empty result means no match.
        if (zonePause) {
          const report = {
            zoneName,
            ...(zoneAccountId && { zoneAccountId }),
            paused: match ? match.paused : null,
          };
          return zonePause === "withStatus"
            ? cloudflareZonePauseWithStatus.parse({
                ...report,
                status: match?.status ?? null,
              })
            : cloudflareZonePause.parse(report);
        }
        return cloudflareAccountZone.parse({
          zoneName,
          zoneAccountId,
          status: match?.status ?? null,
        });
      }
      if (status && parsed.result.some((row) => row.status !== status))
        throw Error("Unexpected zone status");
      const more = hasMoreZones(requested, parsed, !!status || !!zoneAccountId);
      if (counting && next !== null)
        throw Error("Unexpected zone continuation");
      if (
        zoneAccountId &&
        parsed.result.some(
          (row) => zoneAccount.parse(row.account).id !== zoneAccountId,
        )
      )
        throw Error("Unexpected zone account");
      if (zoneSummary || pauseReport) {
        // An overall total gives no evidence about unseen zones' flags.
        const counts = { initializing: 0, pending: 0, active: 0, moved: 0 };
        let paused = 0;
        const offset = zonePauseAnchor ? pageSize : 0;
        const snapshot = zonePauseList ? createHash("sha256") : undefined;
        const names: string[] = [];
        const seen = new Set<string>();
        for (const row of parsed.result) {
          if (pauseReport) {
            if (!("paused" in row) || typeof row.paused !== "boolean")
              throw Error("Missing zone pause flag");
            if (zonePauseList) {
              // The same domain can occur in two accounts with different flags.
              const name = exactZoneName.parse(row.name);
              if (seen.has(name)) throw Error("Ambiguous zone");
              seen.add(name);
              // Bind even unlisted rows so a changed flag cannot shift page two.
              snapshot?.update(
                JSON.stringify([row.id, name, row.status, row.paused]),
              );
              if (row.paused && paused >= offset && names.length < pageSize)
                names.push(name);
            }
            if (row.paused) paused++;
            continue;
          }
          if (!row.status) throw Error("Missing zone status");
          counts[row.status]++;
        }
        const coverage = {
          ...(zoneAccountId ? { zoneAccountId } : {}),
          checked: parsed.result.length,
          partial: more,
        };
        if (snapshot) {
          const anchor =
            paused > pageSize
              ? snapshot.update(JSON.stringify(coverage)).digest("hex")
              : undefined;
          if (zonePauseAnchor && zonePauseAnchor !== anchor)
            throw Error("Paused zone list changed");
          return cloudflareZonePauseList.parse({
            ...coverage,
            paused,
            names,
            ...(offset && { offset }),
            ...(anchor && { zonePauseAnchor: anchor }),
          });
        }
        return zonePauseCount
          ? cloudflareZonePauseCount.parse({ ...coverage, paused })
          : cloudflareZoneSummary.parse({ ...coverage, counts });
      }
      if (zoneCount) {
        const total = status ? undefined : parsed.result_info?.total_count;
        return cloudflareZoneCount.parse({
          ...(zoneAccountId && { zoneAccountId }),
          total: total ?? parsed.result.length,
          status: status ?? null,
          atLeast: total === undefined && more,
        });
      }
      if (zoneName) {
        const [match] = parsed.result;
        if (more) throw Error("Ambiguous zone");
        if (!match) return page([]);
        if (match.name.toLowerCase() !== zoneName || !match.status)
          throw Error("Unverified zone");
        return page([display(zoneName, match.status)]);
      }
      return {
        items: parsed.result.map((z) => display(z.name, z.status)),
        more,
      };
    }
    case "higgsfield": {
      const { requestId: rawId, higgsfieldExpiry } = request.parse(input);
      const requestId = rawId.toLowerCase();
      const { data } = await get(
        "https://api.higgsfield.ai/requests/" + requestId + "/status",
      );
      const result = generation.parse(data);
      if (result.request_id.toLowerCase() !== requestId)
        throw Error("Different request");
      const status = page([result.status]);
      if (!higgsfieldExpiry && result.status !== "completed") return status;
      // A bad optional deadline must not hide a verified status. Explicit
      // expiry questions still require a valid date or a missing value.
      const pending =
        result.status === "queued" || result.status === "in_progress";
      const expires = pending ? null : result.expires_at;
      const stamp = expires == null ? null : createdAt.safeParse(expires).data;
      if (stamp === undefined && higgsfieldExpiry)
        throw Error("Invalid expiry");
      if (!stamp && !higgsfieldExpiry) return status;
      const report = {
        ...status,
        higgsfieldExpiresAt: stamp ? new Date(stamp).toISOString() : null,
      };
      if (higgsfieldExpiry) return higgsfieldExpiryPage.parse(report);
      return higgsfieldWarningPage.safeParse(report).data ?? status;
    }
    case "sentry": {
      const { sentryRegion, sentryAnchor } = sentryRequest.parse(input);
      const origin = sentryRegion
        ? sentryOrigins[sentryRegion]
        : "https://sentry.io";
      const offset = sentryAnchor ? pageSize : 0;
      const limit = offset + pageSize + 1;
      const { data, next } = await get(
        origin + "/api/0/organizations/?per_page=" + limit,
      );
      const organization = named.extend({
        id: z
          .string()
          .regex(/^[1-9]\d{0,19}$/)
          .optional(),
        ...(sentryRegion && {
          links: z.object({ regionUrl: z.literal(origin) }),
        }),
      });
      const rows = z.array(organization).max(limit).parse(data);
      const ids = rows.flatMap((row) => (row.id ? [row.id] : []));
      if (new Set(ids).size !== ids.length)
        throw Error("Duplicate Sentry organization");

      // Recheck the displayed rows and the first unseen one. Names alone
      // cannot distinguish a replacement organization from the original.
      let anchor: string | undefined;
      if (rows.length > pageSize && ids.length === rows.length) {
        const prefix = rows
          .slice(0, pageSize + 1)
          .map((row) => [row.id, row.name]);
        anchor = createHash("sha256")
          .update(JSON.stringify([origin, prefix]))
          .digest("hex");
      }
      if (sentryAnchor && sentryAnchor !== anchor)
        throw Error("Sentry organizations changed");
      // Sentry supplies a next URL even on the final page. Never follow it.
      const more = next
        ?.split(",")
        .some(
          (part) =>
            part.includes('rel="next"') && part.includes('results="true"'),
        );
      const names = rows.map((o) => display(o.name));
      return {
        ...page(names.slice(offset), more),
        ...(sentryRegion && { sentryRegion }),
        ...(anchor && { sentryAnchor: anchor }),
        ...(offset > 0 && { sentryOffset: offset }),
      };
    }
    case "pagerduty": {
      const lookup = incidentRequest.parse(input);
      const displayIncident = (row: z.infer<typeof incident>) =>
        `#${row.incident_number} · ${row.status}`;
      if ("incidentNumber" in lookup) {
        const { data } = await get(
          `https://api.pagerduty.com/incidents/${lookup.incidentNumber}`,
        );
        const row = singleIncident.parse(data).incident;
        if (row.incident_number !== lookup.incidentNumber)
          throw Error("Different incident");
        return page([displayIncident(row)]);
      }
      const { incidentStatus, incidentUrgency, incidentAnchor } = lookup;
      const limit = incidentAnchor ? 2 * pageSize : pageSize + 1;
      const selected = incidentStatus && incidentStatuses(incidentStatus);
      // Repeat statuses[] so the provider filters before limiting the page.
      const query = new URLSearchParams();
      for (const status of selected ?? []) query.append("statuses[]", status);
      if (incidentUrgency) query.append("urgencies[]", incidentUrgency);
      const { data } = await get(
        `https://api.pagerduty.com/incidents?limit=${limit}&sort_by=created_at:desc` +
          (query.size ? "&" + query.toString() : ""),
      );
      const {
        incidents: rows,
        more,
        limit: echoedLimit,
      } = incidents.parse(data);
      if (
        (echoedLimit !== undefined && echoedLimit !== limit) ||
        rows.length > limit ||
        (more && rows.length < limit) ||
        new Set(rows.map((row) => row.incident_number)).size !== rows.length ||
        (selected && rows.some((row) => !selected.includes(row.status))) ||
        (incidentUrgency && rows.some((row) => row.urgency !== incidentUrgency))
      )
        throw Error("Inconsistent incident page");
      // Re-read from the start. An offset alone can skip or repeat incidents
      // when a new alert arrives or an open incident is resolved.
      const items = rows.map(displayIncident);
      if (items.length > pageSize) {
        const scope = {
          incidentStatus: incidentStatus ?? null,
          incidentUrgency: incidentUrgency ?? null,
        };
        const anchor = createHash("sha256")
          .update(JSON.stringify([scope, items.slice(0, pageSize + 1)]))
          .digest("hex");
        if (incidentAnchor && incidentAnchor !== anchor)
          throw Error("PagerDuty incidents changed");
        return {
          ...page(incidentAnchor ? items.slice(pageSize) : items, more),
          ...scope,
          incidentAnchor: anchor,
          ...(incidentAnchor && { incidentOffset: pageSize }),
        };
      }
      if (incidentAnchor) throw Error("Missing PagerDuty boundary");
      const result = page(items, more);
      return incidentUrgency
        ? { ...result, incidentUrgency, incidentStatus: incidentStatus ?? null }
        : result;
    }
    case "stripe": {
      const { stripeProductId, stripeAnchor }: CloudInput =
        stripeRequest.parse(input);
      const live = token.startsWith("rk_live_");
      if (stripeProductId) {
        const { data } = await get(
          "https://api.stripe.com/v1/products/" + stripeProductId,
        );
        const row = product.parse(data);
        if (row.id !== stripeProductId || row.livemode !== live)
          throw Error("Unexpected Stripe product or mode");
        return { stripeProductId, active: row.active, livemode: row.livemode };
      }
      // Newest first. Recheck the visible five and the first unseen product
      // without persisting a Stripe ID or accepting a user-supplied cursor.
      const offset = stripeAnchor ? pageSize : 0;
      const limit = offset + pageSize + 1;
      const { data, next } = await get(
        "https://api.stripe.com/v1/products?active=true&limit=" + limit,
      );
      const { data: rows, has_more } = products.parse(data);
      const ids = rows.flatMap((p) => (p.id ? [p.id] : []));
      if (
        next !== null ||
        rows.length > limit ||
        new Set(ids).size !== ids.length ||
        rows.some((p) => p.livemode !== undefined && p.livemode !== live)
      )
        throw Error("Unverified Stripe product list");
      let anchor: string | undefined;
      if (
        rows.length > pageSize &&
        rows.every((p) => p.id && p.livemode === live)
      ) {
        const prefix = rows.slice(0, pageSize + 1).map((p) => [p.id, p.name]);
        anchor = createHash("sha256")
          .update(JSON.stringify([live, prefix]))
          .digest("hex");
      }
      if (stripeAnchor && stripeAnchor !== anchor)
        throw Error("Stripe catalog changed");
      const result = page(
        rows.slice(offset).map((p) => display(p.name)),
        has_more,
      );
      if (anchor && !stripeAnchor) result.stripeAnchor = anchor;
      return result;
    }
    case "granola": {
      const { granolaAnchor, granolaWindow }: CloudInput =
        granolaRequest.parse(input);
      const offset = granolaAnchor ? pageSize : 0;
      const limit = offset + pageSize + (granolaWindow ? notePadding : 0);
      const query = new URLSearchParams({ page_size: String(limit) });
      if (granolaWindow) {
        // Granola doesn't specify inclusivity. Include midnight even for strict "after".
        query.set(
          "created_after",
          new Date(Date.parse(granolaWindow.start) - 1).toISOString(),
        );
        query.set("created_before", granolaWindow.end);
      }
      const { data } = await get(
        "https://public-api.granola.ai/v1/notes?" + query.toString(),
      );
      const { notes, hasMore, cursor } = granolaNotes.parse(data);
      if (
        notes.length > limit ||
        (granolaAnchor &&
          (notes.length <= offset || (hasMore && notes.length < limit))) ||
        (hasMore && (!cursor || !notes.length)) ||
        new Set(notes.map((note) => note.id)).size !== notes.length
      )
        throw Error("Inconsistent note page");
      let matches = notes.map(({ id, title, created_at }) => {
        const trimmed = title === null ? null : name.parse(title);
        if (title && /grn_|not_[a-z0-9]{14}/i.test(title))
          throw Error("Invalid note title");
        return {
          item: display(trimmed ?? "Untitled note"),
          created_at,
          identity: granolaWindow ? [id, title, created_at] : [id, trimmed],
        };
      });
      if (granolaWindow) {
        const start = Date.parse(granolaWindow.start);
        const end = Date.parse(granolaWindow.end);
        matches = matches.filter(({ created_at }) => {
          const stamp = createdAt.parse(created_at);
          const time = Date.parse(stamp);
          // Date.parse truncates fractional seconds beyond milliseconds.
          if (
            time < start - 1 ||
            time > end ||
            (time === end && /\.\d{3}\d*[1-9]/.test(stamp))
          )
            throw Error("Note outside requested window");
          return time >= start && time < end;
        });
        if (
          (hasMore && !matches.length) ||
          (granolaAnchor &&
            (matches.length <= offset ||
              (hasMore && matches.length < offset + pageSize)))
        )
          throw Error("Incomplete note window");
      }
      const result = page(
        matches.slice(offset).map(({ item }) => item),
        hasMore,
      );
      if (granolaWindow) result.granolaWindow = granolaWindow;
      // Apply the offset and compare the prefix only after dropping boundary
      // rows. Undated offers retain their original ordered ID/title digest.
      if (granolaAnchor || (result.more && result.items.length === pageSize)) {
        const prefix = matches.slice(0, pageSize).map((row) => row.identity);
        const scope = granolaWindow
          ? [granolaWindow.start, granolaWindow.end, prefix]
          : prefix;
        const anchor = createHash("sha256")
          .update(JSON.stringify(scope))
          .digest("hex");
        if (granolaAnchor && anchor !== granolaAnchor)
          throw Error("Note list changed");
        if (!granolaAnchor) result.granolaAnchor = anchor;
      }
      return result;
    }
  }
}

export function cloudReader<Id extends CloudPlugin>(id: Id) {
  return {
    id,
    options: { authType: "api_key" as const },
    async keyBuilder(
      ctx: KeyBuilderContext<{ authType: "api_key" }>,
      source: "endpoint" | "webhook",
    ) {
      if (
        source !== "endpoint" ||
        ctx.authType !== "api_key" ||
        !ctx.tenantId ||
        ctx.tenantId === "default" ||
        ctx.tenantId.startsWith("org:")
      )
        throw Error("Unsupported cloud reader authorization");
      try {
        const key = await ctx.keys.get_api_key();
        if (!key) throw Error();
        return key;
      } catch {
        throw Error("Could not authorize cloud reader");
      }
    },
    // Do not log caller input or retry a failed read.
    errorHandlers: {
      DEFAULT: { match: () => true, handler: async () => ({ maxRetries: 0 }) },
    },
    endpointMeta: {
      "items.list": {
        riskLevel: "read" as const,
        description: "Read one cloud service page",
      },
    },
    endpoints: {
      items: {
        async list(
          { key }: { key: string },
          input: CloudInput,
        ): Promise<
          | CloudPage
          | z.infer<typeof supabaseProjectByRef>
          | z.infer<typeof stripeProductStatus>
          | SupabaseStatusSummary
          | z.infer<typeof supabaseRegionCounts>
          | z.infer<typeof supabaseProjectCount>
          | NeonRegionCounts
          | z.infer<typeof neonVersionCounts>
          | z.infer<typeof neonMatchVersionCounts>
          | z.infer<typeof neonMatchRegionCounts>
          | z.infer<typeof neonMatchCount>
          | z.infer<typeof neonSingleVersionCount>
          | z.infer<typeof neonSingleRegionCount>
          | z.infer<typeof neonProjectCount>
          | z.infer<typeof cloudflareAccountZone>
          | z.infer<typeof cloudflareNameservers>
          | z.infer<typeof cloudflareZonePause>
          | z.infer<typeof cloudflareZonePauseCount>
          | z.infer<typeof cloudflareZonePauseList>
          | z.infer<typeof cloudflareZoneCount>
          | z.infer<typeof cloudflareZoneSummary>
          | CloudFailure
        > {
          try {
            return await readCloud(id, key, input);
          } catch (error) {
            if (error instanceof CloudHttpError) return error.result;
            throw Error("Could not verify cloud reader results");
          }
        },
      },
    },
  };
}
