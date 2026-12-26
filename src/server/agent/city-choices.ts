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
  type CityAlert,
} from "@/lib/goal";
import { db } from "@/server/db";
import { cityChoiceTag as tag, previousReply } from "./follow-up";
import { qualifiedCity } from "./job-providers";
import { schedule, type Identity } from "./goals";

const windowSize = 6;
const listSize = 3;

const watchRef = z.object({
  id: z.string(),
  version: z.number().int(),
});

const marker = watchRef.extend({
  // A hint has no selectable numbers. A second list cannot page again.
  page: z.enum(["hint", "second"]).optional(),
  next: watchRef.optional(),
  hi: z.boolean(),
  until: z.number().int(),
});

type Lookup = NonNullable<ReturnType<typeof savedJobRequest>>;
type CityChoice =
  | { index: number | "next"; hinglish: boolean }
  | (Lookup & { index: "lookup" });

export function cityChoiceRequest(text: string): CityChoice | undefined {
  const lookup = savedJobRequest(text);
  if (lookup) return { ...lookup, index: "lookup" };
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
    suffixes: z.array(z.string().max(80)).min(1).max(listSize),
  }),
});

type Watch = { id: string; version: number; scope: unknown };

function posting(row: Watch) {
  const parsed = watchScope.safeParse(row.scope);
  if (!parsed.success || parsed.data.cityChoices.version !== row.version)
    return;
  const scope = parsed.data;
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

// Filter before ranking so an older posting stays reachable by exact link.
// Follow-ups reload only the IDs pinned to the previous message.
async function available(userId: string, filter?: string[] | Lookup["job"]) {
  const now = new Date();
  const scope = Array.isArray(filter)
    ? Prisma.sql`AND id=ANY(${filter}::text[])`
    : filter
      ? Prisma.sql`AND scope->>'board'=${filter.board}
                   AND scope->>'company'=${filter.company}
                   AND scope->>'jobId'=${filter.jobId}`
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
    const item = posting(row);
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

function list(
  { scope, job, link, alerts }: Item,
  hi: boolean,
  second: boolean,
) {
  // Never reuse a number from the first list on a different posting.
  const start = second ? listSize + 1 : 1;
  const listed = scope.cityAlert.mode === "listed";
  const source = "[" + job.company + " · Lever](" + link + ")";
  return [
    source +
      (hi
        ? " · “" + scope.cityAlert.label + "” ka exact match nahi mila."
        : " · No exact match for “" + scope.cityAlert.label + "”."),
    hi
      ? listed
        ? "Kis location mein listing ka alert chahiye?"
        : "Kis location se job hatne ka alert chahiye?"
      : listed
        ? "Which location should I watch for a listing?"
        : "Which location should I watch for removal?",
    alerts.map((alert, i) => start + i + ". " + alert.label).join("\n"),
    second
      ? hi
        ? "Pehle brief ke 15 minute ke andar reply karo, jaise “Job location 4 track karo”. Naya alert activate karna hoga."
        : "Reply before the original brief expires, for example “Watch job location 4”. The new alert needs activation."
      : hi
        ? "15 minute mein location ka number likho, jaise “Job location 1 track karo”. Naya alert activate karna hoga. Purana chalta rahega."
        : "Reply within 15 minutes with the location number, for example “Watch job location 1”. The new alert needs activation. Your current watch stays active.",
  ].join("\n\n");
}

function firstList(item: Item, hi: boolean, hasNext: boolean) {
  const text = list(item, hi, false);
  return hasNext ? text + "\n\n" + moreHint(hi) : text;
}

export async function cityChoicesForBrief(userId: string, hi: boolean) {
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
    text: firstList(first, hi, !!next),
    cursor:
      tag +
      JSON.stringify({
        ...reference(first),
        next: next && reference(next),
        hi,
        until,
      }),
  };
}

async function linkedChoices(
  userId: string,
  { bare, job, hinglish: hi }: Lookup,
) {
  if (bare)
    return "What would you like to do with this job? To check saved options, send “Show saved locations for this job” with the link.";
  if (!job)
    return hi
      ? "Ek public Lever job link ke saath dobara poochho."
      : "Please include one public Lever job link with your request.";
  const items = await available(userId, job).catch(() => null);
  if (!items)
    return hi
      ? "Saved locations check nahi hui. Dobara try karo."
      : "I couldn’t check saved locations. Please try again.";
  const [item] = items;
  if (!item)
    return hi
      ? "Is job ke liye koi nayi saved location nahi mili."
      : "I found no new saved location options for this job.";
  return {
    text:
      watchBriefPrefix +
      (hi ? "Is job ki saved locations" : "Saved job locations") +
      "\n\n" +
      firstList(item, hi, false),
    cursor:
      tag +
      JSON.stringify({
        ...reference(item),
        hi,
        until: Date.now() + 15 * 60_000,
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
  if (choice.index === "lookup") return linkedChoices(userId, choice);
  const { index } = choice;
  try {
    const prior = await previousReply(db, userId, conversationId, incomingId);
    if (!prior?.cursor?.startsWith(tag) || prior.expired) return unavailable;
    const ref = marker.parse(JSON.parse(prior.cursor.slice(tag.length)));
    if (ref.until <= Date.now()) return unavailable;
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
    const shown = hint
      ? moreHint(ref.hi)
      : second
        ? list(item, ref.hi, true)
        : firstList(item, ref.hi, !!ref.next);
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
          list(next, hi, true),
        cursor:
          tag +
          JSON.stringify({
            ...reference(next),
            page: "second",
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
