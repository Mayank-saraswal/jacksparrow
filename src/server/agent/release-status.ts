import "server-only";
import { githubRepository } from "@/lib/goal";
import type { releaseStatusRequest } from "@/lib/release-request";
import { db } from "@/server/db";
import type { Identity } from "./goals";

type Schedule = {
  state: string;
  paused: boolean;
  wakeAt: Date | null;
  expiresAt: Date;
  attempts: number;
  budget: number;
  failures: unknown;
  settled: boolean;
  valid: boolean | null;
  lastAt: Date | null;
};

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

const retryLimit = 5;
type Retry = { repository: string; wakeAt: Date; expiresAt: Date };

async function pendingRetries(userId: string, timeZone: string, hi: boolean) {
  const now = new Date();
  // Check uniqueness across all current watches before narrowing to retries.
  // A paused or healthy duplicate still makes that repository ambiguous.
  const rows = await db.$queryRaw<Retry[]>`
    WITH watches AS (
      SELECT id, state, paused, attempts, budget, "wakeAt", "expiresAt",
        scope->>'repository' AS repository, scope->>'watchKey' AS key,
        scope->'failures' AS failures,
        scope->>'kind'='release' AND scope->>'source'='GitHub releases'
          AND scope->'everyHours'='24'::jsonb AS valid,
        count(*) OVER (PARTITION BY scope->>'repository') AS repo_count,
        count(*) OVER (PARTITION BY scope->>'watchKey') AS key_count
      FROM assistant_tasks
      WHERE user_id=${userId} AND workspace IS NULL AND kind='release'
        AND state NOT IN ('failed','canceled','completed') AND "expiresAt" > ${now}
    )
    SELECT w.repository, w."wakeAt", w."expiresAt"
    FROM watches w
    JOIN assistant_runs r ON r."taskId"=w.id AND r.attempt=w.attempts
    WHERE w.valid AND w.repo_count=1 AND w.key_count=1 AND w.key='release:' || w.repository
      AND w.state='waiting_for_event' AND NOT w.paused
      AND w."wakeAt" < w."expiresAt" AND w.attempts < w.budget
      AND ((w.failures='1'::jsonb AND w.attempts >= 1)
        OR (w.failures='2'::jsonb AND w.attempts >= 2))
      AND r.state='waiting_for_event' AND r."endedAt" <= ${now} AND r."endedAt" < w."wakeAt"
    ORDER BY w."wakeAt", w.repository, w.id LIMIT ${retryLimit + 1}`.catch(
    () => null,
  );

  const unavailable = hi
    ? "Abhi release retries check nahi ho paayi. Thodi der baad poochho."
    : "I couldn’t check release retries right now. Try again shortly.";
  if (!rows) return unavailable;
  if (!rows.length)
    return hi
      ? "Koi verified GitHub release retry pending nahi hai."
      : "No verified GitHub release retries are pending.";

  const at = Date.now();
  const lines: string[] = [];
  let partial = false;
  for (const row of rows) {
    const repo = githubRepository.safeParse(row.repository);
    if (!repo.success || repo.data !== row.repository || +row.expiresAt <= at) {
      partial = true;
      continue;
    }
    const when =
      +row.wakeAt <= at
        ? hi
          ? "Retry due hai. Result pending hai."
          : "Retry due. Result pending."
        : localTime(row.wakeAt, timeZone);
    lines.push(
      "• [" +
        repo.data +
        "](https://github.com/" +
        repo.data +
        "/releases) · " +
        when,
    );
  }
  if (!lines.length) return unavailable;
  const title = hi
    ? "GitHub releases ki pending retries"
    : "Pending GitHub release retries";
  const answer = [title + " (" + timeZone + ")", ...lines.slice(0, retryLimit)];
  if (lines.length > retryLimit || partial)
    answer.push(
      hi
        ? "Baaki watches Automations mein dekho."
        : "Review the remaining watches in Automations.",
    );
  return answer.join("\n\n");
}

export async function readReleaseStatus(
  { userId, timeZone }: Identity,
  {
    repository,
    hinglish: hi,
    last = false,
    retries,
  }: NonNullable<ReturnType<typeof releaseStatusRequest>>,
) {
  if (retries === "clarify")
    return hi
      ? "Saari pending retries ke liye bina link ke poochho."
      : "Ask without a link to see all pending release retries.";
  if (retries === "list") return pendingRetries(userId, timeZone, hi);
  if (!repository)
    return hi
      ? "Ek public GitHub repo ka link bhejo."
      : "Send one public GitHub repository link.";

  const key = "release:" + repository;
  const label = repository + " · ";
  const unavailable = last
    ? label +
      (hi
        ? "Pichhle successful release check ka time confirm nahi hua."
        : "I can’t verify the time of the last successful release check.")
    : label +
      (hi
        ? "Agla check confirm nahi hua. Automations mein watch dekho."
        : "I couldn’t confirm the next check. Review the watch in Automations.");

  // One snapshot of the owner's schedule and its matching attempt. Never
  // read release text, task results, or user-entered goals for this reply.
  const rows = await db.$queryRaw<Schedule[]>`
    SELECT state, paused, "wakeAt", "expiresAt", attempts, budget,
      scope->'failures' AS failures,
      CASE WHEN ${last} THEN (
        SELECT r."endedAt" FROM assistant_runs r
        WHERE r."taskId"=t.id AND r.state='waiting_for_event'
          AND r.attempt BETWEEN 1 AND t.attempts -
            CASE scope->'failures' WHEN '0'::jsonb THEN 0
              WHEN '1'::jsonb THEN 1 WHEN '2'::jsonb THEN 2 END
          AND scope->'lastReleaseCheck'=jsonb_build_object(
            'taskId', t.id, 'repository', scope->>'repository', 'attempt', r.attempt)
      ) END AS "lastAt",
      (scope->>'kind'='release' AND scope->>'source'='GitHub releases'
        AND scope->>'repository'=${repository} AND scope->>'watchKey'=${key}
        AND scope->'everyHours'='24'::jsonb) AS valid,
      EXISTS (SELECT 1 FROM assistant_runs r WHERE r."taskId"=t.id
        AND r.attempt=t.attempts AND r.state='waiting_for_event'
        AND r."endedAt" IS NOT NULL) AS settled
    FROM assistant_tasks t
    WHERE user_id=${userId} AND workspace IS NULL AND kind='release'
      AND (scope->>'repository'=${repository} OR scope->>'watchKey'=${key})
      AND state NOT IN ('failed','canceled','completed') AND "expiresAt" > ${new Date()}
    LIMIT 2`.catch(() => null);
  if (!rows || rows.length > 1) return unavailable;
  const [watch] = rows;
  const now = Date.now();
  if (!watch || +watch.expiresAt <= now)
    return (
      label +
      (hi
        ? "Koi current release watch nahi mili."
        : "No current release watch.")
    );
  if (!watch.valid) return unavailable;
  if (last) {
    // A retry also ends in waiting_for_event. Never infer success from
    // the newest run, the release publication date, or the next wake.
    if (
      !watch.lastAt ||
      +watch.lastAt > now ||
      watch.state === "waiting_for_approval"
    )
      return unavailable;
    const at = localTime(watch.lastAt, timeZone);
    const answer = hi
      ? "Pichhla successful release check " + at + " par hua tha."
      : "Last successful release check was " + at + ".";
    return (
      label +
      answer +
      (watch.paused ? (hi ? " Watch paused hai." : " Watch is paused.") : "")
    );
  }
  if (watch.paused)
    return (
      label + (hi ? "Release watch paused hai." : "Release watch is paused.")
    );
  if (watch.state === "waiting_for_approval")
    return (
      label +
      (hi
        ? "Pehle Automations mein release watch activate karo."
        : "Activate this release watch in Automations first.")
    );
  if (watch.state === "running" || watch.state === "verifying")
    return (
      label +
      (hi
        ? "Is check ka result pending hai."
        : "This check’s result is pending.")
    );

  const { wakeAt, attempts, failures } = watch;
  const retry = failures === 1 || failures === 2;
  if (
    watch.state !== "waiting_for_event" ||
    !wakeAt ||
    wakeAt >= watch.expiresAt ||
    attempts < 0 ||
    attempts >= watch.budget ||
    (attempts > 0 && !watch.settled) ||
    (retry ? failures > attempts : failures !== null && failures !== 0)
  )
    return unavailable;

  if (+wakeAt <= now)
    return (
      label +
      (hi
        ? (retry ? "Retry" : "Check") + " due hai. Result pending hai."
        : (retry ? "Retry" : "Check") + " is due. Result pending.")
    );
  const stamp = localTime(wakeAt, timeZone);
  return (
    label +
    (hi
      ? (retry ? "Agla retry " : "Agla check ") +
        stamp +
        " ke liye scheduled hai."
      : (retry ? "Next retry" : "Next check") + " scheduled for " + stamp + ".")
  );
}
