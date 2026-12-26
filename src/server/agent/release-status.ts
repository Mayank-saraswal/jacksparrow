import "server-only";
import { Prisma } from "../../../generated/prisma";
import { watchBriefPrefix } from "@/lib/brief-request";
import { githubRepository } from "@/lib/goal";
import type { releaseStatusRequest } from "@/lib/release-request";
import type { retryTimeRequest } from "@/lib/retry-time-request";
import { jobRetrySnapshot } from "./job-retries";
import { db } from "@/server/db";
import {
  formatRetries,
  localTime,
  retryLimit,
  retryContext,
  retryCursor,
  type RetryReader,
  settledRetry,
} from "./retry-list";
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

async function retrySnapshot(client: RetryReader, userId: string) {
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
      AND w."successInWindow" IS NOT TRUE AND ${settledRetry(now)}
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
    shown: valid
      .slice(0, retryLimit)
      .map((row) => ({ ...row, key: row.repository })),
    more: valid.length > retryLimit || valid.length !== rows.length,
  };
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

  const text = formatRetries(
    hi
      ? "GitHub releases ki pending retries"
      : "Pending GitHub release retries",
    shown.map(({ repository, wakeAt }) => ({
      target:
        "[" + repository + "](https://github.com/" + repository + "/releases)",
      wakeAt,
    })),
    { at, more, timeZone, hi },
  );
  return {
    text,
    cursor: retryCursor(
      "release",
      incomingId,
      watchBriefPrefix + text,
      snapshot,
    ),
  };
}

export async function readWatchStatus(
  identity: Identity,
  request: NonNullable<
    ReturnType<typeof releaseStatusRequest | typeof retryTimeRequest>
  >,
  incomingId: string,
) {
  const { hinglish: hi, ordinal } = request;
  const timing = "kind" in request;
  if (!timing) {
    const { repository, last, retries } = request;
    if (retries === "clarify")
      return hi
        ? "Saari pending retries ke liye bina link ke poochho."
        : "Ask without a link to see all pending release retries.";
    if (retries === "list") return pendingRetries(identity, hi, incomingId);
    if (!ordinal) {
      if (!repository)
        return hi
          ? "Ek public GitHub repo ka link bhejo."
          : "Send one public GitHub repository link.";
      const mode = retries === "status" ? "retry" : last ? "last" : "next";
      return singleStatus(db, identity, repository, hi, mode);
    }
  }
  if (!ordinal)
    return hi
      ? "Position aur link saath mat bhejo. List ke baad sirf position se poochho."
      : "With a link, leave out the position. To use a position, ask after the list without a link.";

  const kind = timing ? request.kind : "release";
  const clarify = timing
    ? hi
      ? "Position confirm nahi hui. Pending retries ki nayi list lo, phir retry ka time poochho."
      : "I couldn’t confirm that position. Ask for a fresh list of pending retries, then ask when it will retry."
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
        const context = retryContext(prior.cursor);
        if (!context || (kind !== "either" && kind !== context.kind))
          return clarify;
        const current =
          context.kind === "job"
            ? await jobRetrySnapshot(tx, userId, hi)
            : await retrySnapshot(tx, userId);
        if (
          !current ||
          prior.cursor !==
            retryCursor(context.kind, prior.requestId, prior.content, {
              ...current,
              at: context.at,
            })
        )
          return clarify;
        const selected = current.shown[ordinal - 1];
        if (!selected) return clarify;
        if (timing)
          return scheduledCheck(
            "target" in selected ? selected.target : selected.repository,
            selected.wakeAt,
            identity.timeZone,
            hi,
            true,
          );
        return singleStatus(tx, identity, selected.key, hi, "last");
      },
      { isolationLevel: "RepeatableRead" },
    )
    .catch(() => clarify);
}

async function singleStatus(
  client: RetryReader,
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
  target: string,
  wakeAt: Date,
  timeZone: string,
  hi: boolean,
  retry: boolean,
) {
  const label = target + " · ";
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
