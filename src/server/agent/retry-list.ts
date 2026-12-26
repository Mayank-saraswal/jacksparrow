import "server-only";
import { Prisma } from "../../../generated/prisma";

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

export const retryLimit = 5;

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
