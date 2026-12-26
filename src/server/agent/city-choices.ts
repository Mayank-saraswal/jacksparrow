import "server-only";
import { z } from "zod";
import { Prisma } from "../../../generated/prisma";
import { watchBriefPrefix } from "@/lib/brief-request";
import {
  cityAlertInput,
  jobLink,
  openingKey,
  parseJobLink,
  savedJobRequest,
  savedJobMode,
  zone,
  type CityAlert,
} from "@/lib/goal";
import { db } from "@/server/db";
import { cityChoiceTag as tag, previousReply } from "./follow-up";
import { qualifiedCity } from "./job-providers";
import { day, schedule, type Identity } from "./goals";

const windowSize = 6;
const listSize = 3;

const watchRef = z.object({
  id: z.string(),
  version: z.number().int(),
});

const marker = watchRef.extend({
  // A hint has no selectable numbers. A second list cannot page again.
  page: z.enum(["hint", "second", "selected"]).optional(),
  // When both conditions match, pin the listing in id/version and the removal here.
  removal: watchRef.optional(),
  next: watchRef.optional(),
  hi: z.boolean(),
  // Rebuild the displayed list in its original zone, even on another device.
  // Older cursors predate the check-time line and omit the zone.
  timeZone: zone.optional(),
  until: z.number().int(),
});

type Lookup = NonNullable<ReturnType<typeof savedJobRequest>>;
type CityChoice =
  | { index: number | "next"; hinglish: boolean }
  | { index: "mode"; mode: CityAlert["mode"]; hinglish: boolean }
  | (Lookup & { index: "lookup" });

export function cityChoiceRequest(text: string): CityChoice | undefined {
  const lookup = savedJobRequest(text);
  if (lookup) return { ...lookup, index: "lookup" };
  const condition = savedJobMode(text);
  if (condition) return { index: "mode", ...condition };
  const more =
    /^(?:show (?:me )?locations for another job|((?:agli|dusri|doosri) job ki locations dikhao))[.!?]?$/i.exec(
      text.trim(),
    );
  if (more) return { index: "next", hinglish: !!more[1] };
  const match =
    /^(?:watch job location (\d+)|job location (\d+) track (?:karo|kro))[.!]?$/i.exec(
      text.trim(),
    );
  if (match)
    return { index: Number(match[1] ?? match[2]) - 1, hinglish: !!match[2] };
}

const watchScope = z.object({
  kind: z.literal("opening"),
  source: z.enum(["lever", "lever-eu"]),
  board: z.string(),
  company: z.string(),
  jobId: z.string(),
  watchKey: z.string(),
  cityAlert: cityAlertInput,
  cityChoices: z.object({
    version: z.number().int(),
    checkedAt: z.string().length(24).datetime({ precision: 3 }).optional(),
    suffixes: z.array(z.string().max(80)).min(1).max(listSize),
  }),
});

type Watch = { id: string; version: number; scope: unknown };

function posting(row: Watch, now: number) {
  const parsed = watchScope.safeParse(row.scope);
  if (!parsed.success || parsed.data.cityChoices.version !== row.version)
    return;
  const scope = parsed.data;
  // A task edit cannot refresh a daily observation. Allow legacy rows only
  // through the existing version and next-wake checks.
  const { checkedAt } = scope.cityChoices;
  if (checkedAt) {
    const age = now - Date.parse(checkedAt);
    if (!Number.isFinite(age) || age < 0 || age >= day) return;
  }
  const link = jobLink(scope.board, scope.company, scope.jobId);
  if (
    !link ||
    scope.source !== scope.board ||
    scope.watchKey !== openingKey(link, scope.cityAlert)
  )
    return;
  const job = parseJobLink(link);
  if (!job) return;
  const candidates: { key: string; alert: CityAlert }[] = [];
  for (const suffix of scope.cityChoices.suffixes) {
    const alert = qualifiedCity(scope.cityAlert, suffix);
    if (!alert) return;
    const key = openingKey(link, alert);
    if (candidates.some((candidate) => candidate.key === key)) return;
    candidates.push({ key, alert });
  }
  return { id: row.id, version: row.version, scope, link, job, candidates };
}

type LinkedJob = NonNullable<Lookup["job"]>;

// Apply the same exact posting and optional city constraints before either limit.
function jobFilter(job: LinkedJob, city?: string) {
  const posting = Prisma.sql`AND scope->>'board'=${job.board}
      AND scope->>'company'=${job.company}
      AND scope->>'jobId'=${job.jobId}`;
  if (!city) return posting;
  const link = jobLink(job.board, job.company, job.jobId);
  if (!link) return Prisma.sql`AND FALSE`;
  const keys = [
    openingKey(link, { label: city, mode: "listed" }),
    openingKey(link, { label: city, mode: "removed" }),
  ];
  return Prisma.sql`${posting} AND scope->>'watchKey'=ANY(${keys}::text[])`;
}

// A first poll can fail before any location evidence exists. Verify the
// settled attempt independently and never load the prior list for a retry.
async function retryDue(userId: string, job: LinkedJob, city?: string) {
  const link = jobLink(job.board, job.company, job.jobId);
  if (!link) return;
  const rows = await db.$queryRaw<
    { wakeAt: Date; alert: unknown; key: string }[]
  >`
    SELECT "wakeAt", scope->'cityAlert' AS alert, scope->>'watchKey' AS key
    FROM assistant_tasks t
    WHERE user_id=${userId} AND workspace IS NULL AND kind='opening'
      ${jobFilter(job, city)}
      AND scope->>'kind'='opening' AND scope->>'source'=${job.board}
      AND scope->'cityAlert' IS NOT NULL
      AND NOT paused AND state='waiting_for_event'
      AND "expiresAt" > ${new Date()} AND "wakeAt" < "expiresAt"
      AND attempts < budget
      AND ((scope->'failures'='1'::jsonb AND attempts >= 1)
        OR (scope->'failures'='2'::jsonb AND attempts >= 2))
      AND EXISTS (SELECT 1 FROM assistant_runs r WHERE r."taskId"=t.id
        AND r.attempt=t.attempts AND r.state='waiting_for_event' AND r."endedAt" IS NOT NULL)
    ORDER BY "wakeAt",id LIMIT ${2 * windowSize}`;
  for (const row of rows) {
    const alert = cityAlertInput.safeParse(row.alert);
    if (alert.success && row.key === openingKey(link, alert.data))
      return row.wakeAt;
  }
}

// Filter before ranking so an older posting stays reachable by exact link.
// Follow-ups reload only the IDs pinned to the previous message.
async function available(
  userId: string,
  filter?: string[] | LinkedJob,
  city?: string,
) {
  const now = new Date();
  const scope = Array.isArray(filter)
    ? Prisma.sql`AND id=ANY(${filter}::text[])`
    : filter
      ? jobFilter(filter, city)
      : Prisma.empty;
  const rows = await db.$queryRaw<Watch[]>`
    SELECT id, version, scope FROM assistant_tasks
    WHERE user_id=${userId} AND workspace IS NULL AND kind='opening'
      ${scope}
      AND NOT paused AND state='waiting_for_event'
      AND "expiresAt" > ${now} AND "wakeAt" > ${now}
      AND scope->>'baseline'='city:waiting'
      AND scope->'cityChoices'->>'version'=version::text
    ORDER BY "updatedAt" DESC, id LIMIT ${2 * windowSize}`;
  const postings = rows.flatMap((row, rank) => {
    const item = posting(row, +now);
    return item ? [{ ...item, rank }] : [];
  });
  if (!postings.length) return [];
  // Exclude pending, paused and active watches in one read for up to 36 keys.
  const keys = postings.flatMap((p) => p.candidates.map((c) => c.key));
  const existing = await db.$queryRaw<{ key: string }[]>`
    SELECT DISTINCT scope->>'watchKey' AS key FROM assistant_tasks
    WHERE user_id=${userId} AND workspace IS NULL AND kind='opening'
      AND state NOT IN ('completed','failed','canceled') AND "expiresAt" > ${now}
      AND scope->>'watchKey'=ANY(${keys}::text[])`;
  const saved = new Set(existing.map((item) => item.key));
  return postings.flatMap(({ candidates, ...row }) => {
    const alerts = candidates
      .filter((c) => !saved.has(c.key))
      .map((c) => c.alert);
    return alerts.length ? [{ ...row, alerts }] : [];
  });
}

type Item = Awaited<ReturnType<typeof available>>[number];

function reference({ id, version }: Item) {
  return { id, version };
}

function moreHint(hi: boolean) {
  return hi
    ? "Ek aur job ke liye locations mili hain. “Agli job ki locations dikhao” likho."
    : "Another job has location options. Reply “Show locations for another job”.";
}

type Display = Pick<z.infer<typeof marker>, "hi" | "timeZone">;

function checkTime(
  checkedAt: string | undefined,
  hi: boolean,
  timeZone: string,
) {
  if (!checkedAt)
    return hi
      ? "Pichhle check ka waqt nahi mila."
      : "Last check time unavailable.";
  return (
    (hi ? "Aakhri check · " : "Last checked · ") +
    localTime(new Date(checkedAt), timeZone)
  );
}

function localTime(at: Date, timeZone: string) {
  return at.toLocaleString("en-US", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
}

function retryStatus(at: Date, hi: boolean, timeZone: string) {
  const due = at.getTime() <= Date.now();
  const message = hi
    ? "Lever se locations check nahi ho paayi. " +
      (due
        ? "Retry ka waqt ho gaya hai. Abhi result nahi aaya."
        : "Agla retry · " + localTime(at, timeZone))
    : "I couldn’t check locations on Lever. " +
      (due
        ? "The retry is due. There’s no result yet."
        : "Next retry due · " + localTime(at, timeZone));
  return watchBriefPrefix + message;
}

function list(
  { scope, job, link, alerts }: Item,
  { hi, timeZone }: Display,
  page?: "second" | "selected",
) {
  // Never reuse a number from the first list on a different posting.
  const start = page === "second" ? listSize + 1 : 1;
  const listed = scope.cityAlert.mode === "listed";
  const source = "[" + job.company + " · Lever](" + link + ")";
  return [
    source +
      (hi
        ? " · “" + scope.cityAlert.label + "” ka exact match nahi mila."
        : " · No exact match for “" + scope.cityAlert.label + "”."),
    ...(timeZone ? [checkTime(scope.cityChoices.checkedAt, hi, timeZone)] : []),
    hi
      ? listed
        ? "Kis location mein listing ka alert chahiye?"
        : "Kis location se job hatne ka alert chahiye?"
      : listed
        ? "Which location should I watch for a listing?"
        : "Which location should I watch for removal?",
    alerts.map((alert, i) => start + i + ". " + alert.label).join("\n"),
    page === "selected"
      ? hi
        ? "Pehle sawaal ke 15 minute ke andar “Job location 1 track karo” jaise reply karo. Naya alert activate karna hoga."
        : "Reply within 15 minutes of your original request, for example “Watch job location 1”. The new alert needs activation."
      : page === "second"
        ? hi
          ? "Pehle brief ke 15 minute ke andar reply karo, jaise “Job location 4 track karo”. Naya alert activate karna hoga."
          : "Reply before the original brief expires, for example “Watch job location 4”. The new alert needs activation."
        : hi
          ? "15 minute mein location ka number likho, jaise “Job location 1 track karo”. Naya alert activate karna hoga. Purana chalta rahega."
          : "Reply within 15 minutes with the location number, for example “Watch job location 1”. The new alert needs activation. Your current watch stays active.",
  ].join("\n\n");
}

function firstList(item: Item, display: Display, hasNext: boolean) {
  const text = list(item, display);
  return hasNext ? text + "\n\n" + moreHint(display.hi) : text;
}

export async function cityChoicesForBrief(
  { userId, timeZone }: Identity,
  hi: boolean,
) {
  const items = await available(userId).catch(() => []);
  const first = items.find((item) => item.rank < windowSize);
  const next = items.find((item) => item.link !== first?.link);
  const until = Date.now() + 15 * 60_000;
  if (!first) {
    if (!next) return;
    return {
      text: moreHint(hi),
      cursor:
        tag + JSON.stringify({ ...reference(next), page: "hint", hi, until }),
    };
  }
  return {
    text: firstList(first, { hi, timeZone }, !!next),
    cursor:
      tag +
      JSON.stringify({
        ...reference(first),
        next: next && reference(next),
        timeZone,
        hi,
        until,
      }),
  };
}

async function linkedChoices(
  { userId, timeZone }: Identity,
  { bare, job, city, hinglish: hi }: Lookup,
) {
  if (bare)
    return "What would you like to do with this job? To check saved options, send “Show saved locations for this job” with the link.";
  if (!job)
    return hi
      ? "Ek public Lever job link ke saath dobara poochho."
      : "Please include one public Lever job link with your request.";
  if (city === null)
    return hi
      ? "Ek baar mein ek hi shehar ka naam aur job link bhejo."
      : "Please include one city name and the job link.";
  let items: Item[];
  try {
    items = await available(userId, job, city);
    if (!items.length) {
      const retry = await retryDue(userId, job, city);
      if (retry) return retryStatus(retry, hi, timeZone);
    }
  } catch {
    return hi
      ? "Saved locations check nahi hui. Dobara try karo."
      : "I couldn’t check saved locations. Please try again.";
  }
  const [item] = items;
  if (!item && city)
    return hi
      ? "Is job aur shehar ke liye koi nayi saved location nahi mili."
      : "I found no new saved location options for this job in that city.";
  if (!item)
    return hi
      ? "Is job ke liye koi nayi saved location nahi mili."
      : "I found no new saved location options for this job.";
  const until = Date.now() + 15 * 60_000;
  if (city) {
    const listing = items.find((p) => p.scope.cityAlert.mode === "listed");
    const removal = items.find((p) => p.scope.cityAlert.mode === "removed");
    if (listing && removal)
      return {
        text: modeQuestion(listing, hi),
        cursor:
          tag +
          JSON.stringify({
            ...reference(listing),
            removal: reference(removal),
            hi,
            until,
          }),
      };
  }
  return savedList(item, hi, timeZone, until);
}

function modeQuestion(item: Item, hi: boolean) {
  const label = item.scope.cityAlert.label;
  return (
    watchBriefPrefix +
    "[" +
    item.job.company +
    " · Lever](" +
    item.link +
    ")\n\n" +
    (hi
      ? label +
        " ke liye listing ka alert ya job hatne ka alert? 15 minute mein “Listing wala alert” ya “Hatne wala alert” likho."
      : "Which alert for " +
        label +
        " do you mean? Reply “Job listing alert” or “Job removal alert” within 15 minutes.")
  );
}

function savedList(
  item: Item,
  hi: boolean,
  timeZone: string,
  until: number,
  page?: "selected",
) {
  return {
    text:
      watchBriefPrefix +
      (hi ? "Is job ki saved locations" : "Saved job locations") +
      "\n\n" +
      list(item, { hi, timeZone }, page),
    cursor:
      tag +
      JSON.stringify({
        ...reference(item),
        page,
        timeZone,
        hi,
        until,
      }),
  };
}

export async function chooseCity(
  identity: Identity,
  incomingId: string,
  choice: CityChoice,
) {
  const { userId, conversationId } = identity;
  const { hinglish: hi } = choice;
  const unavailable = hi
    ? "Job link ke saath saved locations dobara poochho ya job updates ke saath naya brief maango."
    : "Ask for saved locations with the job link again or request a fresh brief with job updates.";
  if (identity.workspace || !conversationId) return unavailable;
  if (choice.index === "lookup") return linkedChoices(identity, choice);
  const { index } = choice;
  try {
    const prior = await previousReply(db, userId, conversationId, incomingId);
    if (!prior?.cursor?.startsWith(tag) || prior.expired) return unavailable;
    const ref = marker.parse(JSON.parse(prior.cursor.slice(tag.length)));
    if (ref.until <= Date.now()) return unavailable;
    const removalRef = ref.removal;
    if (removalRef) {
      if (index !== "mode") return unavailable;
      const items = await available(userId, [ref.id, removalRef.id]);
      const listing = items.find(
        (p) => p.id === ref.id && p.version === ref.version,
      );
      const removal = items.find(
        (p) => p.id === removalRef.id && p.version === removalRef.version,
      );
      if (
        !listing ||
        !removal ||
        Date.now() >= ref.until ||
        listing.scope.cityAlert.mode !== "listed" ||
        removal.scope.watchKey !==
          openingKey(listing.link, {
            label: listing.scope.cityAlert.label,
            mode: "removed",
          }) ||
        prior.content !== modeQuestion(listing, ref.hi)
      )
        return unavailable;
      return savedList(
        choice.mode === "listed" ? listing : removal,
        ref.hi,
        identity.timeZone,
        ref.until,
        "selected",
      );
    }
    if (index === "mode") return unavailable;
    const second = ref.page === "second";
    const hint = ref.page === "hint";
    const target = hint ? ref : ref.next;
    if (index === "next" && (second || !target)) return unavailable;
    const offset = second ? listSize : 0;
    if (
      index !== "next" &&
      (hint || index < offset || index >= offset + listSize)
    )
      return unavailable;
    const ids = [ref.id];
    if (index === "next" && ref.next) ids.push(ref.next.id);
    const items = await available(userId, ids);
    const item = items.find(
      (p) => p.id === ref.id && p.version === ref.version,
    );
    if (!item || Date.now() >= ref.until) return unavailable;
    const shown =
      ref.page === "hint"
        ? moreHint(ref.hi)
        : ref.page
          ? list(item, ref, ref.page)
          : firstList(item, ref, !!ref.next);
    if (!prior.content.endsWith("\n\n" + shown)) return unavailable;

    if (index === "next") {
      const next = items.find(
        (p) => p.id === target?.id && p.version === target.version,
      );
      if (!next || (!hint && item.link === next.link)) return unavailable;
      return {
        text:
          watchBriefPrefix +
          (hi ? "Job ki locations" : "Job locations") +
          "\n\n" +
          list(next, { hi, timeZone: identity.timeZone }, "second"),
        cursor:
          tag +
          JSON.stringify({
            ...reference(next),
            page: "second",
            timeZone: identity.timeZone,
            hi,
            until: ref.until,
          }),
      };
    }
    const cityAlert = item.alerts[index - offset];
    if (!cityAlert) return unavailable;
    const task = await schedule(
      identity,
      {
        ...item.job,
        kind: "opening",
        cityAlert,
        goal:
          item.job.company +
          (cityAlert.mode === "listed"
            ? " · Alert when listed in "
            : " · Alert when removed from ") +
          cityAlert.label,
      },
      true,
      ref,
    );
    if (task.paused || task.state !== "waiting_for_approval")
      return hi
        ? "Yeh watch pehle se Automations mein hai."
        : "That watch already exists in Automations.";
    return hi
      ? cityAlert.label +
          " ka alert Automations mein activate karo. Purana alert chalta rahega."
      : "Activate the separate alert for " +
          cityAlert.label +
          " in Automations. Your original watch is unchanged.";
  } catch {
    return unavailable;
  }
}
