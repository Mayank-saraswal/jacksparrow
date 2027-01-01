import "server-only";
import { createHash } from "node:crypto";
import { tool } from "ai";
import { z } from "zod";
import {
  cloudflareStatuses,
  cloudPageExample,
  cloudPrefix,
  cloudTurn,
  cloudSubjects,
  incidentStatuses,
  matchesSupabaseStatus,
  pagerDutyStatuses,
  supabaseFailureFilter,
  supabaseFailureStates,
  supabaseIssueFilter,
  supabaseRegions,
  supabaseStatuses,
  supabaseNameKey,
  validSupabaseProjectName,
  maxCloudPage,
  type CloudFailure,
  type CloudInput,
  type CloudPage,
  type CloudTurn,
  type SupabaseProjectState,
} from "@/lib/cloud-request";
import { zone } from "@/lib/goal";
import { recapWindow } from "@/lib/reminder-recap";
import { getCloudTenant } from "@/server/scale/tenant";
import { db } from "@/server/db";
import {
  cloudflareAccountZone,
  cloudflareZoneCount,
  cloudflareNameservers,
  cloudflareNameserversWithStatus,
  cloudflareZoneSetup,
  cloudflareZonePause,
  cloudflareZonePauseWithStatus,
  cloudflareZonePauseCount,
  cloudflareZonePauseList,
  cloudflareZoneSummary,
  higgsfieldExpiryPage,
  higgsfieldStatus,
  higgsfieldWarningPage,
  neonMatchCount,
  neonMatchRegionCounts,
  neonMatchVersionCounts,
  neonPgVersion,
  neonProjectCount,
  neonSingleRegionCount,
  neonSingleVersionCount,
  neonRegionCounts,
  neonRegionalVersionCounts,
  neonSearchDigest,
  neonVersionCounts,
  stripeProductStatus,
  supabaseProjectByRef,
  supabaseProjectCount,
  supabaseProjectStatus,
  supabaseRegionCounts,
  supabaseStatusSummary,
} from "@/server/plugins/cloud-read";
import { accountKey } from "./binding";
import { previousReply } from "./follow-up";
import { gateTools, temporarilyBusy } from "./policy";
import { label } from "./reader-label";

// A malformed page cannot establish an empty result or a complete list.
const page = z.strictObject({
  items: z
    .array(
      z
        .string()
        .min(1)
        .max(256)
        .regex(
          /^[\p{L}\p{M}\p{N}\p{Extended_Pictographic}\p{Emoji_Modifier} “”…·#.,'()–_&!+%-]+$/u,
        ),
    )
    .max(5),
  more: z.boolean(),
});

const anchoredPage = page.extend({
  items: page.shape.items.length(5),
  more: z.literal(true),
});
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const neonPage = anchoredPage.extend({ neonAnchor: digest });
const pgVersions = z.array(neonPgVersion).max(5);
const firstVersions = neonPage.extend({ pgVersions: pgVersions.length(5) });
const versionPage = page
  .extend({ pgVersions })
  .refine((data) => data.items.length === data.pgVersions.length);
const granolaPage = anchoredPage.extend({ granolaAnchor: digest });
const stripePage = anchoredPage.extend({ stripeAnchor: digest });
const higgsfieldStatusPage = page.or(higgsfieldWarningPage);
const followUpHiggsfield = higgsfieldStatus.extract([
  "queued",
  "in_progress",
  "completed",
]);
type PreviousHiggsfield = z.infer<typeof followUpHiggsfield>;

function expirySpan(minutes: number, hi: boolean) {
  const hours = minutes % 60 === 0;
  const amount = hours ? minutes / 60 : minutes;
  if (hi) return amount + (hours ? " ghante" : " minute");
  return amount + (hours ? " hour" : " minute") + (amount === 1 ? "" : "s");
}

function expiryAnswer(
  expiresAt: string | null,
  timeZone: string,
  hi: boolean,
  windowMinutes?: number,
) {
  if (!expiresAt)
    return hi
      ? "Higgsfield ne abhi expiry time nahi diya hai."
      : "The expiry time is unavailable from Higgsfield.";
  const expiry = new Date(expiresAt);
  const stamp = expiry.toLocaleString("en-US", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    ...(windowMinutes && expiry.getMilliseconds()
      ? { fractionalSecondDigits: 3 as const }
      : {}),
    timeZoneName: "shortOffset",
  });
  // Compare instants before rounding, even when a local hour repeats.
  const remaining = +expiry - Date.now();
  if (remaining <= 0)
    return hi
      ? `Expiry time beet gaya hai (${stamp}).`
      : `The reported expiry time has passed (${stamp}).`;
  const deadline = hi
    ? `Request data ${stamp} par expire hoga. Uske baad output links kaam nahi karenge.`
    : `Request data expires on ${stamp}. Any output links will stop working then.`;
  if (!windowMinutes) return deadline;
  const span = expirySpan(windowMinutes, hi);
  const within = remaining <= windowMinutes * 60_000;
  const decision = hi
    ? within
      ? `Haan, ${span} ke andar.`
      : `Nahi, ${span} ke baad.`
    : within
      ? `Yes, within ${span}.`
      : `No, after ${span}.`;
  return decision + " " + deadline;
}

function expiryPrompt(hi: boolean, windowMinutes?: number) {
  if (!windowMinutes)
    return hi
      ? "Meri Higgsfield request kab expire hogi?"
      : "When does my Higgsfield request expire?";
  const span = expirySpan(windowMinutes, hi);
  return hi
    ? `Kya meri Higgsfield request agle ${span} mein expire hogi?`
    : `Will my Higgsfield request expire within ${span}?`;
}

const completionAnswers = {
  queued: {
    en: "Not yet. It’s still in the queue.",
    hi: "Abhi nahi. Request queue mein hai.",
  },
  in_progress: {
    en: "Not yet. It’s processing.",
    hi: "Abhi nahi. Processing chal rahi hai.",
  },
  completed: {
    en: "Yes, it’s complete.",
    hi: "Haan, request complete ho gayi.",
  },
  failed: { en: "No, the request failed.", hi: "Nahi, request fail ho gayi." },
  canceled: {
    en: "No, the request was canceled.",
    hi: "Nahi, request cancel ho gayi.",
  },
  nsfw: {
    en: "No, Higgsfield marked it NSFW.",
    hi: "Nahi, Higgsfield ne NSFW mark kiya.",
  },
};

// Only accept the reader's closed set of recovery hints after the account
// check. Never display provider messages or arbitrary Retry-After strings.
const failure: z.ZodType<CloudFailure> = z.union([
  z.strictObject({ failure: z.enum(["ambiguous_project", "ambiguous_zone"]) }),
  z.strictObject({ failure: z.enum(["unauthorized", "forbidden"]) }),
  z.strictObject({
    failure: z.enum(["rate_limited", "unavailable"]),
    retryMinutes: z.int().min(1).max(1440).optional(),
  }),
]);

function recoveryHint(problem: CloudFailure, hi: boolean, region?: string) {
  switch (problem.failure) {
    case "ambiguous_zone":
      return hi
        ? "Ye domain ek se zyada accounts mein hai. Dashboard ki account ID se poochho “Cloudflare account <ID> mein zone <domain> ka status batao”. Key mat bhejo."
        : "This domain appears in multiple accounts. Use the account ID from your dashboard in “Check my Cloudflare zone <domain> in account <ID>”. Never paste a key.";
    case "ambiguous_project":
      if (region)
        return hi
          ? "Is region mein is naam ke ek se zyada projects hain. Dashboard se project ref lekar “Supabase project ref <ref> ka status batao” likho. Key mat bhejo."
          : "Multiple projects in this region have the same name. Use the project ref from your dashboard in “Check my Supabase project ref <ref> status”. Never paste a key.";
      return hi
        ? 'Is naam ke ek se zyada projects hain. Region bhi likho, jaise “Mumbai wale Supabase project "My App" ka status dikhao”.'
        : 'Several projects have the same name. Include a region, like “Check my Supabase project "My App" status in Mumbai”.';
    case "unauthorized":
      return hi
        ? "Service ne authentication reject kar diya. Web par Connectors mein saved key check karo. Key chat mein mat bhejo."
        : "The service rejected authentication. Check the saved key under Connectors on the web. Keep keys out of chat.";
    case "forbidden":
      return hi
        ? "Service ne request allow nahi ki. Connected account ka read access check karo."
        : "The service denied this request. Check the connected account’s read access for this resource.";
    case "rate_limited":
    case "unavailable": {
      const busy = problem.failure === "rate_limited";
      const minutes = problem.retryMinutes;
      if (hi) {
        const reason = busy
          ? "Rate limit aa gayi hai."
          : "Service abhi available nahi hai.";
        return minutes
          ? `${reason} Kam se kam ${minutes} minute baad phir se poochho.`
          : `${reason} Baad mein phir se poochho.`;
      }
      const reason = busy
        ? "Too many requests."
        : "The service is temporarily unavailable.";
      return minutes
        ? `${reason} Wait at least ${minutes} minute${minutes === 1 ? "" : "s"} before asking again.`
        : `${reason} Try again later.`;
    }
  }
}

function projectNamesHint(prompt: string, hi: boolean) {
  return hi
    ? `Matching projects ke naam dekhne ke liye “${prompt}” likho.`
    : `For matching project names, ask “${prompt}”.`;
}

function formatNeonMatches(
  {
    matches,
    total,
    atLeast,
  }: { matches: number; total: number; atLeast: boolean },
  hi: boolean,
) {
  if (!atLeast) return "Total · " + matches;
  // No match in a bounded prefix does not rule out later projects.
  if (!matches)
    return hi
      ? `Sirf pehle ${total} projects check hue. Inmein koi match nahi mila.`
      : `No match in the first ${total} projects. More projects may exist.`;
  return hi
    ? `Kam se kam ${matches}. Sirf pehle ${total} projects check hue.`
    : `At least ${matches}. Only the first ${total} projects were checked.`;
}

function formatProjectSummary(
  heading: string,
  { total, counts, region }: z.infer<typeof supabaseStatusSummary>,
  hi: boolean,
) {
  const lines = [heading, "Total · " + total];
  if (!total) {
    lines.push(
      hi
        ? "Is connection se koi matching project nahi mila."
        : "No matching projects visible to this connection.",
    );
  } else {
    // Keep the provider's exact states. Inactive or transitioning projects
    // do not necessarily indicate an outage.
    const states = Object.entries(counts).sort(
      ([a], [b]) =>
        Number(a === "ACTIVE_HEALTHY") - Number(b === "ACTIVE_HEALTHY") ||
        a.localeCompare(b),
    );
    for (const [state, count] of states)
      lines.push("• " + state + " · " + count);
    const filter = supabaseFailureStates.some((state) => counts[state])
      ? counts.ACTIVE_UNHEALTHY
        ? supabaseIssueFilter
        : supabaseFailureFilter
      : counts.ACTIVE_UNHEALTHY
        ? "ACTIVE_UNHEALTHY"
        : undefined;
    const prompt = cloudPageExample("supabase", 1, hi, {
      ...(filter ? { projectStatus: filter } : { statuses: true as const }),
      region: region ?? undefined,
    });
    lines.push(projectNamesHint(prompt, hi));
  }
  return lines.join("\n\n");
}

type Chat = {
  userId: string;
  conversationId: string;
  incomingId: string;
  timeZone?: string;
};
type NoteDay = {
  period: "today" | "yesterday";
  at: string;
  timeZone: string;
};

function nextPageHint(subject: string, hi: boolean) {
  return hi
    ? `Agle 5 dekhne ke liye 15 minute ke andar agle message mein “Agle 5 ${subject} dikhao” likho.`
    : `For the next five, ask “Show the next 5 ${subject}” as your next message within 15 minutes.`;
}

function zonePauseAnswer(paused: boolean, hi: boolean) {
  if (paused)
    return hi
      ? "Cloudflare paused hai. Is zone ki setting DNS-only hai."
      : "Cloudflare is paused. The zone is set to DNS only.";
  return hi
    ? "Is zone par Cloudflare paused nahi hai."
    : "Cloudflare is not paused for this zone.";
}

function statusComparison(previous: string, current: string, hi: boolean) {
  if (previous === current)
    return hi
      ? "Pichhli baar bhi yahi status tha."
      : "Same status as the last check.";
  return hi ? `Pichhli baar ${previous} tha.` : `Changed from ${previous}.`;
}

type IncidentState = (typeof pagerDutyStatuses)[number];
type Continuation =
  | { plugin: "pagerdutyIncident"; anchor: IncidentState }
  | { plugin: "supabaseRef"; anchor: SupabaseProjectState }
  | { plugin: "supabase"; anchor: string; scope: CloudInput }
  | { plugin: "cloudflare"; anchor: string }
  | { plugin: "stripe"; anchor: string }
  | { plugin: "sentry"; anchor: string; region?: CloudInput["sentryRegion"] }
  | { plugin: "pagerduty"; anchor: string; scope: CloudInput }
  | { plugin: "neon"; anchor: string; versions?: true }
  | { plugin: "granola"; anchor: string; day?: NoteDay };
const pendingTags = {
  supabase: "supabase-count:v1:",
  supabaseRef: "supabase-ref:v1:",
  cloudflare: "cloudflare-paused-next:v1:",
  higgsfield: "higgsfield-pending:v1:",
  neon: "neon-next:v1:",
  granola: "granola-next:v1:",
  stripe: "stripe-next:v1:",
  sentry: "sentry-next:v1:",
  pagerduty: "pagerduty-next:v1:",
  pagerdutyIncident: "pagerduty-incident:v1:",
};

// Bind the pending reply to the original question and current connection.
// Dated pages also retain the original clock and zone. Neither a provider
// cursor nor note text belongs in the continuation.
function pendingCursor(
  chat: Chat,
  messageId: string,
  scope: string,
  answer: string,
  account: string,
  continuation?: Continuation,
) {
  const fields = [
    chat.userId,
    chat.conversationId,
    messageId,
    scope,
    answer,
    account,
  ];
  if (continuation) fields.push(continuation.anchor);
  if (continuation?.plugin === "supabase")
    fields.push(
      continuation.scope.region ?? "",
      continuation.scope.projectStatus ?? "",
    );
  if (continuation?.plugin === "pagerduty")
    fields.push(
      continuation.scope.incidentStatus ?? "",
      continuation.scope.incidentUrgency ?? "",
    );
  if (continuation?.plugin === "sentry") fields.push(continuation.region ?? "");
  if (continuation?.plugin === "neon" && continuation.versions)
    fields.push("pg_version");
  let tag = continuation
    ? pendingTags[continuation.plugin] + continuation.anchor + ":"
    : pendingTags.higgsfield;
  if (continuation?.plugin === "granola" && continuation.day) {
    const { period, at, timeZone } = continuation.day;
    fields.push(period, at, timeZone);
    tag += at + "|" + timeZone + "|";
  }
  return (
    tag + createHash("sha256").update(JSON.stringify(fields)).digest("hex")
  );
}

async function claimPendingRequest(
  chat: Chat,
  account: string,
  plugin: keyof typeof pendingTags,
  expiry: boolean,
): Promise<
  | {
      input: CloudInput;
      day?: NoteDay;
      previousStatus?: PreviousHiggsfield;
      previousProjectStatus?: SupabaseProjectState;
      previousIncidentStatus?: IncidentState;
    }
  | undefined
> {
  const { userId, conversationId, incomingId } = chat;
  const tag = pendingTags[plugin];
  const last = await previousReply(db, userId, conversationId, incomingId);
  if (
    last?.role !== "assistant" ||
    last.expired ||
    !last.requestId ||
    !last.cursor?.startsWith(tag)
  )
    return;
  const original = cloudTurn(last.requestContent ?? "");
  const expectedPlugin =
    plugin === "supabaseRef"
      ? "supabase"
      : plugin === "pagerdutyIncident"
        ? "pagerduty"
        : plugin;
  if (
    !original ||
    !("plugin" in original) ||
    original.plugin !== expectedPlugin
  )
    return;
  const input: CloudInput = {};
  let continuation: Continuation | undefined;
  let day: NoteDay | undefined;
  let previousStatus: PreviousHiggsfield | undefined;
  let previousProjectStatus: SupabaseProjectState | undefined;
  let previousIncidentStatus: IncidentState | undefined;
  if (plugin === "pagerdutyIncident") {
    // A list, even with a single incident, never selects a number to recheck.
    if (
      original.plugin !== "pagerduty" ||
      original.incidentNumber === undefined
    )
      return;
    previousIncidentStatus = z
      .enum(pagerDutyStatuses)
      .safeParse(last.cursor.slice(tag.length).split(":", 1)[0]).data;
    if (!previousIncidentStatus) return;
    input.incidentNumber = original.incidentNumber;
    continuation = { plugin, anchor: previousIncidentStatus };
  } else if (plugin === "supabaseRef") {
    // A count, name or position can never identify the project to recheck.
    if (original.plugin !== "supabase" || !original.projectRef) return;
    previousProjectStatus = supabaseProjectStatus.safeParse(
      last.cursor.slice(tag.length).split(":", 1)[0],
    ).data;
    if (!previousProjectStatus) return;
    input.projectRef = original.projectRef;
    continuation = { plugin, anchor: previousProjectStatus };
  } else if (original.plugin === "supabase" && original.supabaseCount) {
    const anchor = last.cursor.slice(tag.length, tag.length + 64);
    if (!digest.safeParse(anchor).success) return;
    input.supabaseAnchor = anchor;
    if (original.region) input.region = original.region;
    if (original.projectStatus) input.projectStatus = original.projectStatus;
    continuation = { plugin: "supabase", anchor, scope: input };
  } else if (
    ((original.plugin === "neon" &&
      !original.neonCount &&
      !original.neonVersionCounts &&
      !original.neonRegionCounts) ||
      (original.plugin === "cloudflare" && original.zonePauseList) ||
      original.plugin === "granola" ||
      original.plugin === "sentry" ||
      (original.plugin === "pagerduty" &&
        original.incidentNumber === undefined) ||
      (original.plugin === "stripe" && !original.stripeProductId)) &&
    !original.next
  ) {
    const anchor = last.cursor.slice(tag.length, tag.length + 64);
    if (!digest.safeParse(anchor).success) return;
    if (original.plugin === "cloudflare") {
      continuation = { plugin: "cloudflare", anchor };
      input.zonePauseAnchor = anchor;
      if (original.zoneAccountId) input.zoneAccountId = original.zoneAccountId;
    } else if (original.plugin === "pagerduty") {
      input.incidentAnchor = anchor;
      if (original.incidentStatus)
        input.incidentStatus = original.incidentStatus;
      if (original.incidentUrgency)
        input.incidentUrgency = original.incidentUrgency;
      continuation = { plugin: "pagerduty", anchor, scope: input };
    } else if (original.plugin === "sentry") {
      input.sentryAnchor = anchor;
      if (original.sentryRegion) input.sentryRegion = original.sentryRegion;
      continuation = { plugin: "sentry", anchor, region: input.sentryRegion };
    } else if (original.plugin === "stripe") {
      continuation = { plugin: "stripe", anchor };
      input.stripeAnchor = anchor;
    } else if (original.plugin === "granola") {
      if (original.period) {
        const [stamp, name] = last.cursor
          .slice(tag.length + anchor.length + 1)
          .split("|");
        const at = z.iso.datetime({ precision: 3 }).safeParse(stamp).data;
        const timeZone = zone.safeParse(name).data;
        if (!at || !timeZone) return;
        day = { period: original.period, at, timeZone };
      }
      continuation = { plugin: "granola", anchor, day };
      input.granolaAnchor = anchor;
    } else {
      continuation = {
        plugin: "neon",
        anchor,
        versions: original.neonVersions,
      };
      input.neonAnchor = anchor;
      if (original.search) input.search = original.search;
      if (original.neonVersions) input.neonVersions = true;
    }
  } else if ("requestId" in original) {
    // The existing cursor binds the entire reply, including this first line.
    // Keep the previous status local. Only the UUID belongs in the GET.
    previousStatus = followUpHiggsfield.options.find((state) =>
      last.content.startsWith(
        cloudPrefix + cloudSubjects.higgsfield + " · " + state + "\n\n",
      ),
    );
    // Completed jobs only offer an expiry lookup, never a status refresh.
    if (
      !previousStatus ||
      (previousStatus === "completed" && (!expiry || original.expiry))
    )
      return;
    input.requestId = original.requestId;
  } else return;
  if (
    last.cursor !==
    pendingCursor(
      chat,
      last.requestId,
      input.requestId ??
        input.projectRef ??
        input.incidentNumber?.toString() ??
        input.search ??
        input.zoneAccountId ??
        "",
      last.content,
      account,
      continuation,
    )
  )
    return;

  // Spend the single follow-up before contacting the provider, even on failure.
  const claimed = await db.chatMessage.updateMany({
    where: {
      id: last.id,
      conversationId,
      role: "assistant",
      summaryAfterId: last.cursor,
    },
    data: { summaryAfterId: null },
  });
  if (claimed.count === 1)
    return {
      input,
      day,
      previousStatus,
      previousProjectStatus,
      previousIncidentStatus,
    };
}

export async function readCloud(chat: Chat, request: CloudTurn) {
  const { userId } = chat;
  if ("clarification" in request) return request.clarification;
  const { plugin, hinglish: hi } = request;
  const numbered = plugin === "cloudflare" || plugin === "supabase";
  const requestedPage = numbered ? request.page : undefined;
  const zoneName = plugin === "cloudflare" ? request.zoneName : undefined;
  const zoneNameservers = plugin === "cloudflare" && request.zoneNameservers;
  const zonePause = plugin === "cloudflare" && request.zonePause;
  const zoneSetup = zoneNameservers === "withStatusAndPause";
  const withStatus =
    zoneSetup || zoneNameservers === "withStatus" || zonePause === "withStatus";
  const zoneStatus = plugin === "cloudflare" ? request.status : undefined;
  const zoneCount = plugin === "cloudflare" && request.zoneCount;
  const zonePauseCount = plugin === "cloudflare" && request.zonePauseCount;
  const zonePauseList = plugin === "cloudflare" && request.zonePauseList;
  const pauseReport = zonePauseCount ?? zonePauseList;
  const zoneSummary = plugin === "cloudflare" && request.zoneSummary;
  const requestedIncident =
    plugin === "pagerduty" ? request.incidentNumber : undefined;
  const recheckIncident = plugin === "pagerduty" && request.recheckIncident;
  const stripeProductId =
    plugin === "stripe" ? request.stripeProductId : undefined;
  const countedProjects = plugin === "supabase" && request.countedProjects;
  const statuses = plugin === "supabase" && request.statuses;
  const summary = plugin === "supabase" && request.summary;
  const supabaseCount = plugin === "supabase" && request.supabaseCount;
  const supabaseByRegion =
    plugin === "supabase" && request.supabaseRegionCounts;
  const projectName = plugin === "supabase" ? request.projectName : undefined;
  const requestedRef = plugin === "supabase" ? request.projectRef : undefined;
  const recheckProject = plugin === "supabase" && request.recheckProject;
  const neonByRegion = plugin === "neon" && request.neonRegionCounts;
  const neonByVersion = plugin === "neon" && request.neonVersionCounts;
  const neonBreakdown = neonByRegion ?? neonByVersion;
  const neonRegion = plugin === "neon" ? request.neonRegion : undefined;
  const neonMajor = plugin === "neon" ? request.neonMajor : undefined;
  const neonCount = plugin === "neon" && request.neonCount;
  const paged =
    (plugin === "cloudflare" && request.zonePauseList === true) ||
    plugin === "neon" ||
    plugin === "granola" ||
    plugin === "sentry" ||
    (plugin === "pagerduty" &&
      requestedIncident === undefined &&
      !recheckIncident) ||
    (plugin === "stripe" && !stripeProductId);
  const nextPage = paged && request.next;
  const restartHints: Partial<Record<keyof typeof cloudSubjects, string>> = {
    stripe: hi
      ? "Active Stripe products ki list dobara poochho."
      : "Ask for the active Stripe products again.",
    cloudflare: hi
      ? "Paused Cloudflare zones ki list dobara poochho."
      : "Ask for the paused Cloudflare zones again.",
    pagerduty: hi
      ? "PagerDuty incidents dobara poochho."
      : "Ask for the PagerDuty incidents again.",
    sentry: hi
      ? "Sentry organizations dobara poochho."
      : "Ask for the Sentry organizations again.",
  };
  const listRestart = restartHints[plugin];
  const restart = listRestart
    ? (hi
        ? "Agla page verify nahi hua. "
        : "I couldn’t verify the next page. ") + listRestart
    : plugin === "granola"
      ? hi
        ? "Agla page verify nahi hua. Granola notes dobara poochho."
        : "I couldn’t verify the next page. Ask for the Granola notes again."
      : hi
        ? "Agla page verify nahi hua. Neon ki list ya search dobara poochho."
        : "I couldn’t verify the next page. Ask for the Neon list or search again.";
  // Capture the request clock before checking the connection. Even that
  // first lookup could finish on the other side of local midnight.
  const requestedDay =
    plugin === "granola" && request.period
      ? {
          period: request.period,
          at: new Date().toISOString(),
          timeZone: chat.timeZone ?? "UTC",
        }
      : undefined;
  const personal = userId && userId !== "default" && !userId.startsWith("org:");
  const needsAccount =
    plugin === "higgsfield" ||
    plugin === "pagerduty" ||
    paged ||
    requestedRef !== undefined ||
    (recheckProject ?? supabaseCount ?? countedProjects);
  const account =
    personal && needsAccount
      ? await accountKey(userId, plugin).catch(() => undefined)
      : undefined;
  const prior =
    account &&
    (countedProjects ||
      recheckProject ||
      recheckIncident ||
      nextPage ||
      (plugin === "higgsfield" && "recheck" in request))
      ? await claimPendingRequest(
          chat,
          account,
          recheckProject
            ? "supabaseRef"
            : recheckIncident
              ? "pagerdutyIncident"
              : plugin,
          plugin === "higgsfield" && request.expiry === true,
        )
      : undefined;
  if (nextPage && !prior) return restart;
  const recount = hi
    ? "Wahi projects verify nahi hue. Supabase ka count dobara poochho."
    : "I couldn’t verify the same projects. Ask for the Supabase count again.";
  if (countedProjects && !prior?.input.supabaseAnchor) return recount;
  if (
    recheckProject &&
    (!prior?.input.projectRef || !prior.previousProjectStatus)
  )
    return hi
      ? "Pichhla status verify nahi hua. Supabase project ref ke saath status dobara poochho."
      : "I couldn’t verify the previous status. Check again with the Supabase project ref.";
  if (
    recheckIncident &&
    (prior?.input.incidentNumber === undefined || !prior.previousIncidentStatus)
  )
    return hi
      ? "Pichhla status verify nahi hua. PagerDuty incident number ke saath status dobara poochho."
      : "I couldn’t verify the previous status. Check again with the PagerDuty incident number.";
  const input: CloudInput = prior?.input ?? {};
  const incidentNumber = recheckIncident
    ? input.incidentNumber
    : requestedIncident;
  const projectRef = recheckProject ? input.projectRef : requestedRef;
  const sentryRegion =
    plugin === "sentry"
      ? nextPage
        ? input.sentryRegion
        : request.sentryRegion
      : undefined;
  const { incidentStatus, incidentUrgency } =
    plugin === "pagerduty" ? (nextPage ? input : request) : {};
  const { region, projectStatus } =
    plugin === "supabase" ? (countedProjects ? input : request) : {};
  const zoneAccountId =
    plugin === "cloudflare"
      ? nextPage
        ? input.zoneAccountId
        : request.zoneAccountId
      : undefined;
  const neonVersions =
    plugin === "neon"
      ? (input.neonVersions ?? request.neonVersions)
      : undefined;
  const search =
    plugin === "neon" ? (input.search ?? request.search) : undefined;
  // A follow-up can arrive after midnight or from a different device.
  const noteDay = prior?.day ?? requestedDay;
  const day =
    noteDay &&
    recapWindow(noteDay.period, new Date(noteDay.at), noteDay.timeZone);
  // Reuse local calendar boundaries. Today's inclusive cutoff becomes an
  // exclusive instant so the adapter can check both dates the same way.
  const granolaWindow = day && {
    start: day.gte.toISOString(),
    end: (day.lt ?? new Date(+day.lte + 1)).toISOString(),
  };
  let subject: string = cloudSubjects[plugin];
  if (day && noteDay)
    subject +=
      " · " +
      new Intl.DateTimeFormat("en-CA", { timeZone: noteDay.timeZone }).format(
        day.gte,
      ) +
      " · " +
      noteDay.timeZone;
  if (search !== undefined) subject = "Neon project matches";
  if (neonVersions) subject = "Neon projects · PostgreSQL versions";
  if (neonBreakdown) {
    const scope =
      search === undefined ? "Neon projects" : "Matching Neon projects";
    subject = scope + (neonByVersion ? " by PostgreSQL version" : " by region");
  }
  if (neonCount)
    subject =
      search === undefined ? "Neon project count" : "Matching Neon projects";
  if (neonMajor) subject += " · PostgreSQL " + neonMajor;
  if (neonRegion) subject += " · " + neonRegion;
  if (statuses) subject = supabaseStatuses;
  if (summary) subject = "Supabase project status summary";
  if (supabaseCount) subject = "Supabase project count";
  if (supabaseByRegion) subject = "Supabase projects by region";
  if (projectName !== undefined || projectRef !== undefined)
    subject = "Supabase project status";
  if (zoneName !== undefined) subject = "Cloudflare zone status";
  if (zonePause)
    subject = withStatus
      ? "Cloudflare zone status and pause state"
      : "Cloudflare zone pause";
  if (zoneSetup)
    subject = "Cloudflare zone status, pause state and assigned nameservers";
  else if (zoneNameservers)
    subject = withStatus
      ? "Cloudflare zone status and assigned nameservers"
      : "Cloudflare assigned nameservers";
  if (zoneCount)
    subject = zoneAccountId
      ? "Cloudflare account zone count"
      : "Cloudflare zone count";
  if (pauseReport)
    subject = zoneAccountId
      ? "Paused Cloudflare zones in this account"
      : "Paused Cloudflare zones";
  if (zoneSummary)
    subject = zoneAccountId
      ? "Cloudflare account zones by status"
      : "Cloudflare zones by status";
  if (incidentNumber !== undefined) subject = "PagerDuty incident status";
  if (stripeProductId !== undefined) subject = "Stripe product status";
  const heading =
    subject +
    (zoneStatus ? " · " + zoneStatus : "") +
    (sentryRegion ? " · " + sentryRegion : "") +
    (incidentStatus ? " · " + incidentStatus : "") +
    (incidentUrgency ? " · " + incidentUrgency + " urgency" : "") +
    (projectStatus ? " · " + projectStatus : "") +
    (region ? " · " + region : "") +
    (requestedPage ? " · Page " + requestedPage : "");
  let unavailable =
    incidentNumber !== undefined
      ? hi
        ? "PagerDuty incident status verify nahi hua. Incident number aur web par Connectors mein read access check karo."
        : "I couldn’t verify the PagerDuty incident status. Check the incident number and read access under Connectors on the web."
      : hi
        ? heading +
          " verify nahi hue. Web par Connectors mein connection aur read permission check karo."
        : "I couldn’t verify " +
          heading +
          ". Check the connection and read access under Connectors on the web.";
  if (zoneNameservers)
    unavailable = hi
      ? "Cloudflare nameservers verify nahi hue. Sirf full zones ke standard ya advanced nameservers dikhte hain. Web par Connectors mein Zone Read access check karo."
      : "I couldn’t verify the Cloudflare nameservers. Only standard or advanced nameservers on full zones are supported. Check Zone Read access in web Connectors.";
  if (stripeProductId !== undefined)
    unavailable = hi
      ? "Stripe product status verify nahi hua. Stripe Dashboard mein product ID, account mode aur Products Read permission check karo. Web par Connectors mein connection bhi dekho."
      : "I couldn’t verify the Stripe product status. Check the product ID, account mode and Products Read permission in the Stripe Dashboard, then check the connection in web Connectors.";
  if (!personal || (needsAccount && !account)) return unavailable;

  // No model-selected tools or arguments. gateTools checks the binding before
  // and after the fetch, including disconnects while the response is in flight.
  if (plugin === "higgsfield" && account) {
    if (request.expiry) input.higgsfieldExpiry = true;
    if ("requestId" in request) input.requestId = request.requestId;
    else if (!input.requestId || !prior?.previousStatus) {
      if (request.expiry)
        return hi
          ? "Expiry check nahi hui. Higgsfield request ki UUID ke saath expiry dobara poochho."
          : "I didn’t check the expiry. Ask again with the Higgsfield request UUID.";
      return hi
        ? "Higgsfield check nahi kiya. Request ki UUID ke saath status dobara poochho."
        : "I didn’t check Higgsfield. Ask for the status again with the request UUID.";
    }
  }
  if (requestedPage !== undefined) input.page = requestedPage;
  if (zoneName !== undefined) input.zoneName = zoneName;
  if (zoneNameservers) input.zoneNameservers = zoneNameservers;
  if (zonePause) input.zonePause = zonePause;
  if (zoneAccountId !== undefined) input.zoneAccountId = zoneAccountId;
  if (zoneStatus) input.status = zoneStatus;
  if (zoneCount) input.zoneCount = true;
  if (zonePauseCount) input.zonePauseCount = true;
  if (zonePauseList) input.zonePauseList = true;
  if (zoneSummary) input.zoneSummary = true;
  if (sentryRegion) input.sentryRegion = sentryRegion;
  if (incidentStatus) input.incidentStatus = incidentStatus;
  if (incidentUrgency) input.incidentUrgency = incidentUrgency;
  if (incidentNumber !== undefined) input.incidentNumber = incidentNumber;
  if (stripeProductId !== undefined) input.stripeProductId = stripeProductId;
  if (region !== undefined) input.region = region;
  if (projectStatus) input.projectStatus = projectStatus;
  if (statuses) input.statuses = true;
  if (summary) input.summary = true;
  if (supabaseCount) input.supabaseCount = true;
  if (supabaseByRegion) input.supabaseRegionCounts = true;
  if (projectName !== undefined) input.projectName = projectName;
  if (projectRef !== undefined) input.projectRef = projectRef;
  if (neonByRegion) input.neonRegionCounts = true;
  if (neonByVersion) input.neonVersionCounts = true;
  if (neonMajor) input.neonMajor = neonMajor;
  if (neonRegion) input.neonRegion = neonRegion;
  if (neonCount) input.neonCount = true;
  if (neonVersions) input.neonVersions = true;
  if (search !== undefined) input.search = search;
  if (granolaWindow) input.granolaWindow = granolaWindow;
  // Both pages must echo the same date bounds, including the exact cutoff.
  const bounds = granolaWindow
    ? z.strictObject({
        start: z.literal(granolaWindow.start),
        end: z.literal(granolaWindow.end),
      })
    : undefined;
  const sentryScope = sentryRegion
    ? { sentryRegion: z.literal(sentryRegion) }
    : {};
  const incidentScope = () => ({
    incidentStatus: z.literal(incidentStatus ?? null),
    incidentUrgency: z.literal(incidentUrgency ?? null),
  });
  const expectedPage =
    incidentUrgency || input.incidentAnchor
      ? page.extend({
          ...incidentScope(),
          ...(input.incidentAnchor && {
            incidentAnchor: z.literal(input.incidentAnchor),
            incidentOffset: z.literal(5),
          }),
        })
      : bounds
        ? page.extend({ granolaWindow: bounds })
        : plugin === "sentry"
          ? page.extend({
              ...sentryScope,
              ...(input.sentryAnchor && {
                sentryAnchor: z.literal(input.sentryAnchor),
                sentryOffset: z.literal(5),
              }),
            })
          : input.supabaseAnchor
            ? page.extend({ supabaseAnchor: z.literal(input.supabaseAnchor) })
            : page;
  const firstNotes = bounds
    ? granolaPage.extend({ granolaWindow: bounds })
    : granolaPage;
  const reader = tool({
    inputSchema: z.strictObject({}),
    execute: async () => getCloudTenant(userId, plugin).api.items.list(input),
  });
  const allowed = gateTools(
    { [plugin]: reader },
    userId,
    null,
    true,
    account ? { [plugin]: account } : undefined,
  );
  const result: unknown = await allowed[plugin]?.execute?.(
    {},
    { toolCallId: plugin, messages: [] },
  );
  if (temporarilyBusy(result)) return heading + (hi
    ? " · Abhi busy hai. Thodi der baad phir poochho."
    : " · The service is busy. Please try again later.");
  function firstPage() {
    if (nextPage) return;
    if (plugin === "sentry")
      return anchoredPage
        .extend({ ...sentryScope, sentryAnchor: digest })
        .safeParse(result).data;
    if (plugin === "pagerduty" && incidentNumber === undefined)
      return anchoredPage
        .extend({ ...incidentScope(), incidentAnchor: digest })
        .safeParse(result).data;
    if (plugin === "neon" && !neonBreakdown && !neonCount)
      return (neonVersions ? firstVersions : neonPage).safeParse(result).data;
    if (plugin === "granola") return firstNotes.safeParse(result).data;
    if (plugin === "stripe" && !stripeProductId)
      return stripePage.safeParse(result).data;
  }
  const first = firstPage();
  const noZone = () =>
    heading +
    (hi
      ? " · Is connection se koi matching zone nahi mila."
      : " · No matching zone visible to this connection.");
  if (zoneNameservers) {
    const schema = zoneSetup
      ? cloudflareZoneSetup
      : withStatus
        ? cloudflareNameserversWithStatus
        : cloudflareNameservers;
    const report = schema.safeParse(result).data;
    if (report) {
      if (
        report.zoneName !== zoneName ||
        report.zoneAccountId !== zoneAccountId
      )
        return unavailable;
      if (!report.nameservers) return noZone();
      const note = hi
        ? "Registrar par delegation verify nahi kiya hai."
        : "Registrar delegation not verified.";
      const status =
        "status" in report && typeof report.status === "string"
          ? report.status
          : null;
      const guidance =
        status === "pending"
          ? hi
            ? "Registrar ke nameservers se compare karo. Cloudflare verification mein waqt lag sakta hai."
            : "Compare these with the nameservers at your registrar. Cloudflare verification can take time."
          : "";
      return [
        status ? heading + " · " + status : heading,
        "paused" in report && typeof report.paused === "boolean"
          ? zonePauseAnswer(report.paused, hi)
          : "",
        report.nameservers.join("\n"),
        guidance,
        note,
      ]
        .filter(Boolean)
        .join("\n\n");
    }
  } else if (zonePause) {
    const schema = withStatus
      ? cloudflareZonePauseWithStatus
      : cloudflareZonePause;
    const report = schema.safeParse(result).data;
    if (report) {
      if (
        report.zoneAccountId !== zoneAccountId ||
        report.zoneName !== zoneName
      )
        return unavailable;
      if (report.paused === null) return noZone();
      const status =
        "status" in report && typeof report.status === "string"
          ? report.status
          : null;
      const answer = zonePauseAnswer(report.paused, hi);
      return status
        ? heading + " · " + status + "\n\n" + answer
        : heading + " · " + answer;
    }
  } else if (zoneAccountId !== undefined && zoneName !== undefined) {
    const report = cloudflareAccountZone.safeParse(result).data;
    if (report) {
      if (
        report.zoneAccountId !== zoneAccountId ||
        report.zoneName !== zoneName
      )
        return unavailable;
      return report.status ? heading + " · " + report.status : noZone();
    }
  }
  const noProject = () =>
    heading +
    (hi
      ? " · Is connection se koi matching project nahi mila."
      : " · No matching project visible to this connection.");
  if (projectRef !== undefined) {
    const report = supabaseProjectByRef.safeParse(result).data;
    if (report) {
      if (report.projectRef !== projectRef) return unavailable;
      const { project } = report;
      if (!project) return noProject();
      const status = heading + " · " + project.region + " · " + project.status;
      if (prior?.previousProjectStatus)
        return (
          status +
          "\n\n" +
          statusComparison(prior.previousProjectStatus, project.status, hi)
        );
      if (!account) return unavailable;
      const text =
        status +
        "\n\n" +
        (hi
          ? "15 minute ke andar agle message mein ek baar “Mere Supabase project ka status badla kya?” poochho."
          : "For one update, ask “Has my Supabase project status changed?” as your next message within 15 minutes.");
      return {
        text,
        cursor: pendingCursor(
          chat,
          chat.incomingId,
          projectRef,
          cloudPrefix + text,
          account,
          { plugin: "supabaseRef", anchor: project.status },
        ),
      };
    }
  }
  if (supabaseCount) {
    const report = supabaseProjectCount.safeParse(result).data;
    if (report) {
      if (
        report.projectStatus !== (projectStatus ?? null) ||
        report.region !== (region ?? null)
      )
        return unavailable;
      const count = heading + "\n\nTotal · " + report.total;
      if (!report.supabaseAnchor || !account) return count;
      const text =
        count +
        "\n\n" +
        (hi
          ? "Naam dekhne ke liye 15 minute ke andar agle message mein “Wahi Supabase projects dikhao” likho."
          : "For names, ask “Show those Supabase projects” as your next message within 15 minutes.");
      return {
        text,
        cursor: pendingCursor(
          chat,
          chat.incomingId,
          "",
          cloudPrefix + text,
          account,
          {
            plugin: "supabase",
            anchor: report.supabaseAnchor,
            scope: input,
          },
        ),
      };
    }
  }
  if (neonBreakdown || supabaseByRegion) {
    const versions =
      search === undefined ? neonVersionCounts : neonMatchVersionCounts;
    const regions =
      search === undefined ? neonRegionCounts : neonMatchRegionCounts;
    const schema = supabaseByRegion
      ? supabaseRegionCounts
      : neonByVersion
        ? versions
        : regions;
    const regional = neonRegion
      ? neonRegionalVersionCounts.safeParse(result).data
      : undefined;
    // A failed regional check must never fall back to organization totals.
    const report = neonRegion ? regional : schema.safeParse(result).data;
    if (report) {
      if (
        search !== undefined &&
        (!("searchDigest" in report) ||
          report.searchDigest !== neonSearchDigest(search))
      )
        return unavailable;
      if (
        "projectStatus" in report &&
        report.projectStatus !== (projectStatus ?? null)
      )
        return unavailable;
      if (regional && regional.neonRegion !== neonRegion) return unavailable;
      const { total } = report;
      const counts =
        "versionCounts" in report ? report.versionCounts : report.counts;
      const intro = regional
        ? formatNeonMatches(regional, hi)
        : "atLeast" in report && report.atLeast
          ? hi
            ? `Kam se kam ${total} projects hain. Neeche sirf pehle ${total} ka count hai.`
            : `At least ${total} projects. Counts below cover only the first ${total}.`
          : `Total · ${total}`;
      const sorted = Object.entries(counts).sort(
        ([a, left], [b, right]) => right - left || a.localeCompare(b, "en"),
      );
      const rows = sorted.map(
        ([code, count]) =>
          (neonByVersion ? "PostgreSQL " : "") + code + " · " + count,
      );
      const answer = heading + "\n\n" + [intro, ...rows].join("\n");
      const firstRegion = sorted[0]?.[0];
      if (!supabaseByRegion || !firstRegion) return answer;
      const prompt = cloudPageExample("supabase", 1, hi, {
        projectStatus,
        region: firstRegion,
      });
      return answer + "\n\n" + projectNamesHint(prompt, hi);
    }
  }
  if (summary) {
    const report = supabaseStatusSummary.safeParse(result).data;
    if (report)
      return report.region === (region ?? null)
        ? formatProjectSummary(heading, report, hi)
        : unavailable;
  }
  if (zoneSummary || pauseReport) {
    const listed = zonePauseList
      ? cloudflareZonePauseList.safeParse(result).data
      : undefined;
    if (
      listed &&
      (!!listed.offset !== !!nextPage ||
        (nextPage && listed.zonePauseAnchor !== input.zonePauseAnchor))
    )
      return nextPage ? restart : unavailable;
    const report = zonePauseList
      ? listed
      : (zonePauseCount ? cloudflareZonePauseCount : cloudflareZoneSummary)
          .safeParse(result).data;
    if (report) {
      if (report.zoneAccountId !== zoneAccountId)
        return nextPage ? restart : unavailable;
      const { checked, partial } = report;
      if ((zoneAccountId || pauseReport) && !checked) return noZone();
      const intro = partial
        ? hi
          ? `Sirf pehle ${checked} zones ka count hai.`
          : `Counts cover only the first ${checked} zones.`
        : `Total · ${checked}`;
      if ("paused" in report) {
        let answer = heading + "\n\n" + intro + "\nPaused · " + report.paused;
        if (!report.paused) return answer;
        if (listed) {
          const { names, offset } = listed;
          if (offset)
            answer +=
              names.length === 1
                ? `\n\nPaused zone #${offset + 1}`
                : `\n\nPaused zones · ${offset + 1}–${offset + names.length}`;
          else if (report.paused > names.length)
            answer += hi
              ? `\n\nPehle ${names.length} paused zones`
              : `\n\nFirst ${names.length} paused zones`;
          answer +=
            "\n\n" + names.map((name) => "• " + label(name, hi)).join("\n");
        }
        answer += hi
          ? "\n\nPaused zones par sirf Cloudflare DNS chal raha hai."
          : "\n\nPaused zones use Cloudflare for DNS only.";
        if (
          listed?.offset &&
          report.paused > listed.offset + listed.names.length
        )
          answer += hi
            ? "\n\nSirf pehle 10 paused zones ke naam dikha sakta hoon."
            : "\n\nOnly the first 10 paused zone names are available here.";
        if (!nextPage && listed?.zonePauseAnchor && account) {
          const text =
            answer + "\n\n" + nextPageHint("paused Cloudflare zones", hi);
          return {
            text,
            cursor: pendingCursor(
              chat,
              chat.incomingId,
              zoneAccountId ?? "",
              cloudPrefix + text,
              account,
              {
                plugin: "cloudflare",
                anchor: listed.zonePauseAnchor,
              },
            ),
          };
        }
        return answer;
      }
      const { counts } = report;
      const rows = cloudflareStatuses
        .filter((state) => !partial || counts[state] > 0)
        .map((state) => state + " · " + counts[state]);
      const answer = heading + "\n\n" + [intro, ...rows].join("\n");
      if (!partial) return answer;
      if (zoneAccountId)
        return (
          answer +
          "\n\n" +
          (hi
            ? "Ek status ke liye poochho “Cloudflare account <ID> mein kitne zones pending hain?”"
            : "For one status, ask “Count pending Cloudflare zones in account <ID>”.")
        );
      return (
        answer +
        "\n\n" +
        (hi
          ? "Ek status alag se poochho, jaise “Mere kitne Cloudflare zones pending hain?”"
          : "To check one status separately, ask “How many of my Cloudflare zones are pending?”")
      );
    }
  }
  if (neonCount && (neonRegion || neonMajor)) {
    const schema = neonMajor ? neonSingleVersionCount : neonSingleRegionCount;
    const report = schema.safeParse(result).data;
    if (report) {
      if (
        report.neonRegion !== neonRegion ||
        ("neonMajor" in report && report.neonMajor !== neonMajor)
      )
        return unavailable;
      return heading + "\n\n" + formatNeonMatches(report, hi);
    }
  } else if (zoneCount || neonCount) {
    const schema = zoneCount
      ? cloudflareZoneCount
      : search === undefined
        ? neonProjectCount
        : neonMatchCount;
    const report = schema.safeParse(result).data;
    if (report) {
      if (
        search !== undefined &&
        (!("searchDigest" in report) ||
          report.searchDigest !== neonSearchDigest(search))
      )
        return unavailable;
      if (
        "status" in report &&
        (report.status !== (zoneStatus ?? null) ||
          report.zoneAccountId !== zoneAccountId)
      )
        return unavailable;
      if (zoneAccountId && !report.total) return noZone();
      const prefix = report.atLeast
        ? hi
          ? "Kam se kam "
          : "At least "
        : "Total · ";
      const answer = heading + "\n\n" + prefix + report.total;
      // The zone list prompt has no account filter.
      if (neonCount || zoneAccountId || !report.total) return answer;
      const prompt = cloudPageExample("cloudflare", 1, hi, input);
      return (
        answer +
        "\n\n" +
        (hi
          ? `Naam dekhne ke liye “${prompt}” likho.`
          : `For zone names, ask “${prompt}”.`)
      );
    }
  }
  if (stripeProductId !== undefined) {
    const report = stripeProductStatus.safeParse(result).data;
    if (report) {
      if (report.stripeProductId !== stripeProductId) return unavailable;
      const state = report.active ? "active" : "inactive";
      const mode = report.livemode ? "live mode" : "test mode";
      return heading + " · " + state + " · " + mode;
    }
  }
  const resultPage =
    plugin === "higgsfield"
      ? input.higgsfieldExpiry
        ? higgsfieldExpiryPage
        : higgsfieldStatusPage
      : neonVersions
        ? versionPage
        : expectedPage;
  // A list of names cannot verify counts or a specific account or ID.
  const data: CloudPage | undefined =
    summary ||
    supabaseCount ||
    supabaseByRegion ||
    neonBreakdown ||
    neonCount ||
    zoneCount ||
    zoneNameservers ||
    zonePause ||
    pauseReport ||
    zoneSummary ||
    stripeProductId !== undefined ||
    projectRef !== undefined ||
    zoneAccountId !== undefined
      ? undefined
      : (first ?? resultPage.safeParse(result).data);
  if (!data) {
    const problem = failure.safeParse(result).data;
    if (
      !problem ||
      (problem.failure === "ambiguous_project" && projectName === undefined) ||
      (problem.failure === "ambiguous_zone" &&
        (zoneName === undefined || zoneAccountId !== undefined))
    )
      return countedProjects ? recount : nextPage ? restart : unavailable;
    if (
      (zoneNameservers || zonePause === "withStatus") &&
      problem.failure === "ambiguous_zone"
    ) {
      const field = zonePause ? "pause state" : "nameservers";
      const status = zoneSetup ? "status, pause state" : "status";
      const example = hi
        ? `Cloudflare account <ID> mein zone <domain> ${withStatus ? `ka ${status} aur` : "ke"} ${field} batao`
        : `Show Cloudflare ${withStatus ? status + " and " : ""}${field} for <domain> in account <ID>`;
      return (
        heading +
        " · " +
        (hi
          ? `Ye domain ek se zyada accounts mein hai. Poochho “${example}”. Key mat bhejo.`
          : `This domain appears in multiple accounts. Ask “${example}”. Never paste a key.`)
      );
    }
    if (zonePause && problem.failure === "ambiguous_zone")
      return (
        heading +
        " · " +
        (hi
          ? "Ye domain ek se zyada accounts mein hai. Poochho “Cloudflare account <ID> mein zone <domain> paused hai kya?” Key mat bhejo."
          : "This domain appears in multiple accounts. Ask “Is Cloudflare paused for <domain> in account <ID>?” Never paste a key.")
      );
    const hint = heading + " · " + recoveryHint(problem, hi, region);
    if (countedProjects) return hint + " " + recount;
    if (nextPage && listRestart) return hint + " " + listRestart;
    if (nextPage && plugin === "granola")
      return (
        hint +
        (hi
          ? " Phir Granola notes dobara poochho."
          : " Then ask for the Granola notes again.")
      );
    if (nextPage)
      return (
        hint +
        (hi
          ? " Phir Neon ki list ya search dobara poochho."
          : " Then start the Neon list or search again.")
      );
    // The one-time recheck was consumed before contacting Higgsfield.
    if ("recheck" in request)
      return (
        hint +
        (hi
          ? " Agli baar request ki UUID bhi likho."
          : " Include the request UUID next time.")
      );
    return hint;
  }
  if (
    nextPage &&
    (!data.items.length || (data.more && data.items.length !== 5))
  )
    return restart;
  if (data.more && !data.items.length) return unavailable;
  if (plugin === "pagerduty") {
    if (incidentNumber !== undefined) {
      if (!account || data.more || data.items.length !== 1) return unavailable;
      const state = pagerDutyStatuses.find(
        (value) => data.items[0] === `#${incidentNumber} · ${value}`,
      );
      if (!state) return unavailable;
      const status = heading + "\n\n• " + data.items[0];
      if (prior?.previousIncidentStatus)
        return (
          status +
          "\n\n" +
          statusComparison(prior.previousIncidentStatus, state, hi)
        );
      const text =
        status +
        "\n\n" +
        (hi
          ? "15 minute ke andar agle message mein ek baar “Mere PagerDuty incident ka status badla kya?” poochho."
          : "For one update, ask “Has my PagerDuty incident status changed?” as your next message within 15 minutes.");
      return {
        text,
        cursor: pendingCursor(
          chat,
          chat.incomingId,
          String(incidentNumber),
          cloudPrefix + text,
          account,
          { plugin: "pagerdutyIncident", anchor: state },
        ),
      };
    }
    const states = incidentStatus
      ? incidentStatuses(incidentStatus)
      : pagerDutyStatuses;
    const seen = new Set<string>();
    for (const item of data.items) {
      const [, number, status] = /^#([1-9]\d*) · ([a-z]+)$/.exec(item) ?? [];
      if (
        !number ||
        !Number.isSafeInteger(Number(number)) ||
        seen.has(number) ||
        !states.some((state) => state === status)
      )
        return unavailable;
      seen.add(number);
    }
  }
  if (projectName !== undefined) {
    if (data.more || data.items.length > 1) return unavailable;
    if (!data.items.length) return noProject();
  }
  if (
    countedProjects &&
    (!data.items.length || (data.more && data.items.length !== 5))
  )
    return recount;
  if (
    region !== undefined ||
    projectName !== undefined ||
    projectStatus ||
    countedProjects
  ) {
    // Provider labels cannot contain the field separator. Verify every row
    // before displaying even one project from the selected region or state.
    if (projectStatus && data.more && data.items.length !== 5)
      return unavailable;
    for (const item of data.items) {
      const [name, location, status, extra] = item.split(" · ");
      if (
        !name ||
        (region !== undefined && location !== region) ||
        (projectStatus && !matchesSupabaseStatus(status, projectStatus)) ||
        ((projectStatus || countedProjects) &&
          (!supabaseRegions.some((code) => code === location) ||
            (name !== "Name hidden" && !/^“[^“”]+”$/.test(name)))) ||
        (projectName !== undefined &&
          (!supabaseRegions.some((code) => code === location) ||
            !validSupabaseProjectName(name.slice(1, -1)) ||
            supabaseNameKey(name) !==
              supabaseNameKey(label(projectName, false)))) ||
        extra !== undefined ||
        (statuses || projectName !== undefined || projectStatus
          ? !supabaseProjectStatus.safeParse(status).success
          : status !== undefined)
      )
        return unavailable;
    }
  }
  if (zoneName !== undefined) {
    if (data.more || data.items.length > 1) return unavailable;
    if (!data.items.length) return noZone();
    // The adapter checks the full name before shortening it for display.
    const expected = label(zoneName, false);
    const verified = cloudflareStatuses.find(
      (status) => data.items[0] === expected + " · " + status,
    );
    if (!verified) return unavailable;
    // Only echo the local spelling after verifying the ASCII result.
    if (plugin === "cloudflare" && request.zoneLabel)
      return (
        heading + "\n\n• " + label(request.zoneLabel, hi) + " · " + verified
      );
  }
  if (plugin === "higgsfield") {
    if (data.more || data.items.length !== 1) return unavailable;
    const state = higgsfieldStatus.safeParse(data.items[0]).data;
    if (!state) return unavailable;
    const status = heading + " · " + state;
    const completion = request.completion
      ? completionAnswers[state][hi ? "hi" : "en"]
      : "";
    const deadline = data.higgsfieldExpiresAt;
    const expiry =
      request.expiry || deadline
        ? expiryAnswer(
            deadline ?? null,
            chat.timeZone ?? "UTC",
            hi,
            request.expiryWindowMinutes,
          )
        : "";
    const answer = [completion, expiry].filter(Boolean).join(" ");
    const result = answer ? status + "\n\n" + answer : status;
    const pending = state === "queued" || state === "in_progress";
    const previous = prior?.previousStatus;
    if (previous === "completed")
      return state === "completed" && request.expiry ? result : unavailable;
    if (previous) {
      const comparison = statusComparison(previous, state, hi);
      const next = hi
        ? " Agli baar request ki UUID bhi likho."
        : " Include the request UUID next time.";
      return (
        status +
        "\n\n" +
        (answer ? answer + " " : "") +
        comparison +
        (pending ? next : "")
      );
    }
    const offerExpiry = state === "completed" && !request.expiry && !deadline;
    if (!account || !("requestId" in request) || (!pending && !offerExpiry))
      return result;
    const prompt = offerExpiry
      ? hi
        ? "Mere Higgsfield output links kab expire honge?"
        : "When do my Higgsfield output links expire?"
      : request.expiry
        ? expiryPrompt(hi, request.expiryWindowMinutes)
        : hi
          ? "Higgsfield status dobara check karo"
          : "Recheck Higgsfield status";
    const text =
      result +
      "\n\n" +
      (hi
        ? `15 minute ke andar agle message mein ek baar “${prompt}” likho.`
        : `For one update, ask “${prompt}” as your next message within 15 minutes.`);
    return {
      text,
      cursor: pendingCursor(
        chat,
        chat.incomingId,
        request.requestId,
        cloudPrefix + text,
        account,
      ),
    };
  }
  const title = nextPage
    ? (search ? "Neon project matches" : heading) + " · Page 2"
    : heading;
  const versions = data.pgVersions;
  const lines = [
    title,
    ...data.items.map(
      (item, index) =>
        "• " + item + (versions ? " · PostgreSQL " + versions[index] : ""),
    ),
  ];
  if (plugin === "granola") {
    if (!data.items.length)
      return (
        heading +
        (hi
          ? " · Is key se koi aisa note nahi mila jiski summary Granola ne banayi ho."
          : " · This key returned no notes with generated summaries.")
      );
    lines.push(
      day
        ? hi
          ? "Sirf is din bane notes ke titles dikh rahe hain jinki summary Granola ne banayi hai."
          : "Only titles of notes created on this date with generated summaries are shown."
        : hi
          ? "Sirf un notes ke titles dikh rahe hain jinki summary Granola ne banayi hai."
          : "Only titles of notes with generated summaries are shown.",
    );
  }
  if (first && account) {
    let continuation: Continuation;
    if ("incidentAnchor" in first)
      continuation = {
        plugin: "pagerduty",
        anchor: first.incidentAnchor,
        scope: input,
      };
    else if ("neonAnchor" in first)
      continuation = {
        plugin: "neon",
        anchor: first.neonAnchor,
        versions: neonVersions,
      };
    else if ("sentryAnchor" in first)
      continuation = {
        plugin: "sentry",
        anchor: first.sentryAnchor,
        region: sentryRegion,
      };
    else if ("stripeAnchor" in first)
      continuation = { plugin: "stripe", anchor: first.stripeAnchor };
    else
      continuation = {
        plugin: "granola",
        anchor: first.granolaAnchor,
        day: noteDay,
      };
    const subject =
      continuation.plugin === "stripe"
        ? "active Stripe products"
        : cloudSubjects[continuation.plugin];
    lines.push(nextPageHint(subject, hi));
    const text = lines.join("\n\n");
    return {
      text,
      cursor: pendingCursor(
        chat,
        chat.incomingId,
        search ?? "",
        cloudPrefix + text,
        account,
        continuation,
      ),
    };
  }
  if (data.more) {
    const next = (requestedPage ?? 1) + 1;
    let hint = "";
    if (search !== undefined) {
      hint = hi
        ? " Project ke naam ya ID ka thoda aur hissa likho."
        : " Try a more specific part of the project name or ID.";
    } else if (plugin === "neon" && !neonVersions) {
      hint = hi
        ? ' Naam ya ID se dhoondo, jaise “Mere Neon projects mein "demo" dhoondo”.'
        : ' Search by name or ID, e.g. “Find my Neon projects matching "demo"”.';
    } else if (plugin === "pagerduty") {
      hint = hi
        ? " Number pata hai toh “PagerDuty incident #<number> ka status batao” likho."
        : " If you know the number, ask “Check PagerDuty incident #<number>”.";
    } else if (plugin === "stripe") {
      hint = hi
        ? " ID pata hai toh “Stripe product prod_Example ka status batao” likho."
        : " If you know the ID, ask “Is my Stripe product prod_Example active?”";
    } else if (numbered && next <= maxCloudPage) {
      const prompt = cloudPageExample(plugin, next, hi, input);
      hint = hi ? ` “${prompt}” likho.` : ` Ask “${prompt}”.`;
    }
    lines.push(
      (hi
        ? "Adhuri list · aur entries ho sakti hain."
        : "Partial list · more entries may be available.") + hint,
    );
  } else if (
    !data.items.length &&
    (search !== undefined || (projectStatus && (requestedPage ?? 1) === 1))
  ) {
    lines.push(
      hi ? "Koi matching project nahi mila." : "No matching projects found.",
    );
  } else if (!data.items.length && (incidentStatus || incidentUrgency)) {
    lines.push(
      hi
        ? "PagerDuty ke default time window mein koi matching incident nahi mila."
        : "No matching incidents in PagerDuty’s default time window.",
    );
  } else if (!data.items.length && sentryRegion) {
    lines.push(
      hi
        ? "Is region mein koi organization nahi dikhi."
        : "No organizations visible in this region.",
    );
  } else if (!data.items.length && region && !requestedPage) {
    lines.push(
      hi
        ? "Is region mein koi project nahi dikha."
        : "No projects visible in this region.",
    );
  } else if (!data.items.length && zoneStatus && !requestedPage) {
    lines.push(
      hi
        ? `Koi ${zoneStatus} zone nahi mila.`
        : `No ${zoneStatus} zones found.`,
    );
  } else if (!data.items.length && requestedPage) {
    const item = plugin === "supabase" ? "project" : "zone";
    lines.push(
      hi
        ? `Is page par koi ${item} nahi mila.`
        : `No ${item}s found on this page.`,
    );
  } else if (!data.items.length) {
    lines.push(hi ? "Koi entry nahi mili." : "No entries found.");
  }
  return lines.join("\n\n");
}
