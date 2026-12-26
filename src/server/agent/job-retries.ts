import "server-only";
import { watchBriefPrefix } from "@/lib/brief-request";
import { cityAlertInput, jobLink, openingKey, type Goal } from "@/lib/goal";
import type { jobRetryRequest } from "@/lib/job-retry-request";
import { db } from "@/server/db";
import type { Identity } from "./goals";
import { jobBoardNames } from "./job-providers";
import {
  formatRetries,
  retryCursor,
  retryLimit,
  settledRetry,
  type RetryReader,
} from "./retry-list";

type Retry = {
  id: string;
  version: number;
  board: NonNullable<Goal["board"]>;
  company: string;
  jobId: string;
  key: string;
  alert: unknown;
  wakeAt: Date;
  expiresAt: Date;
};

// A condition describes the alert, not the current availability of the job.
function retryTarget(
  { board, company, jobId, key, alert }: Retry,
  hi: boolean,
) {
  const url = jobLink(board, company, jobId);
  const parsed = cityAlertInput.nullable().safeParse(alert);
  if (!url || !parsed.success) return;
  const city = parsed.data ?? undefined;
  if (key !== openingKey(url, city)) return;
  const link = `[${company} · ${jobBoardNames[board]} · ${jobId}](${url})`;
  if (!city) return link;
  if (board !== "lever" && board !== "lever-eu") return;
  const listed = city.mode === "listed";
  const condition = hi
    ? city.label + (listed ? " mein listing ka alert" : " se hatne ka alert")
    : "Alert: " + (listed ? "Listed in " : "Removed from ") + city.label;
  return link + " · " + condition;
}

export async function jobRetrySnapshot(
  client: RetryReader,
  userId: string,
  hi: boolean,
) {
  const now = new Date();
  // Include healthy and paused watches when checking uniqueness. A posting
  // can have several independent alerts, even for the same location.
  const scanLimit = 64;
  const rows = await client.$queryRaw<Retry[]>`
    WITH watches AS (
      SELECT id, version, state, paused, attempts, budget, "wakeAt", "expiresAt",
        COALESCE(scope->>'board', 'greenhouse') AS board,
        scope->>'company' AS company, scope->>'jobId' AS "jobId",
        scope->>'watchKey' AS key, scope->'cityAlert' AS alert,
        scope->'failures' AS failures,
        scope->>'kind'='opening' AND scope->'everyHours'='24'::jsonb
          AND (NOT (scope ? 'board') OR jsonb_typeof(scope->'board')='string')
          AND scope->>'source'=COALESCE(scope->>'board', 'greenhouse')
          AND jsonb_typeof(scope->'company')='string'
          AND jsonb_typeof(scope->'jobId')='string'
          AND (NOT (scope ? 'cityAlert') OR jsonb_typeof(scope->'cityAlert')='object')
          AND scope #> '{cityChoices,version}' IS DISTINCT FROM to_jsonb(version) AS valid,
        count(*) OVER (PARTITION BY scope->>'watchKey') AS key_count,
        count(*) OVER (PARTITION BY COALESCE(scope->>'board', 'greenhouse'),
          scope->>'company', scope->>'jobId', scope #>> '{cityAlert,mode}',
          lower(trim(scope #>> '{cityAlert,label}'))) AS target_count
      FROM assistant_tasks
      WHERE user_id=${userId} AND workspace IS NULL AND kind='opening'
        AND state NOT IN ('failed','canceled','completed') AND "expiresAt" > ${now}
    )
    SELECT w.id, w.version, w.board, w.company, w."jobId", w.key, w.alert, w."wakeAt", w."expiresAt"
    FROM watches w
    JOIN assistant_runs r ON r."taskId"=w.id AND r.attempt=w.attempts
    WHERE w.valid AND w.key_count=1 AND w.target_count=1 AND ${settledRetry(now)}
      AND NOT EXISTS (SELECT 1 FROM assistant_events e WHERE e."taskId"=w.id
        AND (e.key='wake:' || w.attempts OR
          (w.failures='2'::jsonb AND e.key='wake:' || (w.attempts - 1))))
    ORDER BY w."wakeAt", w.company, w.key, w.id LIMIT ${scanLimit + 1}`.catch(
    () => null,
  );

  const at = Date.now();
  const items = [];
  for (const row of rows ?? []) {
    const target = retryTarget(row, hi);
    if (target && +row.expiresAt > at)
      items.push({
        target,
        id: row.id,
        version: row.version,
        key: row.key,
        wakeAt: row.wakeAt,
      });
    if (items.length > retryLimit) break;
  }
  // A truncated scan full of malformed targets cannot prove an empty list.
  if (!rows || (rows.length > scanLimit && items.length <= retryLimit)) return;
  return {
    at,
    shown: items.slice(0, retryLimit),
    more: items.length > retryLimit,
  };
}

export async function pendingJobRetries(
  { userId, timeZone }: Identity,
  { hinglish: hi, clarify }: NonNullable<ReturnType<typeof jobRetryRequest>>,
  incomingId: string,
) {
  if (clarify)
    return hi
      ? "Saari pending job retries ke liye bina link ke poochho."
      : "Ask without a link to see all pending job retries.";
  const snapshot = await jobRetrySnapshot(db, userId, hi);
  if (!snapshot)
    return hi
      ? "Abhi job retries check nahi ho paayi. Thodi der baad poochho."
      : "I couldn’t check job retries right now. Try again shortly.";
  const { shown, at, more } = snapshot;
  if (!shown.length)
    return hi
      ? "Koi verified job retry pending nahi hai."
      : "No verified job retries are pending.";
  const text = formatRetries(
    hi ? "Jobs ki pending retries" : "Pending job retries",
    shown,
    { at, more, timeZone, hi },
  );
  return {
    text,
    cursor: retryCursor("job", incomingId, watchBriefPrefix + text, snapshot),
  };
}
