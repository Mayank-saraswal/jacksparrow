import { inngest } from "../client";
import { captureException } from "@/server/observability/sentry";
import { pageOnCall } from "@/server/observability/pagerduty";

// Quarantine old queued children, including direct replays with forged IDs.
// The legacy event has no authenticated installation, grant, transcript
// revision or durable consent. Do not retrieve content or record it in steps.
// Retain the function ID so a stale delivery has an explicit terminal result.
export const firefliesTranscriptReady = inngest.createFunction(
  {
    id: "fireflies-transcript-ready",
    retries: 3,
    concurrency: { key: "event.data.tenantId", limit: 2 },
    throttle: { key: "event.data.tenantId", limit: 30, period: "1m" },
    triggers: { event: "fireflies/transcript.ready" },
    onFailure: async () => {
      captureException(Error("Transcript retries exhausted"), { fn: "fireflies-transcript-ready" });
      await pageOnCall(
        "fireflies-transcript-ready exhausted retries",
        "error",
      );
    },
  },
  async () => ({ skipped: "unverified-subscription" }),
);
