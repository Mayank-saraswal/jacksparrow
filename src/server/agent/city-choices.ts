import "server-only";
import { z } from "zod";
import { cityAlertInput, jobLink, openingKey, parseJobLink } from "@/lib/goal";
import { db } from "@/server/db";
import { cityChoiceTag as tag, previousReply } from "./follow-up";
import { qualifiedCity } from "./job-providers";
import { schedule, type Identity } from "./goals";

const marker = z.object({
  id: z.string(),
  version: z.number().int(),
  hi: z.boolean(),
  until: z.number().int(),
});

export function cityChoiceRequest(text: string) {
  const match =
    /^(?:watch job location (\d+)|job location (\d+) track (?:karo|kro))[.!]?$/i.exec(
      text.trim(),
    );
  if (match)
    return { index: Number(match[1] ?? match[2]) - 1, hinglish: !!match[2] };
}

// One posting per brief keeps the numbered reply unambiguous. Read only
// evidence from a successful check that is still current and not yet due.
async function current(userId: string, hi: boolean, id?: string) {
  const now = new Date();
  const [row] = await db.$queryRaw<
    { id: string; version: number; scope: unknown }[]
  >`
    SELECT id, version, scope FROM assistant_tasks
    WHERE user_id=${userId} AND workspace IS NULL AND kind='opening'
      AND (${id ?? null}::text IS NULL OR id=${id ?? null})
      AND NOT paused AND state='waiting_for_event'
      AND "expiresAt" > ${now} AND "wakeAt" > ${now}
      AND scope->>'baseline'='city:waiting'
      AND scope->'cityChoices'->>'version'=version::text
    ORDER BY "updatedAt" DESC, id LIMIT 1`;
  if (!row) return;
  const scope = z
    .object({
      kind: z.literal("opening"),
      source: z.enum(["lever", "lever-eu"]),
      board: z.string(),
      company: z.string(),
      jobId: z.string(),
      watchKey: z.string(),
      cityAlert: cityAlertInput,
      cityChoices: z.object({ suffixes: z.array(z.string()).min(1).max(3) }),
    })
    .parse(row.scope);
  const link = jobLink(scope.board, scope.company, scope.jobId);
  if (
    !link ||
    scope.source !== scope.board ||
    scope.watchKey !== openingKey(link, scope.cityAlert)
  )
    return;
  const job = parseJobLink(link);
  if (!job) return;
  const candidates = scope.cityChoices.suffixes
    .map((suffix) => qualifiedCity(scope.cityAlert, suffix))
    .filter((alert) => alert !== undefined);
  if (candidates.length !== scope.cityChoices.suffixes.length) return;
  // Exclude active, pending and paused watches. Rebuilding the visible list
  // on selection prevents a new number from referring to a different label.
  const keys = candidates.map((alert) => openingKey(link, alert));
  const existing = await db.$queryRaw<{ key: string }[]>`
    SELECT DISTINCT scope->>'watchKey' AS key FROM assistant_tasks
    WHERE user_id=${userId} AND workspace IS NULL AND kind='opening'
      AND state NOT IN ('completed','failed','canceled') AND "expiresAt" > ${now}
      AND scope->>'watchKey'=ANY(${keys}::text[])`;
  const alerts = candidates.filter(
    (_, i) => !existing.some((row) => row.key === keys[i]),
  );
  if (!alerts.length) return;
  const listed = scope.cityAlert.mode === "listed";
  const source = "[" + job.company + " · Lever](" + link + ")";
  const text = [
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
    alerts.map((alert, i) => i + 1 + ". " + alert.label).join("\n"),
    hi
      ? "15 minute mein location ka number likho, jaise “Job location 1 track karo”. Naya alert activate karna hoga. Purana chalta rahega."
      : "Reply within 15 minutes with the location number, for example “Watch job location 1”. The new alert needs activation. Your current watch stays active.",
  ].join("\n\n");
  return { id: row.id, version: row.version, job, alerts, text };
}

export async function cityChoicesForBrief(userId: string, hi: boolean) {
  const item = await current(userId, hi).catch(() => null);
  if (!item) return;
  const { id, version, text } = item;
  return {
    text,
    cursor:
      tag +
      JSON.stringify({ id, version, hi, until: Date.now() + 15 * 60_000 }),
  };
}

export async function chooseCity(
  identity: Identity,
  incomingId: string,
  choice: { index: number; hinglish: boolean },
) {
  const { userId, conversationId } = identity;
  const { index, hinglish: hi } = choice;
  const unavailable = hi
    ? "Nayi list ke liye job updates ke saath aaj ka brief dobara maango."
    : "Ask for today’s brief with job updates again and pick a location from that list.";
  if (identity.workspace || !conversationId || index < 0 || index > 2)
    return unavailable;
  try {
    const prior = await previousReply(db, userId, conversationId, incomingId);
    if (!prior?.cursor?.startsWith(tag) || prior.expired) return unavailable;
    const ref = marker.parse(JSON.parse(prior.cursor.slice(tag.length)));
    if (ref.until <= Date.now()) return unavailable;
    const item = await current(userId, ref.hi, ref.id);
    const cityAlert = item?.alerts[index];
    if (
      !item ||
      !cityAlert ||
      item.version !== ref.version ||
      !prior.content.endsWith("\n\n" + item.text)
    )
      return unavailable;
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
