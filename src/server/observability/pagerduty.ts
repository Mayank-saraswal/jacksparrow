import "server-only";

import { env } from "@/env";
import { logger } from "@/server/logger";

/**
 * PagerDuty Events API v2 integration. Reserved for pipeline-fatal failures
 * (e.g. an Inngest function exhausting its retries / dead-lettering) — NOT
 * per-event errors. No-op when `PAGERDUTY_ROUTING_KEY` is absent.
 */
export type PagerSeverity = "critical" | "error" | "warning" | "info";

const EVENTS_URL = "https://events.pagerduty.com/v2/enqueue";
const alerts = [
  "backfill-integration exhausted retries",
  "corsair-webhook-received exhausted retries",
  "fireflies-transcript-ready exhausted retries",
] as const;

export async function pageOnCall(
  summary: (typeof alerts)[number],
  severity: PagerSeverity = "error",
): Promise<void> {
  if (
    !env.PAGERDUTY_ROUTING_KEY ||
    !alerts.includes(summary) ||
    !["critical", "error", "warning", "info"].includes(severity)
  )
    return;
  try {
    const res = await fetch(EVENTS_URL, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(3000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routing_key: env.PAGERDUTY_ROUTING_KEY,
        event_action: "trigger",
        payload: {
          summary,
          source: "hedwigs",
          severity,
        },
      }),
    });
    if (!res.ok) {
      logger.error("pagerduty enqueue rejected", { status: res.status });
    }
  } catch {
    logger.error("pagerduty enqueue failed");
  }
}
