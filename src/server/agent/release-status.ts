import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "../../../generated/prisma";
import { watchBriefPrefix } from "@/lib/brief-request";
import { githubRepository } from "@/lib/goal";
import type { releaseStatusRequest } from "@/lib/release-request";
import { db } from "@/server/db";
import { previousReply } from "./follow-up";
import type { Identity } from "./goals";

type Schedule = {
  state: string;
  paused: boolean;
  wakeAt: Date | null;
  expiresAt: Date;
  attempts: number;
  budget: number;
  failures: unknown;
  endedAt: Date | null;
  successInWindow: boolean | null;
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
type Reader = Pick<Prisma.TransactionClient, "$queryRaw">;
type Retry = {
  id: string;
  version: number;
  repository: string;
  wakeAt: Date;
  expiresAt: Date;
};

// Two consecutive failures rule out a success on either attempt. Otherwise
// only the latest attempt matters. Older successes can precede a real retry.
const successInWindow = Prisma.sql`(
  t.scope->'lastReleaseCheck'=jsonb_build_object(
    'taskId', t.id, 'repository', t.scope->>'repository', 'attempt', t.attempts)
  OR (t.scope->'failures'='2'::jsonb AND t.attempts >= 2
    AND t.scope->'lastReleaseCheck'=jsonb_build_object(
      'taskId', t.id, 'repository', t.scope->>'repository', 'attempt', t.attempts - 1))
)`;

async function retrySnapshot(client: Reader, userId: string) {
  const now = new Date();
  // Check uniqueness across all current watches before narrowing to retries.
  // A paused or healthy duplicate still makes that repository ambiguous.
  const rows = await client.$queryRaw<Retry[]>`
    WITH watches AS (
      SELECT id, version, state, paused, attempts, budget, "wakeAt", "expiresAt",
        scope->>'repository' AS repository, scope->>'watchKey' AS key,
        scope->'failures' AS failures,
        ${successInWindow} AS "successInWindow",
        scope->>'kind'='release' AND scope->>'source'='GitHub releases'
          AND scope->'everyHours'='24'::jsonb AS valid,
        count(*) OVER (PARTITION BY scope->>'repository') AS repo_count,
        count(*) OVER (PARTITION BY scope->>'watchKey') AS key_count
      FROM assistant_tasks t
      WHERE user_id=${userId} AND workspace IS NULL AND kind='release'
        AND state NOT IN ('failed','canceled','completed') AND "expiresAt" > ${now}
    )
    SELECT w.id, w.version, w.repository, w."wakeAt", w."expiresAt"
    FROM watches w
    JOIN assistant_runs r ON r."taskId"=w.id AND r.attempt=w.attempts
    WHERE w.valid AND w.repo_count=1 AND w.key_count=1 AND w.key='release:' || w.repository
      AND w.state='waiting_for_event' AND NOT w.paused
      AND w."wakeAt" < w."expiresAt" AND w.attempts < w.budget
      AND ((w.failures='1'::jsonb AND w.attempts >= 1)
        OR (w.failures='2'::jsonb AND w.attempts >= 2))
      AND w."successInWindow" IS NOT TRUE
      AND r.state='waiting_for_event' AND r."endedAt" <= ${now} AND r."endedAt" < w."wakeAt"
    ORDER BY w."wakeAt", w.repository, w.id LIMIT ${retryLimit + 1}`.catch(
    () => null,
  );

  if (!rows) return;
  const at = Date.now();
  const valid = rows.filter((row) => {
    const repo = githubRepository.safeParse(row.repository);
    return repo.success && repo.data === row.repository && +row.expiresAt > at;
  });
  return {
    at,
    shown: valid.slice(0, retryLimit),
    more: valid.length > retryLimit || valid.length !== rows.length,
  };
}

type Snapshot = NonNullable<Awaited<ReturnType<typeof retrySnapshot>>>;

// Bind the original assistant reply to the ordered watches behind its links.
// Reaching a deadline alone doesn't change a watch or its saved retry time.
function retryCursor(
  requestId: string,
  content: string,
  { shown, more, at }: Snapshot,
) {
  const refs = shown.map(({ id, version, repository, wakeAt }) => [
    id,
    version,
    repository,
    wakeAt,
  ]);
  const digest = createHash("sha256")
    .update(JSON.stringify([requestId, content, refs, more, at]))
    .digest("hex");
  return "release-retries:v1:" + at + ":" + digest;
}

async function pendingRetries(
  { userId, timeZone }: Identity,
  hi: boolean,
  incomingId: string,
) {
  const snapshot = await retrySnapshot(db, userId);
  if (!snapshot || (!snapshot.shown.length && snapshot.more))
    return hi
      ? "Abhi release retries check nahi ho paayi. Thodi der baad poochho."
      : "I couldn’t check release retries right now. Try again shortly.";
  const { at, shown, more } = snapshot;
  if (!shown.length)
    return hi
      ? "Koi verified GitHub release retry pending nahi hai."
      : "No verified GitHub release retries are pending.";

  const lines: string[] = [];
  for (const row of shown) {
    const when =
      +row.wakeAt <= at
        ? hi
          ? "Retry due hai. Result pending hai."
          : "Retry due. Result pending."
        : localTime(row.wakeAt, timeZone);
    lines.push(
      "• [" +
        row.repository +
        "](https://github.com/" +
        row.repository +
        "/releases) · " +
        when,
    );
  }
  const title = hi
    ? "GitHub releases ki pending retries"
    : "Pending GitHub release retries";
  const answer = [title + " (" + timeZone + ")", ...lines];
  if (more)
    answer.push(
      hi
        ? "Baaki watches Automations mein dekho."
        : "Review the remaining watches in Automations.",
    );
  const text = answer.join("\n\n");
  return {
    text,
    cursor: retryCursor(incomingId, watchBriefPrefix + text, snapshot),
  };
}

export async function readReleaseStatus(
  identity: Identity,
  {
    repository,
    hinglish: hi,
    last = false,
    retries,
    ordinal,
  }: NonNullable<ReturnType<typeof releaseStatusRequest>>,
  incomingId: string,
) {
  if (retries === "clarify")
    return hi
      ? "Saari pending retries ke liye bina link ke poochho."
      : "Ask without a link to see all pending release retries.";
  if (retries === "list") return pendingRetries(identity, hi, incomingId);
  if (retries === "when" && !ordinal)
    return hi
      ? "Repo ka link bhejte waqt position chhod do aur poochho “Agla release check kab hoga?”"
      : "With a repository link, leave out the position and ask “When is my next release check?”";
  if (!ordinal) {
    if (!repository)
      return hi
        ? "Ek public GitHub repo ka link bhejo."
        : "Send one public GitHub repository link.";
    const mode = retries === "status" ? "retry" : last ? "last" : "next";
    return singleStatus(db, identity, repository, hi, mode);
  }

  const clarify =
    retries === "when"
      ? hi
        ? "Repo confirm nahi hui. “Meri pending GitHub release retries dikhao” bolkar nayi list lo, phir retry ka time poochho."
        : "I couldn’t confirm that position. Ask “Show my pending GitHub release retries” for a fresh list, then ask when it will retry."
      : hi
        ? "Pichhli retry list se repo confirm nahi hui. Ek public GitHub repo ka link bhejo aur saath mein poochho “Last successful release check kab hua tha?”"
        : "I couldn’t match that position to a recent retry list. Send one public GitHub repository link with “When was the last successful release check?”";
  const { userId, conversationId } = identity;
  if (!conversationId || identity.workspace) return clarify;
  // Keep the list and the success evidence in one snapshot if the worker
  // settles a retry between the two reads.
  return db
    .$transaction(
      async (tx) => {
        const prior = await previousReply(
          tx,
          userId,
          conversationId,
          incomingId,
        );
        if (!prior?.requestId || prior.expired || !prior.cursor) return clarify;
        const match = /^release-retries:v1:(\d+):[a-f0-9]{64}$/.exec(
          prior.cursor,
        );
        if (!match) return clarify;
        const at = Number(match[1]);
        const age = Date.now() - at;
        if (age < 0 || age >= 15 * 60_000) return clarify;
        const current = await retrySnapshot(tx, userId);
        if (
          !current ||
          prior.cursor !==
            retryCursor(prior.requestId, prior.content, { ...current, at })
        )
          return clarify;
        const selected = current.shown[ordinal - 1];
        if (!selected) return clarify;
        // The revalidated list already includes the saved retry deadline.
        if (retries === "when")
          return scheduledCheck(
            selected.repository,
            selected.wakeAt,
            identity.timeZone,
            hi,
            true,
          );
        return singleStatus(tx, identity, selected.repository, hi, "last");
      },
      { isolationLevel: "RepeatableRead" },
    )
    .catch(() => clarify);
}

async function singleStatus(
  client: Reader,
  { userId, timeZone }: Identity,
  repository: string,
  hi: boolean,
  mode: "next" | "last" | "retry",
) {
  const last = mode === "last";
  const key = "release:" + repository;
  const label = repository + " · ";
  const unavailable =
    label +
    {
      retry: hi
        ? "Retry ka status confirm nahi hua. Automations mein watch dekho."
        : "I can’t verify the retry status. Review the watch in Automations.",
      last: hi
        ? "Pichhle successful release check ka time confirm nahi hua."
        : "I can’t verify the time of the last successful release check.",
      next: hi
        ? "Agla check confirm nahi hua. Automations mein watch dekho."
        : "I couldn’t confirm the next check. Review the watch in Automations.",
    }[mode];

  // One snapshot of the owner's schedule and its matching attempt. Never
  // read release text, task results, or user-entered goals for this reply.
  const rows = await client.$queryRaw<Schedule[]>`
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
      (SELECT r."endedAt" FROM assistant_runs r WHERE r."taskId"=t.id
        AND r.attempt=t.attempts AND r.attempt >= 1 AND r.state='waiting_for_event') AS "endedAt",
      CASE WHEN ${!last} THEN ${successInWindow} END AS "successInWindow"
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
    (attempts > 0 && !watch.endedAt) ||
    (retry && watch.successInWindow) ||
    (retry ? failures > attempts : failures !== null && failures !== 0)
  )
    return unavailable;

  if (mode === "retry") {
    // A cleared failure counter alone cannot prove that a retry succeeded.
    // Require the latest finished run, not an older success on the same watch.
    const { endedAt } = watch;
    if (!endedAt || +endedAt > now || endedAt >= wakeAt) return unavailable;
    if (!retry) {
      if (failures !== 0 || !watch.successInWindow) return unavailable;
      const at = localTime(endedAt, timeZone);
      return (
        label +
        (hi
          ? "Koi retry pending nahi hai. " + at + " par check successful hua."
          : "No retry pending. The latest check succeeded at " + at + ".")
      );
    }
  }
  return scheduledCheck(repository, wakeAt, timeZone, hi, retry);
}

function scheduledCheck(
  repository: string,
  wakeAt: Date,
  timeZone: string,
  hi: boolean,
  retry: boolean,
) {
  const label = repository + " · ";
  if (+wakeAt <= Date.now())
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
