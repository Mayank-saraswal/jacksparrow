export const cloudPrefix = "Cloud · ";
export const cloudPlugins = [
  "supabase",
  "neon",
  "cloudflare",
  "higgsfield",
  "sentry",
  "pagerduty",
  "stripe",
  "granola",
] as const;
export type CloudPlugin = (typeof cloudPlugins)[number];
export function isCloudPlugin(value: string): value is CloudPlugin {
  return cloudPlugins.some((plugin) => plugin === value);
}

// Keep deprecated Azure codes for existing projects. City aliases refer
// only to the documented AWS locations.
export const neonRegions = [
  "aws-us-east-1",
  "aws-us-east-2",
  "aws-us-west-2",
  "aws-eu-central-1",
  "aws-eu-west-2",
  "aws-ap-southeast-1",
  "aws-ap-southeast-2",
  "aws-sa-east-1",
  "azure-eastus2",
  "azure-westus3",
  "azure-gwc",
] as const;
type NeonRegion = (typeof neonRegions)[number];
const neonLocations = new Map<string, NeonRegion>([
  ["n. virginia", "aws-us-east-1"],
  ["northern virginia", "aws-us-east-1"],
  ["ohio", "aws-us-east-2"],
  ["oregon", "aws-us-west-2"],
  ["frankfurt", "aws-eu-central-1"],
  ["london", "aws-eu-west-2"],
  ["singapore", "aws-ap-southeast-1"],
  ["sydney", "aws-ap-southeast-2"],
  ["são paulo", "aws-sa-east-1"],
  ["sao paulo", "aws-sa-east-1"],
]);

export const maxCloudPage = 9999;
export const cloudflareStatuses = [
  "initializing",
  "pending",
  "active",
  "moved",
] as const;
export type CloudflareStatus = (typeof cloudflareStatuses)[number];
export const pagerDutyStatuses = [
  "triggered",
  "acknowledged",
  "resolved",
] as const;
export type PagerDutyFilter = (typeof pagerDutyStatuses)[number] | "open";
export const pagerDutyUrgencies = ["high", "low"] as const;
export type PagerDutyUrgency = (typeof pagerDutyUrgencies)[number];
export function incidentStatuses(
  filter: PagerDutyFilter,
): readonly (typeof pagerDutyStatuses)[number][] {
  return filter === "open" ? ["triggered", "acknowledged"] : [filter];
}
export const supabaseProjectStates = [
  "INACTIVE",
  "ACTIVE_HEALTHY",
  "ACTIVE_UNHEALTHY",
  "COMING_UP",
  "UNKNOWN",
  "GOING_DOWN",
  "INIT_FAILED",
  "REMOVED",
  "RESTORING",
  "UPGRADING",
  "PAUSING",
  "RESTORE_FAILED",
  "RESTARTING",
  "PAUSE_FAILED",
  "RESIZING",
  "PROMOTING",
  "RIGHTSIZING",
] as const;
export type SupabaseProjectState = (typeof supabaseProjectStates)[number];
// Local filters, never statuses accepted from the provider.
export const supabaseFailureFilter = "failed operations";
export const supabaseIssueFilter = "unhealthy or failed";
export const supabaseFailureStates = [
  "INIT_FAILED",
  "RESTORE_FAILED",
  "PAUSE_FAILED",
] as const satisfies readonly SupabaseProjectState[];
type SupabaseProjectFilter =
  | SupabaseProjectState
  | typeof supabaseIssueFilter
  | typeof supabaseFailureFilter;

function supabaseFilter(
  state: string | undefined,
): SupabaseProjectFilter | undefined {
  if (state === supabaseIssueFilter || state === "unhealthy ya failed")
    return supabaseIssueFilter;
  if (state === supabaseFailureFilter || state === "failed operations wale")
    return supabaseFailureFilter;
  const code = (
    state === "healthy" || state === "unhealthy" ? "active_" + state : state
  )?.toUpperCase();
  return supabaseProjectStates.find((value) => value === code);
}

export function matchesSupabaseStatus(
  status: string | undefined,
  filter: SupabaseProjectFilter,
): boolean {
  if (filter === supabaseIssueFilter && status === "ACTIVE_UNHEALTHY")
    return true;
  if (filter === supabaseFailureFilter || filter === supabaseIssueFilter)
    return supabaseFailureStates.some((state) => state === status);
  return filter === status;
}

export const sentryRegions = ["US", "EU"] as const;
type SentryRegion = (typeof sentryRegions)[number];
export type GranolaWindow = { start: string; end: string };
export type CloudInput = {
  sentryRegion?: SentryRegion;
  sentryAnchor?: string;
  requestId?: string;
  higgsfieldExpiry?: true;
  stripeProductId?: string;
  stripeAnchor?: string;
  page?: number;
  status?: CloudflareStatus;
  zoneCount?: true;
  zonePauseCount?: true;
  zonePauseList?: true;
  zonePauseAnchor?: string;
  zoneSummary?: true;
  incidentStatus?: PagerDutyFilter;
  incidentUrgency?: PagerDutyUrgency;
  incidentNumber?: number;
  incidentAnchor?: string;
  zoneName?: string;
  zoneAccountId?: string;
  zonePause?: true | "withStatus";
  zoneNameservers?: true | "withStatus" | "withStatusAndPause";
  projectName?: string;
  projectRef?: string;
  projectStatus?: SupabaseProjectFilter;
  supabaseRegionCounts?: true;
  supabaseCount?: true;
  supabaseAnchor?: string;
  statuses?: true;
  summary?: true;
  region?: string;
  search?: string;
  neonCount?: true;
  neonRegion?: NeonRegion;
  neonMajor?: number;
  neonRegionCounts?: true;
  neonVersionCounts?: true;
  neonVersions?: true;
  neonAnchor?: string;
  granolaAnchor?: string;
  granolaWindow?: GranolaWindow;
};
export type CloudPage = {
  items: string[];
  more: boolean;
  higgsfieldExpiresAt?: string | null;
  supabaseAnchor?: string;
  stripeAnchor?: string;
  incidentAnchor?: string;
  sentryRegion?: SentryRegion;
  sentryAnchor?: string;
  neonAnchor?: string;
  pgVersions?: number[];
  granolaAnchor?: string;
  granolaWindow?: GranolaWindow;
};
export type CloudFailure =
  | { failure: "ambiguous_project" | "ambiguous_zone" }
  | { failure: "unauthorized" | "forbidden" }
  | { failure: "rate_limited" | "unavailable"; retryMinutes?: number };
export type CloudTurn = { hinglish: boolean } & (
  | { clarification: string }
  | ({
      plugin: "higgsfield";
      completion?: true;
      expiry?: true;
      expiryWindowMinutes?: number;
    } & ({ requestId: string } | { recheck: true }))
  | { plugin: "stripe"; stripeProductId?: string; next?: true }
  | {
      plugin: "cloudflare";
      page?: number;
      status?: CloudflareStatus;
      zoneCount?: true;
      zonePauseCount?: true;
      zonePauseList?: true;
      next?: true;
      zoneSummary?: true;
      zoneName?: string;
      zoneLabel?: string;
      zoneAccountId?: string;
      zonePause?: true | "withStatus";
      zoneNameservers?: CloudInput["zoneNameservers"];
    }
  | {
      plugin: "supabase";
      projectName?: string;
      projectRef?: string;
      page?: number;
      projectStatus?: SupabaseProjectFilter;
      supabaseRegionCounts?: true;
      supabaseCount?: true;
      countedProjects?: true;
      recheckProject?: true;
      statuses?: true;
      summary?: true;
      region?: string;
    }
  | {
      plugin: "neon";
      search?: string;
      next?: true;
      neonCount?: true;
      neonRegion?: NeonRegion;
      neonMajor?: number;
      neonRegionCounts?: true;
      neonVersionCounts?: true;
      neonVersions?: true;
    }
  | { plugin: "granola"; next?: true; period?: never }
  | { plugin: "granola"; period: "today" | "yesterday"; next?: never }
  | {
      plugin: "pagerduty";
      next?: true;
      recheckIncident?: true;
      incidentStatus?: PagerDutyFilter;
      incidentUrgency?: PagerDutyUrgency;
      incidentNumber?: number;
    }
  | { plugin: "sentry"; sentryRegion?: SentryRegion; next?: true }
);

export const cloudSubjects = {
  supabase: "Supabase projects",
  neon: "Neon projects",
  cloudflare: "Cloudflare zones",
  higgsfield: "Higgsfield request status",
  sentry: "Sentry organizations",
  pagerduty: "PagerDuty incidents",
  stripe: "Stripe active products",
  granola: "Granola notes",
} satisfies Record<CloudPlugin, string>;

export const supabaseStatuses = "Supabase project statuses";

// Supabase's specific regions only. General regions can resolve to different
// locations, so never guess which code the user intended.
export const supabaseRegions = [
  "us-west-1",
  "us-west-2",
  "us-east-1",
  "us-east-2",
  "ca-central-1",
  "eu-west-1",
  "eu-west-2",
  "eu-west-3",
  "eu-central-1",
  "eu-central-2",
  "eu-north-1",
  "ap-south-1",
  "ap-southeast-1",
  "ap-northeast-1",
  "ap-northeast-2",
  "ap-southeast-2",
  "sa-east-1",
] as const;
const supabaseCities = new Map<string, (typeof supabaseRegions)[number]>([
  ["mumbai", "ap-south-1"],
  ["singapore", "ap-southeast-1"],
  ["frankfurt", "eu-central-1"],
]);

function supabaseRegion(location: string) {
  const value = location.toLowerCase();
  return (
    supabaseCities.get(value) ?? supabaseRegions.find((code) => code === value)
  );
}

export function validCloudflareAccountId(value: string): boolean {
  return /^[a-f0-9]{32}$/i.test(value);
}

// Only bare ASCII names reach the adapter. A letter-led suffix excludes
// numeric IP forms. LDH labels exclude URLs, wildcards and filter operators.
export function validCloudflareZoneName(value: string): boolean {
  return (
    value.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/i.test(
      value,
    )
  );
}

// Check the original alphabet before IDNA can fold lookalikes or separators.
// Each non-ASCII label must consist entirely of Devanagari letters and marks.
function devanagariZone(value: string) {
  if (
    value.length > 253 ||
    !/[\u0900-\u097f]/.test(value) ||
    !/^[A-Za-z0-9.\u0900-\u097f-]+$/.test(value)
  )
    return;
  const zoneLabel = value.normalize("NFC").toLowerCase();
  for (const part of zoneLabel.split(".")) {
    if (/^[a-z0-9-]+$/.test(part)) continue;
    if (/[a-z]/.test(part) || !/^(?:\p{L}\p{M}{0,3})+$/u.test(part)) return;
  }
  try {
    // URL only performs local conversion. Enforce DNS lengths after encoding.
    const zoneName = new URL("https://" + zoneLabel).hostname;
    if (validCloudflareZoneName(zoneName)) return { zoneName, zoneLabel };
  } catch {
    return;
  }
}

// Keep quoted project terms narrow in chat and at the provider boundary.
// Only Neon sends the term to its provider.
function safeProjectTerm(value: string): boolean {
  return (
    !value.includes("  ") &&
    !/(?:bearer|password|passwd|secret|token|credential|(?:api|access|private)[ _-]?key)/i.test(
      value,
    ) &&
    !/(?:^|[ _-])(?:neonapi|npg|sbp|grn|sk|rk|gh[pousr]|github_pat|xox[baprs])[-_]/i.test(
      value,
    )
  );
}

export function validNeonSearch(value: string): boolean {
  return (
    /^[a-z0-9][a-z0-9 _-]{0,46}[a-z0-9]$/i.test(value) && safeProjectTerm(value)
  );
}

// Preserve the provider's spelling for display. Canonical equivalents such
// as क़ and क़ match, but a missing nukta still means a different project.
export function supabaseNameKey(value: string): string {
  return value.normalize("NFC").toLowerCase();
}

export function validSupabaseProjectName(value: string): boolean {
  // Check the original alphabet first. NFC can turn other symbols into ASCII.
  if (!/^[a-zA-Z0-9 _\u0900-\u097f-]{1,48}$/.test(value)) return false;
  const name = value.normalize("NFC");
  // One script per word. Vowel signs and other marks need a letter base.
  for (const word of name.split(/[ _-]/)) {
    if (/^[a-zA-Z0-9]*$/.test(word)) continue;
    if (/[a-zA-Z]/.test(word) || !/^(?:\p{L}\p{M}{0,3}|\p{Nd})+$/u.test(word))
      return false;
  }
  return (
    name.length >= 2 &&
    name.length <= 48 &&
    !/^[ _-]|[ _-]$|[ _-]_|_[ _-]/.test(name) &&
    safeProjectTerm(name) &&
    !/(?:^|[ _-])sb_publishable_/i.test(name)
  );
}

export function validSupabaseProjectRef(value: string): boolean {
  return /^[a-z]{20}$/.test(value);
}

// Only accept the conventional, case-sensitive product form in chat.
export function validStripeProductId(value: string): boolean {
  return /^prod_[A-Za-z0-9]{1,64}$/.test(value);
}

function quotedNeonCount(command: string): CloudTurn | undefined {
  const versionEn =
    /^count my neon projects matching (".+"|“.+”) by postgres(?:ql)? version$/i.exec(
      command,
    ) ??
    /^count my neon projects by postgres(?:ql)? version matching (".+"|“.+”)$/i.exec(
      command,
    ) ??
    /^how many (?:of my )?neon projects matching (".+"|“.+”) use each postgres(?:ql)? version$/i.exec(
      command,
    );
  const versionHi =
    /^har postgres(?:ql)? version (?:par|pe) (?:mere )?kitne neon projects (".+"|“.+”) se match karte hain?$/i.exec(
      command,
    ) ??
    /^mere neon projects mein (".+"|“.+”) ka postgres(?:ql)? version[ -]wise count (?:batao|dikhao)$/i.exec(
      command,
    );
  const regionalEn =
    /^count my neon projects matching (".+"|“.+”) by region$/i.exec(command) ??
    /^count my neon projects by region matching (".+"|“.+”)$/i.exec(command) ??
    /^how many (?:of my )?neon projects match (".+"|“.+”) in each region$/i.exec(
      command,
    );
  const regionalHi =
    /^har region mein (?:mere )?kitne neon projects (".+"|“.+”) se match karte hain?$/i.exec(
      command,
    ) ??
    /^mere neon projects mein (".+"|“.+”) ka region[ -]wise count (?:batao|dikhao)$/i.exec(
      command,
    );
  const en =
    versionEn ??
    regionalEn ??
    /^(?:count my neon projects matching|how many (?:of my )?neon projects match) (".+"|“.+”)$/i.exec(
      command,
    );
  const hi =
    versionHi ??
    regionalHi ??
    /^mere kitne neon projects (".+"|“.+”) se match karte hain?$/i.exec(
      command,
    ) ??
    /^mere neon projects mein (".+"|“.+”) se kitne match hote hain?$/i.exec(
      command,
    );
  const search = (en ?? hi)?.[1]?.slice(1, -1);
  if (!search || !validNeonSearch(search)) return;
  if (versionEn || versionHi)
    return { plugin: "neon", neonVersionCounts: true, search, hinglish: !!hi };
  return regionalEn || regionalHi
    ? { plugin: "neon", neonRegionCounts: true, search, hinglish: !!hi }
    : { plugin: "neon", neonCount: true, search, hinglish: !!hi };
}

function quotedSupabaseStatus(command: string): CloudTurn | undefined {
  const en =
    /^(?:check|show) (?:my )?supabase project (".+"|“.+”) status(?: in ([a-z0-9-]+))?$/i.exec(
      command,
    ) ??
    /^(?:check|show) (?:the )?status of (?:my )?supabase project (".+"|“.+”)(?: in ([a-z0-9-]+))?$/i.exec(
      command,
    );
  const hi =
    /^(?:mujhe )?(?:mere )?(?:([a-z0-9-]+) wale )?supabase (?:ke )?project (".+"|“.+”) ka status (?:batao|dikhao|check k(?:a)?ro)$/i.exec(
      command,
    );
  const projectName = (en?.[1] ?? hi?.[2])?.slice(1, -1);
  if (!projectName || !validSupabaseProjectName(projectName)) return;
  const location = en?.[2] ?? hi?.[1];
  const region = location && supabaseRegion(location);
  if (location && !region) return;
  return {
    plugin: "supabase",
    projectName,
    ...(region ? { region } : {}),
    hinglish: !!hi,
  };
}

export function cloudPageExample(
  plugin: "supabase" | "cloudflare",
  page: number,
  hinglish: boolean,
  {
    status,
    statuses,
    projectStatus,
    region,
  }: Pick<CloudInput, "status" | "statuses" | "projectStatus" | "region"> = {},
) {
  if (plugin === "cloudflare") {
    const filter = status ? `${status} ` : "";
    return hinglish
      ? `Cloudflare ke ${filter}zones ka page ${page} dikhao`
      : `Show my ${filter}Cloudflare zones page ${page}`;
  }
  if (projectStatus === supabaseFailureFilter)
    return hinglish
      ? `${region ? region + " wale " : ""}Supabase projects mein failed operations page ${page} dikhao`
      : `Show my Supabase projects with failed operations${region ? " in " + region : ""} page ${page}`;
  if (projectStatus === supabaseIssueFilter)
    return hinglish
      ? `${region ? region + " wale " : ""}Supabase projects mein unhealthy ya failed page ${page} dikhao`
      : `Show my unhealthy or failed Supabase projects${region ? " in " + region : ""} page ${page}`;
  if (projectStatus)
    return hinglish
      ? `${region ? region + " wale " : ""}Supabase projects mein ${projectStatus} page ${page} dikhao`
      : `Show my Supabase projects with status ${projectStatus}${region ? " in " + region : ""} page ${page}`;
  const topic = statuses
    ? "Supabase projects ka status"
    : "Supabase projects ka";
  const subject = statuses ? supabaseStatuses : cloudSubjects[plugin];
  return hinglish
    ? `${region ? region + " wale " : ""}${topic} page ${page} dikhao`
    : `Show my ${subject}${region ? " in " + region : ""} page ${page}`;
}

function supabaseCountRequest(words: string): CloudTurn | undefined {
  // Match the entire question. Never discard an unknown region or filter.
  const en =
    /^(?:(?:can|could) you )?(?:please )?count (?:my )?(?:(?<state>unhealthy or failed|[a-z_]+) )?supabase projects(?: in (?<place>\S+))?$/.exec(
      words,
    ) ??
    /^count (?:my )?supabase projects with (?<state>failed operations|status [a-z_]+)(?: in (?<place>\S+))?$/.exec(
      words,
    ) ??
    /^how many (?:(?<state>unhealthy or failed|[a-z_]+) )?supabase projects do i have(?: in (?<place>\S+))?$/.exec(
      words,
    ) ??
    /^how many (?:of my )?supabase projects(?: in (?<place>\S+))? have (?<state>failed operations)$/.exec(
      words,
    ) ??
    /^how many (?:of my )?supabase projects in (?<place>\S+) are (?<state>unhealthy or failed|[a-z_]+)$/.exec(
      words,
    ) ??
    /^how many (?:of my )?supabase projects are (?<state>unhealthy or failed|[a-z_]+)(?: in (?<place>\S+))?$/.exec(
      words,
    );
  const hi =
    /^(?:(?<place>\S+) mein )?(?:mere )?kitne (?:(?<state>unhealthy ya failed|failed operations wale|[a-z_]+) )?supabase projects hain?$/.exec(
      words,
    ) ??
    /^(?:(?<place>\S+) mein )?(?:mere )?kitne supabase projects (?<state>unhealthy ya failed|[a-z_]+) hain?$/.exec(
      words,
    ) ??
    /^(?:mere )?(?:(?<place>\S+) wale )?supabase projects mein kitne (?<state>unhealthy ya failed|[a-z_]+) hain?$/.exec(
      words,
    ) ??
    /^(?:mere )?(?:(?<place>\S+) wale )?(?:(?<state>unhealthy ya failed|failed operations wale|[a-z_]+) )?supabase projects ka (?:total )?count (?:batao|dikhao)$/.exec(
      words,
    );
  const scope = (en ?? hi)?.groups;
  if (!scope) return;
  const region = scope.place && supabaseRegion(scope.place);
  const projectStatus = supabaseFilter(scope.state?.replace(/^status /, ""));
  if ((scope.place && !region) || (scope.state && !projectStatus)) return;
  return {
    plugin: "supabase",
    supabaseCount: true,
    ...(region && { region }),
    ...(projectStatus && { projectStatus }),
    hinglish: !!hi,
  };
}

// A count is a separate request. Never strip a page, name or unsupported
// filter to turn it into a broader list of zone names.
function zoneCountRequest(words: string): CloudTurn | undefined {
  const en =
    /^how many (?:of my )?cloudflare zones are ([a-z]+)$/.exec(words) ??
    /^how many (?:([a-z]+) cloudflare|cloudflare(?: ([a-z]+))?) zones do i have$/.exec(
      words,
    ) ??
    /^(?:(?:can|could) you )?(?:please )?count (?:my )?(?:([a-z]+) cloudflare|cloudflare(?: ([a-z]+))?) zones$/.exec(
      words,
    );
  const hi =
    /^(?:mere )?(?:kitne cloudflare|cloudflare ke kitne) zones(?: ([a-z]+))? hain?$/.exec(
      words,
    ) ??
    /^(?:mere )?kitne ([a-z]+) cloudflare zones hain?$/.exec(words) ??
    /^(?:mujhe )?(?:mere )?(?:([a-z]+) cloudflare zones|cloudflare (?:ke )?(?:([a-z]+) )?zones) (?:kitne hain?|ka count (?:batao|dikhao))$/.exec(
      words,
    );
  const match = en ?? hi;
  if (!match) return;
  const filter = match[1] ?? match[2];
  if (filter === "paused")
    return { plugin: "cloudflare", zonePauseCount: true, hinglish: !en };
  const status = cloudflareStatuses.find((value) => value === filter);
  if (filter && !status) return;
  return {
    plugin: "cloudflare",
    zoneCount: true,
    ...(status ? { status } : {}),
    hinglish: !en,
  };
}

const higgsfieldId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

// Only a complete question about one resource can authorize a read. Never
// drop filters, split a multi-action turn or extract a request ID from a URL.
function read(text: string): CloudTurn | undefined {
  const command = text.trim().replace(/[.!?]$/, "");
  // Match a complete quoted search before normalizing spaces or case. A
  // malformed filter must never fall through to the ordinary list parser.
  if (/["“”]/.test(command)) {
    if (command.length > 180) return;
    const count = !/[\r\n\u2028\u2029]/.test(text) && quotedNeonCount(command);
    if (count) return count;
    const en = /^(?:find|show) my neon projects matching (".+"|“.+”)$/i.exec(
      command,
    );
    const hi =
      /^(?:mere neon|neon ke) projects mein (".+"|“.+”) (?:dhoondo|search karo)$/i.exec(
        command,
      );
    const search = (en ?? hi)?.[1]?.slice(1, -1);
    if (search && validNeonSearch(search))
      return { plugin: "neon", search, hinglish: !!hi };
    return quotedSupabaseStatus(command);
  }
  // Preserve the ID verbatim. Never fall back to listing active products.
  if (/\bstripe (?:ke )?product\b/i.test(text)) {
    const en =
      /^(?:check|show) (?:my )?stripe product (\w+)(?: status)?[.!?]?$/i.exec(
        text,
      ) ?? /^is (?:my )?stripe product (\w+) active[.!?]?$/i.exec(text);
    const hi =
      /^(?:mujhe )?(?:mera |mere )?stripe (?:ke )?product (\w+) (?:ka status (?:batao|dikhao)|active hai(?: kya)?)[.!?]?$/i.exec(
        text,
      );
    const stripeProductId = (en ?? hi)?.[1];
    if (!stripeProductId || !validStripeProductId(stripeProductId)) return;
    return { plugin: "stripe", stripeProductId, hinglish: !!hi };
  }
  // Match before folding case or spaces. A pasted URL or malformed ref must
  // never turn into a list request or select a different project.
  if (/\bsupabase (?:ke )?project ref(?:erence)?\b/i.test(text)) {
    const en =
      /^(?:check|show) (?:my )?supabase project ref(?:erence)? (\S+) status[.!?]?$/i.exec(
        text,
      ) ??
      /^(?:check|show) (?:the )?status of (?:my )?supabase project ref(?:erence)? ([a-z]+)[.!?]?$/i.exec(
        text,
      );
    const hi =
      /^(?:mujhe )?(?:mere )?supabase (?:ke )?project ref(?:erence)? (\S+) ka status (?:batao|dikhao|check k(?:a)?ro)[.!?]?$/i.exec(
        text,
      );
    const projectRef = (en ?? hi)?.[1];
    if (!projectRef || !validSupabaseProjectRef(projectRef)) return;
    return { plugin: "supabase", projectRef, hinglish: !!hi };
  }
  if (/\bcloudflare\b/i.test(text) && / name ?servers /i.test(command)) {
    if (/[\r\n\u2028\u2029]/.test(text) || command.length > 360) return;
    const en =
      /^(?:show|list|check|what are) (?:(?:my|the) )?cloudflare (?<status>(?:zone )?status(?<pause>,? pause state,?)? and )?name ?servers for (?<zone>\S+)(?: in account (?:id )?(?<id>[a-f0-9]+))?$/i.exec(
        command,
      );
    const hi =
      /^cloudflare (?:account (?:id )?(?<id>[a-f0-9]+) mein )?zone (?<zone>\S+) (?:ke|ka (?<status>status(?<pause>,? pause state)? aur)) name ?servers (?:batao|dikhao)$/i.exec(
        command,
      ) ??
      /^(?<zone>\S+) (?:ke cloudflare|ka cloudflare (?<status>status(?<pause>,? pause state)? aur)) name ?servers (?:batao|dikhao)$/i.exec(
        command,
      );
    const scope = (en ?? hi)?.groups;
    if (!scope?.zone || (scope.id && !validCloudflareAccountId(scope.id)))
      return;
    const zoneName = validCloudflareZoneName(scope.zone)
      ? scope.zone.toLowerCase()
      : devanagariZone(scope.zone)?.zoneName;
    if (!zoneName) return;
    return {
      plugin: "cloudflare",
      zoneNameservers: scope.pause
        ? "withStatusAndPause"
        : scope.status
          ? "withStatus"
          : true,
      zoneName,
      ...(scope.id && { zoneAccountId: scope.id.toLowerCase() }),
      hinglish: !!hi,
    };
  }
  // Never turn a request to pause or resume zones into a lookup.
  if (
    /\bcloudflare\b/i.test(text) &&
    /\b(?:paused|pause state)\b/i.test(text)
  ) {
    if (/[\r\n\u2028\u2029]/.test(text) || command.length > 360) return;
    const nextHi = /^agle 5 paused cloudflare zones dikhao$/i.test(command);
    if (nextHi || /^show the next 5 paused cloudflare zones$/i.test(command))
      return {
        plugin: "cloudflare",
        zonePauseList: true,
        next: true,
        hinglish: nextHi,
      };
    const listEn =
      /^(?:which (?:of my )?cloudflare zones are paused|(?:show|list) (?:my )?paused cloudflare zones)(?: in account (?:id )?([a-f0-9]+))?$/i.exec(
        command,
      );
    const listHi =
      /^(?:mere )?kaun ?se cloudflare zones paused hain?$/i.exec(command) ??
      /^(?:mere )?cloudflare (?:ke )?paused zones dikhao$/i.exec(command) ??
      /^(?:mere )?paused cloudflare zones dikhao$/i.exec(command) ??
      /^cloudflare account (?:id )?([a-f0-9]+) mein (?:kaun ?se zones paused hain?|paused zones dikhao)$/i.exec(
        command,
      );
    if (listEn || listHi) {
      const account = (listEn ?? listHi)?.[1];
      if (account && !validCloudflareAccountId(account)) return;
      return {
        plugin: "cloudflare",
        zonePauseList: true,
        ...(account && { zoneAccountId: account.toLowerCase() }),
        hinglish: !!listHi,
      };
    }
    const countEn =
      /^(?:how many (?:of my )?cloudflare zones are paused|count (?:my )?paused cloudflare zones) in account (?:id )?([a-f0-9]+)$/i.exec(
        command,
      );
    const countHi =
      /^cloudflare account (?:id )?([a-f0-9]+) mein kitne zones paused hain?$/i.exec(
        command,
      );
    const id = (countEn ?? countHi)?.[1];
    if (id) {
      if (!validCloudflareAccountId(id)) return;
      return {
        plugin: "cloudflare",
        zonePauseCount: true,
        zoneAccountId: id.toLowerCase(),
        hinglish: !!countHi,
      };
    }
    const en =
      /^(?:show|check) (?:(?:my|the) )?cloudflare (?:zone )?(?<status>status and pause state) for (?<zone>\S+)(?: in account (?:id )?(?<id>[a-f0-9]+))?$/i.exec(
        command,
      ) ??
      /^is cloudflare paused for (?<zone>\S+)(?: in account (?:id )?(?<id>[a-f0-9]+))?$/i.exec(
        command,
      ) ??
      /^is (?:my )?cloudflare zone (?<zone>\S+) paused$/i.exec(command);
    const hi =
      /^cloudflare (?:account (?:id )?(?<id>[a-f0-9]+) mein )?zone (?<zone>\S+) ka (?<status>status aur pause state) (?:batao|dikhao)$/i.exec(
        command,
      ) ??
      /^(?:kya )?(?<zone>\S+) (?:par|pe) cloudflare paused hai(?: kya)?$/i.exec(
        command,
      ) ??
      /^(?:kya )?cloudflare (?:account (?:id )?(?<id>[a-f0-9]+) mein )?zone (?<zone>\S+) paused hai(?: kya)?$/i.exec(
        command,
      );
    const scope = (en ?? hi)?.groups;
    if (scope?.zone) {
      if (
        hi &&
        !scope.status &&
        !text.trimEnd().endsWith("?") &&
        !/^kya | kya$/i.test(command)
      )
        return;
      if (scope.id && !validCloudflareAccountId(scope.id)) return;
      const zoneName = validCloudflareZoneName(scope.zone)
        ? scope.zone.toLowerCase()
        : devanagariZone(scope.zone)?.zoneName;
      if (!zoneName) return;
      return {
        plugin: "cloudflare",
        zonePause: scope.status ? "withStatus" : true,
        zoneName,
        ...(scope.id && { zoneAccountId: scope.id.toLowerCase() }),
        hinglish: !!hi,
      };
    }
  }
  // Match a separate word so an exact domain like zones.test stays a lookup.
  if (
    /\bcloudflare\b/i.test(text) &&
    /(?:^|\s)zones(?:\s|$)/i.test(text) &&
    /\baccount\b/i.test(text)
  ) {
    const countEn =
      /^count (?:my )?(?<state>[a-z]+) cloudflare zones in account (?:id )?(?<id>[a-f0-9]+)[.!?]?$/i.exec(
        text,
      ) ??
      /^how many (?:of my )?cloudflare zones are (?<state>[a-z]+) in account (?:id )?(?<id>[a-f0-9]+)[.!?]?$/i.exec(
        text,
      ) ??
      /^how many (?:of my )?cloudflare zones in account (?:id )?(?<id>[a-f0-9]+) are (?<state>[a-z]+)[.!?]?$/i.exec(
        text,
      );
    const countHi =
      /^cloudflare account (?:id )?(?<id>[a-f0-9]+) mein kitne zones (?<state>[a-z]+) hain?[.!?]?$/i.exec(
        text,
      ) ??
      /^cloudflare account (?:id )?(?<id>[a-f0-9]+) mein kitne (?<state>[a-z]+) zones hain?[.!?]?$/i.exec(
        text,
      );
    const scope = (countEn ?? countHi)?.groups;
    if (scope) {
      const status = cloudflareStatuses.find(
        (value) => value === scope.state?.toLowerCase(),
      );
      if (!scope.id || !validCloudflareAccountId(scope.id) || !status) return;
      return {
        plugin: "cloudflare",
        zoneCount: true,
        zoneAccountId: scope.id.toLowerCase(),
        status,
        hinglish: !!countHi,
      };
    }
    const en =
      /^count (?:my )?cloudflare zones by status in account (?:id )?([a-f0-9]+)[.!?]?$/i.exec(
        text,
      );
    const hi =
      /^cloudflare account (?:id )?(\S+) mein zones ka status[ -]wise count (?:batao|dikhao)[.!?]?$/i.exec(
        text,
      );
    const id = (en ?? hi)?.[1];
    if (!id || !validCloudflareAccountId(id)) return;
    return {
      plugin: "cloudflare",
      zoneSummary: true,
      zoneAccountId: id.toLowerCase(),
      hinglish: !!hi,
    };
  }
  // Bind both selectors before trimming or folding case. The full domain and
  // account ID together can exceed the ordinary command length limit.
  if (/\bcloudflare (?:zone \S+ (?:in|ka status) )?account\b/i.test(text)) {
    const en =
      /^(?:check|show) (?:my )?cloudflare zone (?<zone>\S+) in account (?:id )?(?<id>[a-f0-9]+)[.!?]?$/i.exec(
        text,
      );
    const hi =
      /^cloudflare account (?:id )?(?<id>\S+) mein zone (?<zone>\S+) ka status (?:batao|dikhao)[.!?]?$/i.exec(
        text,
      ) ??
      /^cloudflare zone (?<zone>\S+) ka status account (?:id )?(?<id>\S+) mein (?:batao|dikhao)[.!?]?$/i.exec(
        text,
      );
    const scope = (en ?? hi)?.groups;
    if (!scope?.zone || !scope.id || !validCloudflareAccountId(scope.id))
      return;
    const zoneName = validCloudflareZoneName(scope.zone)
      ? scope.zone.toLowerCase()
      : devanagariZone(scope.zone)?.zoneName;
    if (!zoneName) return;
    return {
      plugin: "cloudflare",
      zoneName,
      zoneAccountId: scope.id.toLowerCase(),
      hinglish: !!hi,
    };
  }
  const input = command.replace(/[ \t]+/g, " ");
  if (input.length > 320) return;
  if (/\bneon projects\b/i.test(input) && /^[ -~ãÃ]+$/.test(text)) {
    const breakdownEn =
      /^(?:(?:can|could) you )?(?:please )?count (?:my )?neon projects in (?<place>.+) by postgres(?:ql)? version$/i.exec(
        input,
      ) ??
      /^(?:(?:can|could) you )?(?:please )?count (?:my )?neon projects by postgres(?:ql)? version in (?<place>.+)$/i.exec(
        input,
      ) ??
      /^how many (?:of my )?neon projects in (?<place>.+) use each postgres(?:ql)? version$/i.exec(
        input,
      );
    const breakdownHi =
      /^(?<place>.+) mein (?:mere )?neon projects ka postgres(?:ql)? version[ -]wise count (?:batao|dikhao)$/i.exec(
        input,
      ) ??
      /^(?<place>.+) mein har postgres(?:ql)? version (?:par|pe) (?:mere )?kitne neon projects hain?$/i.exec(
        input,
      );
    const en =
      breakdownEn ??
      /^(?:(?:can|could) you )?(?:please )?count (?:my )?neon projects in (?<place>.+?)(?: (?:on|using|running) postgres(?:ql)? (?<major>1[4-9]))?$/i.exec(
        input,
      ) ??
      /^how many (?:of my )?neon projects in (?<place>.+?) (?:use|are on|are using|are running) postgres(?:ql)? (?<major>1[4-9])$/i.exec(
        input,
      ) ??
      /^(?:(?:(?:can|could) you )?(?:please )?count (?:my )?neon projects (?:on|using|running)|how many (?:of my )?neon projects (?:use|are on|are using|are running)) postgres(?:ql)? (?<major>1[4-9]) in (?<place>.+)$/i.exec(
        input,
      ) ??
      /^how many (?:of my )?neon projects(?: do i have| are(?: there)?)? in (?<place>.+)$/i.exec(
        input,
      );
    const hi =
      breakdownHi ??
      /^(?<place>.+) mein (?:mere )?kitne neon projects (?:postgres(?:ql)? (?<major>1[4-9]) (?:par|pe) )?hain?$/i.exec(
        input,
      ) ??
      /^(?:mere )?kitne neon projects (?<place>.+) mein (?:postgres(?:ql)? (?<major>1[4-9]) (?:par|pe) )?hain?$/i.exec(
        input,
      ) ??
      /^(?:mere )?neon projects ka count (?<place>.+) mein (?:batao|dikhao)$/i.exec(
        input,
      );
    const scope = (en ?? hi)?.groups;
    const place = scope?.place?.toLowerCase();
    if (place) {
      const neonRegion =
        neonLocations.get(place) ?? neonRegions.find((code) => code === place);
      if (neonRegion && (breakdownEn || breakdownHi))
        return {
          plugin: "neon",
          neonVersionCounts: true,
          neonRegion,
          hinglish: !!breakdownHi,
        };
      if (neonRegion)
        return {
          plugin: "neon",
          neonCount: true,
          neonRegion,
          ...(scope?.major && { neonMajor: Number(scope.major) }),
          hinglish: !!hi,
        };
    }
  }
  if (!/^[ -~]+$/.test(input)) {
    if (/[\r\n\u2028\u2029]/.test(text)) return;
    const en =
      /^(?:check|show) (?:my )?cloudflare zone (\S+)(?: status)?$/i.exec(input);
    const hi =
      /^(?:mujhe )?(?:mere )?cloudflare (?:ke )?zone (\S+)(?: ka status)? (?:batao|dikhao|check k(?:a)?ro)$/i.exec(
        input,
      );
    const name = (en ?? hi)?.[1];
    const zone = name && devanagariZone(name);
    if (zone) return { plugin: "cloudflare", ...zone, hinglish: !!hi };
    return;
  }
  const words = input.toLowerCase();
  if (words.includes("cloudflare") && /\b(?:count|many|kitne)\b/.test(words)) {
    const count = zoneCountRequest(words);
    if (count) return count;
  }
  if (!/[\r\n\u2028\u2029]/.test(text)) {
    if (
      /^(?:count (?:my )?cloudflare zones by status|show (?:my )?cloudflare zone status summary|how many cloudflare zones do i have in each status)$/.test(
        words,
      )
    )
      return { plugin: "cloudflare", zoneSummary: true, hinglish: false };
    if (
      /^(?:mere )?cloudflare (?:ke )?zones ka status[ -]wise count (?:batao|dikhao)$/.test(
        words,
      ) ||
      /^har status mein (?:mere )?kitne cloudflare zones hain?$/.test(words)
    )
      return { plugin: "cloudflare", zoneSummary: true, hinglish: true };
    const questionHi = text.trimEnd().endsWith("?") || /\bkya\b/.test(words);
    const windowEn =
      /^will (?:my |the )?higgsfield (?:request(?: (\S+))?|output links) expire (?:within|in the next) ([1-9]\d{0,2}) (hours?|minutes?)$/.exec(
        words,
      );
    const windowHi = questionHi
      ? /^(?:kya )?(?:(?:meri )?higgsfield request(?: (\S+))?|(?:mere )?higgsfield (?:ke )?output links) (?:agle|agale) ([1-9]\d{0,2}) (ghante|ghanton|minutes?) (?:mein|me) expire (?:hogi|honge)(?: kya)?$/.exec(
          words,
        )
      : null;
    const expiryEn =
      windowEn ??
      /^when (?:does|will) (?:my |the )?higgsfield request(?: (\S+))? expire$/.exec(
        words,
      ) ??
      /^when do (?:the )?output links for (?:my |the )?higgsfield request(?: (\S+))? expire$/.exec(
        words,
      ) ??
      /^when do (?:my )?higgsfield output links expire$/.exec(words);
    const expiryHi =
      windowHi ??
      /^(?:meri )?higgsfield request(?: (\S+))? (?:kab expire hogi|ki expiry kab hai|ke links kab expire honge)$/.exec(
        words,
      ) ??
      /^(?:mere )?higgsfield (?:ke )?output links kab expire honge$/.exec(
        words,
      );
    if (expiryEn || expiryHi) {
      const requestId = (expiryEn ?? expiryHi)?.[1];
      const duration = windowEn ?? windowHi;
      if (requestId && !higgsfieldId.test(requestId)) return;
      return {
        plugin: "higgsfield",
        ...(requestId ? { requestId } : { recheck: true as const }),
        expiry: true,
        ...(duration && {
          expiryWindowMinutes:
            Number(duration[2]) * (duration[3]?.startsWith("minute") ? 1 : 60),
        }),
        hinglish: !!expiryHi,
      };
    }
    const completionEn =
      /^is (?:(?:my|the) )?higgsfield request(?: (\S+))? (?:done|complete|finished)(?: yet)?$/.exec(
        words,
      ) ??
      /^has (?:(?:my|the) )?higgsfield request(?: (\S+))? (?:finished|completed)(?: yet)?$/.exec(
        words,
      ) ??
      /^did (?:(?:my|the) )?higgsfield request(?: (\S+))? finish$/.exec(words);
    // A statement like “Meri Higgsfield request complete hui” isn't a question.
    const completionHi = questionHi
      ? /^(?:kya )?(?:meri )?higgsfield request(?: (\S+))? (?:complete|poori) (?:hui|ho gayi)(?: hai)?(?: kya)?$/.exec(
          words,
        )
      : null;
    if (completionEn || completionHi) {
      const requestId = (completionEn ?? completionHi)?.[1];
      // A malformed selector must never fall back to a different pending job.
      if (requestId && !higgsfieldId.test(requestId)) return;
      return {
        plugin: "higgsfield",
        ...(requestId ? { requestId } : { recheck: true as const }),
        completion: true,
        hinglish: !!completionHi,
      };
    }
    if (
      /^has (?:(?:my|the) )?higgsfield (?:request )?status changed$/.test(
        words,
      ) ||
      /^did (?:(?:my|the) )?higgsfield (?:request )?status change$/.test(words)
    )
      return { plugin: "higgsfield", recheck: true, hinglish: false };
    if (
      /^(?:kya )?higgsfield (?:request )?(?:ka )?status (?:badla|change hua)(?: hai)?(?: kya)?$/.test(
        words,
      )
    )
      return { plugin: "higgsfield", recheck: true, hinglish: true };
    if (
      /^has (?:my |the )?pager ?duty incident status changed$/.test(words) ||
      /^did (?:my |the )?pager ?duty incident status change$/.test(words) ||
      /^recheck (?:my |the )?pager ?duty incident status$/.test(words)
    )
      return { plugin: "pagerduty", recheckIncident: true, hinglish: false };
    if (
      /^(?:mere )?pager ?duty incident ka status (?:dobara|phir se) check k(?:a)?ro$/.test(
        words,
      ) ||
      (questionHi &&
        /^(?:kya )?(?:mere )?pager ?duty incident ka status (?:badla|change hua)(?: hai)?(?: kya)?$/.test(
          words,
        ))
    )
      return { plugin: "pagerduty", recheckIncident: true, hinglish: true };
    if (
      /^has (?:my |the )?supabase project status changed$/.test(words) ||
      /^did (?:my |the )?supabase project status change$/.test(words) ||
      /^recheck (?:my |the )?supabase project status$/.test(words)
    )
      return { plugin: "supabase", recheckProject: true, hinglish: false };
    if (
      /^(?:mere )?supabase project ka status (?:dobara|phir se) check k(?:a)?ro$/.test(
        words,
      ) ||
      (questionHi &&
        /^(?:kya )?(?:mere )?supabase project ka status (?:badla|change hua)(?: hai)?(?: kya)?$/.test(
          words,
        ))
    )
      return { plugin: "supabase", recheckProject: true, hinglish: true };
    if (
      /^(?:please )?(?:show(?: me)?|list) those supabase projects$/.test(words)
    )
      return { plugin: "supabase", countedProjects: true, hinglish: false };
    if (
      /^(?:mujhe )?(?:wahi|woh) supabase projects (?:dikhao|dikha do)$/.test(
        words,
      )
    )
      return { plugin: "supabase", countedProjects: true, hinglish: true };
    if (
      words.includes("supabase") &&
      /\b(?:count|how many|kitne)\b/.test(words)
    ) {
      const count = supabaseCountRequest(words);
      if (count) return count;
    }
    const regionalEn =
      /^(?:(?:can|could) you )?(?:please )?count (?:my )?supabase projects with (failed operations) by region$/.exec(
        words,
      ) ??
      /^how many supabase projects with (failed operations) do i have in each region$/.exec(
        words,
      ) ??
      /^(?:(?:can|could) you )?(?:please )?count (?:my )?(?:(unhealthy or failed|[a-z_]+) )?supabase projects by region$/.exec(
        words,
      ) ??
      /^how many (?:(unhealthy or failed|[a-z_]+) )?supabase projects do i have in each region$/.exec(
        words,
      );
    const regionalHi =
      /^(?:mujhe )?(?:mere )?(?:(unhealthy ya failed|failed operations wale|[a-z_]+) )?supabase (?:ke )?projects ka region[ -]wise count (?:batao|dikhao)$/.exec(
        words,
      ) ??
      /^har region mein (?:mere )?kitne (?:(unhealthy ya failed|failed operations wale|[a-z_]+) )?supabase projects hain?$/.exec(
        words,
      );
    if (regionalEn || regionalHi) {
      const state = regionalEn?.[1] ?? regionalHi?.[1];
      const projectStatus = supabaseFilter(state);
      if (state && !projectStatus) return;
      return {
        plugin: "supabase",
        supabaseRegionCounts: true,
        ...(projectStatus && { projectStatus }),
        hinglish: !!regionalHi,
      };
    }
    if (
      /^(?:show|list) (?:my )?neon projects with postgres(?:ql)? versions?$/.test(
        words,
      ) ||
      /^(?:show|list) postgres(?:ql)? versions? for (?:my )?neon projects$/.test(
        words,
      ) ||
      /^(?:which|what) postgres(?:ql)? versions? are my neon projects using$/.test(
        words,
      )
    )
      return { plugin: "neon", neonVersions: true, hinglish: false };
    if (
      /^(?:mujhe )?(?:mere )?neon (?:ke )?projects (?:ka|ke) postgres(?:ql)? versions? (?:dikhao|batao)$/.test(
        words,
      )
    )
      return { plugin: "neon", neonVersions: true, hinglish: true };
    if (
      /^(?:(?:can|could) you )?(?:please )?count (?:my )?neon projects by postgres(?:ql)? version$/.test(
        words,
      ) ||
      /^how many (?:of my )?neon projects use each postgres(?:ql)? version$/.test(
        words,
      )
    )
      return { plugin: "neon", neonVersionCounts: true, hinglish: false };
    if (
      /^(?:mujhe )?(?:mere )?neon (?:ke )?projects ka postgres(?:ql)? version[ -]wise count (?:batao|dikhao)$/.test(
        words,
      ) ||
      /^har postgres(?:ql)? version (?:par|pe) (?:mere )?kitne neon projects hain?$/.test(
        words,
      )
    )
      return { plugin: "neon", neonVersionCounts: true, hinglish: true };
    const versionEn =
      /^how many (?:of my )?neon projects (?:use|are on|are using|are running) postgres(?:ql)? (1[4-9])$/.exec(
        words,
      ) ??
      /^(?:(?:can|could) you )?(?:please )?count (?:my )?neon projects (?:on|using|running) postgres(?:ql)? (1[4-9])$/.exec(
        words,
      );
    const versionHi =
      /^(?:mere )?kitne neon projects postgres(?:ql)? (1[4-9]) (?:par|pe) hain?$/.exec(
        words,
      ) ??
      /^postgres(?:ql)? (1[4-9]) (?:par|pe) (?:mere )?kitne neon projects hain?$/.exec(
        words,
      );
    const major = (versionEn ?? versionHi)?.[1];
    if (major)
      return {
        plugin: "neon",
        neonCount: true,
        neonMajor: Number(major),
        hinglish: !!versionHi,
      };
    // A count alone does not request locations.
    if (
      /^(?:(?:can|could) you )?(?:please )?count (?:my )?neon projects$/.test(
        words,
      ) ||
      words === "how many neon projects do i have"
    )
      return { plugin: "neon", neonCount: true, hinglish: false };
    if (
      /^(?:mere )?kitne neon projects hain?$/.test(words) ||
      /^neon mein (?:mere )?kitne projects hain?$/.test(words) ||
      /^(?:mujhe )?(?:mere )?neon (?:ke )?projects (?:kitne hain?|ka (?:total )?count (?:batao|dikhao))$/.test(
        words,
      )
    )
      return { plugin: "neon", neonCount: true, hinglish: true };
    if (
      /^(?:(?:can|could) you )?(?:please )?count (?:my )?neon projects by region$/.test(
        words,
      ) ||
      words === "how many neon projects do i have in each region"
    )
      return { plugin: "neon", neonRegionCounts: true, hinglish: false };
    if (
      /^(?:mujhe )?(?:mere )?neon (?:ke )?projects ka region[ -]wise count (?:batao|dikhao)$/.test(
        words,
      ) ||
      /^har region mein (?:mere )?kitne neon projects hain?$/.test(words)
    )
      return { plugin: "neon", neonRegionCounts: true, hinglish: true };
    // The previous verified reply supplies any search and the anchor. A follow-up
    // cannot change the filter, choose a page or provide its own cursor.
    const hiNext =
      /^(?:mujhe )?(?:mere )?(?:(neon|granola|stripe|pagerduty) ke |(sentry) ki )?(?:agl[ei]|next) (?:(?:5|five|paa?nch) )?(.+) (?:dikhao|dikha do|batao)$/.exec(
        words,
      );
    const nextSubject = hiNext
      ? hiNext.slice(1).filter(Boolean).join(" ")
      : /^(?:(?:can|could) you )?(?:please )?(?:(?:show(?: me)?|list) (?:(?:the|my) )?)?next (?:(?:5|five) )?(.+)$/.exec(
          words,
        )?.[1];
    if (nextSubject && /^sentry (?:orgs|organi[sz]ations)$/.test(nextSubject))
      return { plugin: "sentry", next: true, hinglish: !!hiNext };
    if (nextSubject === "pagerduty incidents")
      return { plugin: "pagerduty", next: true, hinglish: !!hiNext };
    if (nextSubject === "neon projects")
      return { plugin: "neon", next: true, hinglish: !!hiNext };
    if (
      nextSubject === "active stripe products" ||
      nextSubject === "stripe active products"
    )
      return { plugin: "stripe", next: true, hinglish: !!hiNext };
    if (
      nextSubject === "granola notes" ||
      nextSubject === "granola note titles"
    )
      return { plugin: "granola", next: true, hinglish: !!hiNext };
  }
  // Only an explicit status follow-up can ask the server to recover a prior ID.
  if (
    /^(?:(?:can|could) you )?(?:please )?(?:recheck (?:my )?higgsfield status|check (?:my )?higgsfield status again)$/.test(
      words,
    )
  )
    return { plugin: "higgsfield", recheck: true, hinglish: false };
  if (
    /^higgsfield (?:ka )?status (?:dobara|phir se) check k(?:a)?ro$/.test(words)
  )
    return { plugin: "higgsfield", recheck: true, hinglish: true };
  // Keep the summary verb scoped to project statuses. Other readers only
  // accept their existing list commands.
  const summarize =
    /^(?:(?:can|could) you )?(?:please )?summari[sz]e (?:my )?(supabase project statuses(?: in \S+)?)$/.exec(
      words,
    )?.[1];
  const en =
    summarize ??
    /^what(?: is|'s) ((?:the )?status of (?:my )?pager ?duty incident #?\d+)$/.exec(
      words,
    )?.[1] ??
    /^(?:(?:can|could) you )?(?:please )?(?:show(?: me)?|list|display|check) (?:my )?(.+)$/.exec(
      words,
    )?.[1];
  const hi =
    /^(?:mere )?(pager ?duty (?:ke )?incident #?\d+ ka status) kya hai$/.exec(
      words,
    )?.[1] ??
    /^(?:mujhe )?(?:mer[iae] )?(.+) (?:dikhao|dikha do|batao|list k(?:a)?ro|check k(?:a)?ro)$/.exec(
      words,
    )?.[1];
  const subject = en ?? hi;
  if (!subject) return;
  const hinglish = !en;
  // Match the entire subject before extracting any page or status filters.
  // Only an exact zone lookup needs room for a 253-character domain.
  const zoneName = hinglish
    ? /^cloudflare (?:ke )?zone (\S+)(?: ka status)?$/.exec(subject)?.[1]
    : (/^cloudflare zone (\S+)(?: status)?$/.exec(subject)?.[1] ??
      /^(?:the )?status of (?:my )?cloudflare zone (\S+)$/.exec(subject)?.[1]);
  if (zoneName && validCloudflareZoneName(zoneName))
    return { plugin: "cloudflare", zoneName, hinglish };
  if (input.length > 180) return;
  if (subject.includes("sentry") && !/[\r\n\u2028\u2029]/.test(text)) {
    const orgs = subject.replace(
      /\b(?:orgs|organisations)\b/g,
      "organizations",
    );
    const selected = hinglish
      ? (/^(us|eu|de) wali sentry organizations$/.exec(orgs) ??
        /^sentry (?:ki )?(us|eu|de) wali organizations$/.exec(orgs) ??
        /^sentry (?:ki )?organizations (us|eu|de) mein$/.exec(orgs))
      : (/^sentry organizations in (?:the )?(us|eu|de)$/.exec(orgs) ??
        /^sentry (us|eu|de) organizations$/.exec(orgs));
    if (selected)
      return {
        plugin: "sentry",
        sentryRegion: selected[1] === "us" ? "US" : "EU",
        hinglish,
      };
  }
  // Match the whole dated subject. Bare "kal" could also mean tomorrow.
  if (subject.includes("granola")) {
    const titles = hinglish
      ? subject.replace(/^granola k[ei] /, "granola ")
      : subject;
    if (titles === "granola notes" || titles === "granola note titles")
      return { plugin: "granola", hinglish };
    if (/[\r\n\u2028\u2029]/.test(text)) return;
    const day = hinglish
      ? (/^(aaj|beete kal|kal) ke granola (?:notes|note titles)$/.exec(
          subject,
        )?.[1] ??
        /^granola ke (aaj|beete kal|kal) ke (?:notes|note titles)$/.exec(
          subject,
        )?.[1])
      : (/^granola (?:notes|note titles) (?:from |for )?(today|yesterday)$/.exec(
          subject,
        )?.[1] ??
        /^(today|yesterday)'s granola (?:notes|note titles)$/.exec(
          subject,
        )?.[1]);
    if (day === "kal")
      return {
        hinglish,
        clarification:
          "Koi app access nahi ki. Agar beete kal ki baat hai, “Beete kal ke Granola notes dikhao” likho.",
      };
    if (day)
      return {
        plugin: "granola",
        period: day === "today" || day === "aaj" ? "today" : "yesterday",
        hinglish,
      };
  }
  // Only these two readers accept numbered pages. Keep the original subject intact
  // for every other reader so an unsupported page cannot become a full list.
  const paged = hinglish
    ? subject.replace(/^(cloudflare|supabase) ke /, "$1 ")
    : subject.replace(/^page ([1-9]\d*) of (?:my )?(.+)$/, "$2 page $1");
  const numbered = (
    hinglish ? /^(.+?) (?:ka )?page ([1-9]\d*)$/ : /^(.+) page ([1-9]\d*)$/
  ).exec(paged);
  const resource = numbered?.[1] ?? paged;
  const page = numbered ? Number(numbered[2]) : undefined;
  if (page && page > maxCloudPage) return;
  const status = cloudflareStatuses.find(
    (value) =>
      resource === `${value} cloudflare zones` ||
      resource === `cloudflare ${value} zones`,
  );
  if (status || resource === "cloudflare zones")
    return {
      plugin: "cloudflare",
      ...(status ? { status } : {}),
      ...(page ? { page } : {}),
      hinglish,
    };
  const projects = hinglish
    ? resource
        .replace(
          /^(\S+ wale )?((?:un)?healthy|unhealthy ya failed) supabase projects$/,
          "$1supabase $2 projects",
        )
        .replace(/^(\S+) wale supabase (?:ke )?(.+)$/, "supabase $2 in $1")
    : resource;
  const filtered =
    /^((?:(?:[a-z_]+|unhealthy or failed) )?supabase .+) in (\S+)$/.exec(
      projects,
    );
  const topic = filtered?.[1] ?? projects;
  const summary =
    !!summarize ||
    topic === "supabase project status summary" ||
    (hinglish &&
      /^supabase projects (?:k[ai] status|ke status ki) summary$/.test(topic));
  if (summary && page !== undefined) return;
  const statuses =
    !summary &&
    (topic === "supabase project statuses" ||
      topic === "supabase projects status" ||
      (hinglish && topic === "supabase projects ka status"));
  const state = hinglish
    ? (/^supabase projects mein ([a-z_]+)$/.exec(topic)?.[1] ??
      /^supabase ([a-z_]+) projects$/.exec(topic)?.[1])
    : (/^supabase projects with status ([a-z_]+)$/.exec(topic)?.[1] ??
      /^([a-z_]+) supabase projects$/.exec(topic)?.[1]);
  const issues = hinglish
    ? topic === "supabase projects mein unhealthy ya failed" ||
      topic === "supabase unhealthy ya failed projects"
    : topic === "unhealthy or failed supabase projects";
  const failures = hinglish
    ? topic === "supabase projects mein failed operations" ||
      topic === "failed operations wale supabase projects"
    : topic === "supabase projects with failed operations";
  const projectStatus = issues
    ? supabaseIssueFilter
    : failures
      ? supabaseFailureFilter
      : supabaseFilter(state);
  if (topic === "supabase projects" || statuses || summary || projectStatus) {
    const location = filtered?.[2];
    const region = location && supabaseRegion(location);
    if (location && !region) return;
    return {
      plugin: "supabase",
      ...(region ? { region } : {}),
      ...(summary ? { summary: true } : {}),
      ...(statuses ? { statuses: true } : {}),
      ...(projectStatus ? { projectStatus } : {}),
      ...(page ? { page } : {}),
      hinglish,
    };
  }

  const requestId =
    /^higgsfield (?:request )?(\S+) status$/.exec(subject)?.[1] ??
    /^higgsfield status (?:for (?:request )?)?(\S+)$/.exec(subject)?.[1] ??
    (hinglish
      ? /^higgsfield (?:request )?(\S+) ka status$/.exec(subject)?.[1]
      : /^(?:the )?status of (?:my )?higgsfield request (\S+)$/.exec(
          subject,
        )?.[1]);
  if (requestId && higgsfieldId.test(requestId))
    return { plugin: "higgsfield", requestId, hinglish };

  const list = subject
    .replace(/\bpager duty /, "pagerduty ")
    .replace(/^(sentry )(?:orgs|organisations)$/, "$1organizations")
    .replace(/^active stripe products$/, "stripe active products");
  const incidents = hinglish
    ? list.replace(/^pagerduty ke /, "pagerduty ")
    : list;
  const number = hinglish
    ? /^pagerduty incident #?([1-9]\d{0,15})(?: ka status)?$/.exec(
        incidents,
      )?.[1]
    : (/^pagerduty incident #?([1-9]\d{0,15})(?: status)?$/.exec(
        incidents,
      )?.[1] ??
      /^(?:the )?status of (?:my )?pagerduty incident #?([1-9]\d{0,15})$/.exec(
        incidents,
      )?.[1]);
  if (number) {
    const incidentNumber = Number(number);
    if (!Number.isSafeInteger(incidentNumber)) return;
    return { plugin: "pagerduty", incidentNumber, hinglish };
  }
  const modifiers =
    /^(.+) pagerduty incidents$/.exec(incidents)?.[1] ??
    /^pagerduty (.+) incidents$/.exec(incidents)?.[1];
  // Require "urgency" explicitly. Priority is a separate PagerDuty field.
  const urgency = /^(?:([a-z]+) )?([a-z]+)[ -]urgency(?: ([a-z]+))?$/.exec(
    modifiers ?? "",
  );
  const incidentUrgency = pagerDutyUrgencies.find(
    (value) => value === urgency?.[2],
  );
  if (
    urgency &&
    (!incidentUrgency ||
      (urgency[1] && urgency[3]) ||
      /[\r\n\u2028\u2029]/.test(text))
  )
    return;
  const filter = urgency ? (urgency[1] ?? urgency[3]) : modifiers;
  const incidentStatus =
    filter === "open" || filter === "unresolved"
      ? "open"
      : pagerDutyStatuses.find((value) => value === filter);
  if (filter && !incidentStatus) return;
  if (incidentUrgency)
    return {
      plugin: "pagerduty",
      incidentUrgency,
      ...(incidentStatus && { incidentStatus }),
      hinglish,
    };
  if (incidentStatus) return { plugin: "pagerduty", incidentStatus, hinglish };
  for (const plugin of cloudPlugins) {
    if (plugin === "higgsfield" || plugin === "granola") continue;
    const expected = cloudSubjects[plugin].toLowerCase();
    if (
      list === expected ||
      (hinglish && list.replace(/^(\w+) k[ei] /, "$1 ") === expected)
    )
      return { plugin, hinglish };
  }
}

function pageClarification(prompt: string, hinglish: boolean) {
  return {
    hinglish,
    clarification: hinglish
      ? `Koi app access nahi ki. 1 se ${maxCloudPage} tak ka ek page maango, jaise “${prompt}”.`
      : `No apps accessed. Ask for one page from 1 to ${maxCloudPage}, for example “${prompt}”.`,
  };
}

export function cloudTurn(text: string): CloudTurn | undefined {
  const request = read(text);
  if (request) return request;
  // A company name inside a job link or a release watch is not a command.
  const words = text.trim().replace(/https?:\/\/\S+/gi, "");
  const provider =
    /\b(supabase|neon|cloudflare|higgsfield|higsfiled|sentry|pager ?duty|stripe)\b/i
      .exec(words)?.[1]
      ?.toLowerCase()
      .replace(" ", "")
      .replace("higsfiled", "higgsfield");
  // A grocery list or recipe can mention granola without referring to the app.
  const granola = /\bgranola\b/i.test(words);
  if (!provider && !granola) return;
  const hinglish =
    /\b(?:mer[iae]|mujhe|kitne|kya hai|mat|dikha\w*|bata\w*|bhej\w*|dhoondo|mein|karo|kro)\b/i.test(
      words,
    );
  if (granola && /\bgrn_/i.test(text))
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Granola ki key sirf web par Connectors mein daalo. Agar asli key bheji hai toh use badal do."
        : "No apps accessed. Enter your Granola key only in Connectors on the web. If you pasted a real key, rotate it.",
    };
  if (
    /^(?:please )?(?:remind me|set (?:a )?reminder|(?:mujhe )?yaad dila\w*|how (?:do|can) i|how to|explain)\b/i.test(
      words,
    )
  )
    return;
  if (
    granola &&
    /\b(?:notes?|meetings?|transcripts?|recordings?|summar(?:y|ies)|folders?|details?|keys?|tokens?|secrets?)\b/i.test(
      words,
    )
  )
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Sirf Granola notes ke titles dekh sakte ho. “Mere Granola notes dikhao” likho."
        : "No apps accessed. I can list Granola note titles only. Try “Show my Granola notes”.",
    };

  if (provider === "cloudflare" && /\bname ?servers?\b/i.test(words))
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Ek domain ke liye poochho “Cloudflare zone example.com ke nameservers batao”."
        : "No apps accessed. Ask for one domain, like “Show Cloudflare nameservers for example.com”.",
    };
  if (
    provider === "cloudflare" &&
    /\b(?:pause|paused|unpause|resume)\b/i.test(words)
  ) {
    const hi = hinglish || /\b(?:kya|hai)\b/i.test(words);
    return {
      hinglish: hi,
      clarification: hi
        ? "Koi app access nahi ki. Sirf check karne ke liye poochho “Kya example.com par Cloudflare paused hai?”"
        : "No apps accessed. To check one zone without changing it, ask “Is Cloudflare paused for example.com?”",
    };
  }
  if (provider === "supabase" && /\bref(?:erence)?\b/i.test(words))
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Project ref ke 20 lowercase letters ke saath status poochho. Chat mein key mat bhejo."
        : "No apps accessed. Ask for status with the 20 lowercase letters of the project ref. Never paste keys in chat.",
    };
  if (
    provider === "supabase" &&
    /\b(?:projects?|status(?:es)?)\b/i.test(words) &&
    /\bsummar(?:y|ies|i[sz]e)\b/i.test(words)
  )
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Bina page ya project naam ke poochho, jaise “Mumbai wale Supabase projects ka status summary dikhao”."
        : "No apps accessed. Ask without a page or project name, like “Summarize my Supabase project statuses in Mumbai”.",
    };
  if (provider === "higgsfield" && /\boutput links?\b/i.test(words))
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Sirf expiry ke liye poochho “Meri Higgsfield request <UUID> kab expire hogi?”"
        : "No apps accessed. To check only the expiry, ask “When does my Higgsfield request <UUID> expire?”",
    };
  if (
    !provider ||
    !isCloudPlugin(provider) ||
    !/\b(?:projects?|zones?|requests?|status|orgs?|organi[sz]ations?|incidents?|products?|keys?|tokens?|secrets?|show|display|list|read|check|recheck|search|find|open|send|share|create|update|delete|deploy|generate|cancel|refund|resolve|dikha\w*|bata\w*|bhej\w*|karo|kro)\b/i.test(
      words,
    )
  )
    return;
  if (provider === "sentry" && /\b(?:orgs|organi[sz]ations)\b/i.test(words))
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. US ya EU mein se ek region chuno, jaise “Meri EU wali Sentry organizations dikhao”."
        : "No apps accessed. Choose one region, US or EU, as in “Show my Sentry organizations in the EU”.",
    };
  if (provider === "stripe" && /\bproduct\b/i.test(words))
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Sirf ek product ID se poochho, jaise “Stripe product prod_Example ka status batao”. API key mat bhejo."
        : "No apps accessed. Use one product ID, like “Is my Stripe product prod_Example active?” Never paste an API key.",
    };
  if (provider === "pagerduty" && /\bincident\b/i.test(words))
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Ek incident ka status dekhne ke liye “PagerDuty incident #<number> ka status batao” likho."
        : "No apps accessed. To check one incident, ask “Check PagerDuty incident #<number>”.",
    };
  if (provider === "pagerduty" && /\bincidents\b/i.test(words))
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Triggered aur acknowledged dono ke liye “PagerDuty ke open incidents dikhao” likho. Urgency filter ke liye “PagerDuty ke high urgency open incidents dikhao” likho."
        : "No apps accessed. For triggered and acknowledged incidents, ask “Show my open PagerDuty incidents”. To filter by urgency, try “Show my high-urgency open PagerDuty incidents”.",
    };
  if (
    provider === "supabase" &&
    /\bfailed supabase projects\b/i.test(words) &&
    !/\bunhealthy\b/i.test(words)
  )
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Sirf abhi ke setup, restore ya pause failures ke liye poochho “Har region mein kitne failed operations wale Supabase projects hain?”"
        : "No apps accessed. For current setup, restore or pause failures, try “Count my Supabase projects with failed operations by region”.",
    };
  if (
    provider === "supabase" &&
    /\b(?:count|how many|kitne)\b/i.test(words) &&
    /\bregion\b/i.test(words)
  )
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. “Mere Supabase projects ka region wise count batao” ya “Har region mein kitne unhealthy ya failed Supabase projects hain?” poochho."
        : "No apps accessed. Try “Count my Supabase projects by region” or “Count my unhealthy or failed Supabase projects by region”.",
    };
  if (provider === "supabase" && /\b(?:count|how many|kitne)\b/i.test(words))
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Ek region aur status ke liye poochho “Mumbai mein mere kitne Supabase projects unhealthy hain?”"
        : "No apps accessed. For one region and status, try “How many of my Supabase projects in Mumbai are unhealthy?”",
    };
  if (provider === "neon" && /\b(?:next|agl[ei])\b/i.test(words))
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Neon ki list ke baad “Agle 5 Neon projects dikhao” likho."
        : "No apps accessed. After a Neon list, ask “Show the next 5 Neon projects”.",
    };
  if (provider === "neon" && /\bpostgres(?:ql)?\b/i.test(words)) {
    if (/\b(?:count|how many|kitne)\b/i.test(words) && /["“”]/.test(words))
      return {
        hinglish,
        clarification: hinglish
          ? 'Koi app access nahi ki. Ek filter ke liye “Mere Neon projects mein "demo" ka Postgres version wise count batao” likho.'
          : 'No apps accessed. Use one filter, like “Count my Neon projects matching "demo" by Postgres version”.',
      };
    if (
      /\b(?:count|how many|kitne)\b/i.test(words) &&
      /\b(?:in|mein)\b/i.test(words)
    )
      return {
        hinglish,
        clarification: hinglish
          ? "Koi app access nahi ki. Ek supported region ke liye “Singapore mein har Postgres version par kitne Neon projects hain?” poochho."
          : "No apps accessed. Use one supported region, like “Count my Neon projects in Singapore by Postgres version”.",
      };
    if (/\b(?:count|how many|kitne)\b/i.test(words))
      return {
        hinglish,
        clarification: hinglish
          ? "Koi app access nahi ki. “Har Postgres version par kitne Neon projects hain?” poochho."
          : "No apps accessed. Ask “Count my Neon projects by Postgres version”.",
      };
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. “Mere Neon projects ke Postgres versions batao” poochho."
        : "No apps accessed. Ask “Show my Neon projects with Postgres versions”.",
    };
  }
  if (provider === "neon" && /\b(?:count|how many|kitne)\b/i.test(words)) {
    if (/\bregion\b/i.test(words) && /["“”]/.test(words))
      return {
        hinglish,
        clarification: hinglish
          ? 'Koi app access nahi ki. Ek filter ke liye “Mere Neon projects mein "demo" ka region wise count batao” likho.'
          : 'No apps accessed. Use one filter, like “Count my Neon projects matching "demo" by region”.',
      };
    return {
      hinglish,
      clarification: hinglish
        ? 'Koi app access nahi ki. “Mere kitne Neon projects hain?”, “Mere kitne Neon projects "demo" se match karte hain?” ya “Mere Neon projects ka region wise count batao” poochho.'
        : 'No apps accessed. Ask “Count my Neon projects”, “Count my Neon projects matching "demo"” or “Count my Neon projects by region”.',
    };
  }
  if (
    provider === "neon" &&
    /\b(?:matching|find|search|dhoondo|mein)\b|["“”]/i.test(words)
  )
    return {
      hinglish,
      clarification: hinglish
        ? 'Koi app access nahi ki. Project ke naam ya ID ka hissa quotes mein likho, jaise “Mere Neon projects mein "Orchid API" dhoondo”.'
        : 'No apps accessed. Quote part of the project name or ID, like “Find my Neon projects matching "Orchid API"”.',
    };
  if (
    provider === "supabase" &&
    /\bproject\b(?! statuses\b)|["“”]/i.test(words)
  )
    return {
      hinglish,
      clarification: hinglish
        ? 'Koi app access nahi ki. Ek project ka poora naam quotes mein likho, jaise “Mere Supabase project "My App" ka status batao”.'
        : 'No apps accessed. Quote one exact project name, like “Check my Supabase project "My App" status”.',
    };
  if (provider === "supabase" && /\bpage \d+\b/i.test(words)) {
    // Only suggest a correction when changing the page alone yields a valid
    // request. Keep the original scope and never execute the example.
    const example = read(text.replace(/\bpage \d+\b/i, "page 2"));
    if (
      example &&
      "plugin" in example &&
      example.plugin === "supabase" &&
      example.page === 2 &&
      example.projectStatus
    )
      return pageClarification(
        cloudPageExample("supabase", 2, example.hinglish, example),
        example.hinglish,
      );
  }
  if (
    provider === "supabase" &&
    /\bprojects (?:with status|mein)\b|\b(?:un)?healthy\b/i.test(words)
  )
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Ek status chuno, jaise “Mumbai wale Supabase projects mein ACTIVE_UNHEALTHY dikhao”."
        : "No apps accessed. Choose one status, like “Show my Supabase projects with status ACTIVE_UNHEALTHY in Mumbai”.",
    };
  if (provider === "supabase" && /\b(?:in|wale|region|mein)\b/i.test(words))
    return {
      hinglish,
      clarification: hinglish
        ? `Koi app access nahi ki. Ek exact Supabase region code likho, jaise ap-south-1. Page 1 se ${maxCloudPage} tak ho sakta hai.`
        : `No apps accessed. Specify one exact Supabase region code, such as ap-south-1. Pages range from 1 to ${maxCloudPage}.`,
    };
  if (
    provider === "cloudflare" &&
    /\baccount\b/i.test(words) &&
    /(?:^|\s)zones(?:\s|$)/i.test(words)
  )
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. 32 hex characters wali account ID se poochho “Cloudflare account <ID> mein zones ka status wise count batao”. Key mat bhejo."
        : "No apps accessed. Use a 32-character hexadecimal account ID in “Count my Cloudflare zones by status in account <ID>”. Never paste a key.",
    };
  if (
    provider === "cloudflare" &&
    /\bzone\b/i.test(words) &&
    /\baccount\b/i.test(words)
  )
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Ek domain aur 32 hex characters wali Cloudflare account ID likho. Key mat bhejo."
        : "No apps accessed. Specify one bare domain and a 32-character hexadecimal Cloudflare account ID. Never paste a key.",
    };
  if (provider === "cloudflare" && /\bzone\b/i.test(words))
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Sirf ek domain ka naam likho, jaise “Cloudflare zone example.com ka status batao”."
        : "No apps accessed. Ask for one bare domain, like “Check my Cloudflare zone example.com”.",
    };
  const zoneRequest = provider === "cloudflare" && /\bzones\b/i.test(words);
  const tokens = zoneRequest ? words.toLowerCase().split(/[^a-z0-9_]+/) : [];
  const filters = cloudflareStatuses.filter((value) => tokens.includes(value));
  if (filters.length > 1) {
    const options = filters.join(", ");
    return {
      hinglish,
      clarification: hinglish
        ? `Koi app access nahi ki. Inmein se ek Cloudflare zone status chuno (${options}) aur phir se poochho.`
        : `No apps accessed. Choose one Cloudflare zone status (${options}) and ask again.`,
    };
  }
  if (zoneRequest && /\b(?:count|how many|kitne)\b/i.test(words))
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Bina page ke poochho “Mere kitne Cloudflare zones pending hain?” ya “Mere Cloudflare zones ka status wise count batao”."
        : "No apps accessed. Ask without a page, like “How many of my Cloudflare zones are pending?” or “Count my Cloudflare zones by status”.",
    };
  if (
    /\bpages?\b/i.test(words) &&
    (zoneRequest || (provider === "supabase" && /\bprojects?\b/i.test(words)))
  ) {
    const statuses =
      provider === "supabase" && /\bstatus(?:es)?\b/i.test(words);
    const prompt = cloudPageExample(
      provider,
      2,
      hinglish,
      statuses ? { statuses: true } : { status: filters[0] },
    );
    return pageClarification(prompt, hinglish);
  }
  const example =
    provider === "higgsfield"
      ? "Higgsfield request <UUID>" + (hinglish ? " ka status" : " status")
      : cloudSubjects[provider];
  return {
    hinglish,
    clarification: hinglish
      ? "Koi app access nahi ki. Ek baar mein ek sawaal poochho, jaise “" +
        example +
        " dikhao”."
      : "No apps accessed. Ask one question at a time, like “Show my " +
        example +
        "”.",
  };
}
