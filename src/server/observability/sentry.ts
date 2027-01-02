import "server-only";
import * as Sentry from "@sentry/nextjs";
import { env } from "@/env";

const jobs = [
  "backfill-integration",
  "corsair-webhook-received",
  "fireflies-transcript-ready",
] as const;
type Job = (typeof jobs)[number];
type Tags = { fn?: Job; scope?: "corsair-webhook.process" };
export type CaptureLevel = "info" | "warning" | "error";
let client: Sentry.NodeClient | undefined;

function notify(
  message:
    | "Pipeline exhausted retries"
    | "Webhook processing failed"
    | "corsair webhook unmatched",
  level: CaptureLevel,
  tags?: Tags,
) {
  if (!env.SENTRY_DSN) return;
  try {
    // No global init, automatic instrumentation or scope enrichment. sendEvent
    // takes a fully prepared event, without request data, traces or attachments.
    client ??= new Sentry.NodeClient({
      dsn: env.SENTRY_DSN,
      integrations: [],
      stackParser: Sentry.defaultStackParser,
      transport: Sentry.makeNodeTransport,
      transportOptions: { bufferSize: 16 },
      includeServerName: false,
      sendClientReports: false,
      sendDefaultPii: false,
      enableLogs: false,
      enableMetrics: false,
    });
    client.sendEvent({ message, level, tags });
  } catch {
    // Never forward a transport failure, DSN or SDK error to another sink.
  }
}

export function captureException(_error: unknown, tags: Tags): void {
  const fn = tags?.fn;
  if (fn && jobs.includes(fn))
    notify("Pipeline exhausted retries", "error", { fn });
  else if (tags?.scope === "corsair-webhook.process")
    notify("Webhook processing failed", "error", {
      scope: "corsair-webhook.process",
    });
}

export function captureMessage(
  message: "corsair webhook unmatched",
  level: CaptureLevel = "info",
): void {
  if (
    message === "corsair webhook unmatched" &&
    ["info", "warning", "error"].includes(level)
  )
    notify(message, level);
}
