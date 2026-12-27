import "server-only";
import { Prisma } from "../../../generated/prisma";
import { watchBriefPrefix } from "@/lib/brief-request";
import { cityAlertInput, jobLink, openingKey, type Goal } from "@/lib/goal";
import type { jobRetryRequest } from "@/lib/job-retry-request";
import {
  linkedJobRetry,
  type linkedJobRetryChoice,
} from "@/lib/linked-job-retry";
import { db } from "@/server/db";
import { previousReply, retryTags } from "./follow-up";
import type { Identity } from "./goals";
import { jobBoardNames } from "./job-providers";
import {
  formatRetries,
  retryCursor,
  retryLimit,
  retryTimestamp,
  scheduledCheck,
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
  wakeAt: Date | null;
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

// Keep all current watches until a direct question has been disambiguated.
// A paused or healthy sibling still makes a plain link ambiguous.
function jobWatches(userId: string) {
  const now = new Date();
  return Prisma.sql`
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
    ), checked AS (
      SELECT w.id, w.version, w.board, w.company, w."jobId", w.key, w.alert, w."wakeAt", w."expiresAt",
        w.valid AND w.key_count=1 AND w.target_count=1 AND ${settledRetry(now)}
          AND NOT EXISTS (SELECT 1 FROM assistant_events e WHERE e."taskId"=w.id
            AND (e.key='wake:' || w.attempts OR
              (w.failures='2'::jsonb AND e.key='wake:' || (w.attempts - 1)))) AS pending
      FROM watches w
      LEFT JOIN assistant_runs r ON r."taskId"=w.id AND r.attempt=w.attempts
    )`;
}

type Request = NonNullable<ReturnType<typeof linkedJobRetry>>;
type Candidate = Retry & { pending: boolean | null };
const scanLimit = 64;

function postingWatches(
  client: RetryReader,
  userId: string,
  job: NonNullable<Request["job"]>,
  key?: string,
) {
  // Include healthy and paused siblings. A choice needs a stable view of
  // the whole set, even when the requested alert is beyond the first two.
  return client.$queryRaw<Candidate[]>`
    ${jobWatches(userId)}
    SELECT * FROM checked WHERE board=${job.board} AND company=${job.company}
      AND "jobId"=${job.jobId} ${key ? Prisma.sql`AND key=${key}` : Prisma.empty}
    ORDER BY id LIMIT ${key ? 2 : scanLimit + 1}`;
}

function choiceCursor(
  requestId: string,
  content: string,
  rows: Candidate[],
  at: number,
) {
  if (rows.length < 2 || rows.length > scanLimit) return;
  if (
    rows.some((row) => !retryTarget(row, false) || +row.expiresAt <= Date.now())
  )
    return;
  // A change in retry eligibility also invalidates the question, even if
  // the worker kept the same task version and daily wake time.
  const shown = rows.map(({ id, version, key, pending, wakeAt }) => ({
    id,
    version,
    key,
    wakeAt: pending ? wakeAt : null,
  }));
  return retryCursor("jobChoice", requestId, content, {
    shown,
    more: false,
    at,
  });
}

function unavailable(hi: boolean) {
  return hi
    ? "Abhi job retry check nahi ho paayi. Thodi der baad poochho."
    : "I couldn’t check this job retry right now. Try again shortly.";
}

export async function linkedJobRetryStatus(
  { userId, timeZone }: Identity,
  { job, condition, hinglish: hi }: Request,
  incomingId: string,
) {
  const url = job && jobLink(job.board, job.company, job.jobId);
  if (!job || !url)
    return hi
      ? "Sawaal ke saath ek job link bhejo. Location alert ke liye city aur listing ya removal bhi batao."
      : "Send one job link with your question. For a location alert, include the city and listing or removal.";

  const key =
    condition &&
    openingKey(url, condition === "general" ? undefined : condition);
  const rows = await postingWatches(db, userId, job, key).catch(() => null);
  if (!rows) return unavailable(hi);
  if (!condition && rows.length > 1) {
    const text = hi
      ? "Kaunsa alert check karna hai? 15 minute ke andar yahin “general watch” likho ya apni city ke saath “Pune wali listing” ya “Pune wala removal” jaisa reply bhejo."
      : "Which alert do you mean? Reply here within 15 minutes with “general watch” or your city and condition, like “Pune listing” or “Pune removal”.";
    const cursor = choiceCursor(
      incomingId,
      watchBriefPrefix + text,
      rows,
      Date.now(),
    );
    if (cursor) return { text, cursor };
    return hi
      ? "Kaunsa alert check karna hai? Sahi region ke link ke saath poochho “Is job ka general retry kab hoga?” ya apni city ke liye “Pune wale listing alert ka retry kab hoga?” Hatne ke liye “removal” likho."
      : "Which alert do you mean? Send the link for the correct region with “When will the general job watch retry?” or use your city in “When will the Pune listing alert retry?” Use “removal” for a removal alert.";
  }
  return retryAnswer(rows.length === 1 ? rows[0] : undefined, timeZone, hi);
}

export async function chosenJobRetry(
  { userId, conversationId, workspace, timeZone }: Identity,
  {
    condition,
    hinglish: hi,
    contextOnly,
  }: NonNullable<ReturnType<typeof linkedJobRetryChoice>>,
  incomingId: string,
) {
  const clarify = hi
    ? "Alert confirm nahi hua. Job link aur alert ke saath dobara poochho."
    : "I couldn’t confirm that alert. Ask again with the job link and alert.";
  if (!conversationId || workspace) return clarify;
  return db
    .$transaction(
      async (tx) => {
        const prior = await previousReply(
          tx,
          userId,
          conversationId,
          incomingId,
          "status",
        );
        if (contextOnly && !prior?.cursor?.startsWith(retryTags.jobChoice))
          return;
        if (
          !prior?.requestId ||
          !prior.requestContent ||
          prior.expired ||
          !prior.cursor
        )
          return clarify;
        const at = retryTimestamp(prior.cursor, "jobChoice");
        if (at === undefined) return clarify;
        const request = linkedJobRetry(prior.requestContent);
        if (!request?.job || request.condition) return clarify;
        const job = request.job;
        const url = jobLink(job.board, job.company, job.jobId);
        if (!url) return clarify;
        const rows = await postingWatches(tx, userId, job);
        if (
          choiceCursor(prior.requestId, prior.content, rows, at) !==
          prior.cursor
        )
          return clarify;
        const key = openingKey(
          url,
          condition === "general" ? undefined : condition,
        );
        const selected = rows.filter((row) => row.key === key);
        if (selected.length !== 1) return clarify;
        return retryAnswer(selected[0], timeZone, hi);
      },
      { isolationLevel: "RepeatableRead" },
    )
    .catch(() => unavailable(hi));
}

function retryAnswer(
  row: Candidate | undefined,
  timeZone: string,
  hi: boolean,
) {
  if (row?.pending && row.wakeAt && +row.expiresAt > Date.now()) {
    const target = retryTarget(row, hi);
    if (target) return scheduledCheck(target, row.wakeAt, timeZone, hi, true);
  }
  return hi
    ? "Koi verified retry pending nahi hai. Watch Automations mein dekho."
    : "No verified retry is pending for that watch. Check Automations for its status.";
}

export async function jobRetrySnapshot(
  client: RetryReader,
  userId: string,
  hi: boolean,
) {
  const rows = await client.$queryRaw<Retry[]>`
    ${jobWatches(userId)}
    SELECT * FROM checked WHERE pending
    ORDER BY "wakeAt", company, key, id LIMIT ${scanLimit + 1}`.catch(
    () => null,
  );

  const at = Date.now();
  const items = [];
  for (const row of rows ?? []) {
    const target = retryTarget(row, hi);
    if (target && row.wakeAt && +row.expiresAt > at)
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
