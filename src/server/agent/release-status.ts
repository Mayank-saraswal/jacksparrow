import "server-only";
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
};

export async function readReleaseStatus(
  { userId, timeZone }: Identity,
  {
    repository,
    hinglish: hi,
  }: NonNullable<ReturnType<typeof releaseStatusRequest>>,
) {
  if (!repository)
    return hi
      ? "Ek public GitHub repo ka link bhejo."
      : "Send one public GitHub repository link.";

  const key = "release:" + repository;
  const label = repository + " · ";
  const unavailable =
    label +
    (hi
      ? "Agla check confirm nahi hua. Automations mein watch dekho."
      : "I couldn’t confirm the next check. Review the watch in Automations.");

  // One snapshot of the owner's schedule and its matching attempt. Never
  // read release text, task results, or user-entered goals for this reply.
  const rows = await db.$queryRaw<Schedule[]>`
    SELECT state, paused, "wakeAt", "expiresAt", attempts, budget,
      scope->'failures' AS failures,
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
  const stamp = wakeAt.toLocaleString("en-US", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
  return (
    label +
    (hi
      ? (retry ? "Agla retry " : "Agla check ") +
        stamp +
        " ke liye scheduled hai."
      : (retry ? "Next retry" : "Next check") + " scheduled for " + stamp + ".")
  );
}
