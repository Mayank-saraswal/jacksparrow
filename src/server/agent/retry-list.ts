import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "../../../generated/prisma";
import { retryTags } from "./follow-up";

export function localTime(at: Date, timeZone: string) {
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

export function scheduledCheck(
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

export const retryLimit = 5;

export type RetryReader = Pick<Prisma.TransactionClient, "$queryRaw">;
type RetrySnapshot = {
  at: number;
  more: boolean;
  shown: { id: string; version: number; key: string; wakeAt: Date | null }[];
};

// Bind the displayed order to the exact message and watch identities.
// Reaching a deadline or changing the reply language doesn't change a watch.
export function retryCursor(
  kind: keyof typeof retryTags,
  requestId: string,
  content: string,
  { shown, more, at }: RetrySnapshot,
) {
  const refs = shown.map(({ id, version, key, wakeAt }) => [
    id,
    version,
    key,
    wakeAt,
  ]);
  const digest = createHash("sha256")
    .update(JSON.stringify([requestId, content, refs, more, at]))
    .digest("hex");
  return retryTags[kind] + at + ":" + digest;
}

export function retryContext(cursor: string) {
  const kind = cursor.startsWith(retryTags.job) ? "job" : "release";
  const at = retryTimestamp(cursor, kind);
  if (at !== undefined) return { kind, at } as const;
}

export function retryTimestamp(cursor: string, kind: keyof typeof retryTags) {
  const tag = retryTags[kind];
  if (!cursor.startsWith(tag)) return;
  const match = /^(\d+):[a-f0-9]{64}$/.exec(cursor.slice(tag.length));
  if (!match) return;
  const at = Number(match[1]);
  const age = Date.now() - at;
  if (age >= 0 && age < 15 * 60_000) return at;
}

// Both watch types settle a temporary failure and its attempt together.
// Ordinary daily polls can also be waiting_for_event, even after a success.
export function settledRetry(now: Date) {
  return Prisma.sql`w.state='waiting_for_event' AND NOT w.paused
    AND w."wakeAt" < w."expiresAt" AND w.attempts < w.budget
    AND ((w.failures='1'::jsonb AND w.attempts >= 1)
      OR (w.failures='2'::jsonb AND w.attempts >= 2))
    AND r.state='waiting_for_event' AND r."endedAt" <= ${now} AND r."endedAt" < w."wakeAt"`;
}

export function formatRetries(
  title: string,
  items: { target: string; wakeAt: Date }[],
  {
    at,
    more,
    timeZone,
    hi,
  }: { at: number; more: boolean; timeZone: string; hi: boolean },
) {
  const lines = [title + " (" + timeZone + ")"];
  for (const { target, wakeAt } of items) {
    const when =
      +wakeAt <= at
        ? hi
          ? "Retry due hai. Result pending hai."
          : "Retry due. Result pending."
        : localTime(wakeAt, timeZone);
    lines.push("• " + target + " · " + when);
  }
  if (more)
    lines.push(
      hi
        ? "Baaki watches Automations mein dekho."
        : "Review the remaining watches in Automations.",
    );
  return lines.join("\n\n");
}
