import { inngest } from "../client";

// Keep existing event IDs recognizable when draining older registrations.
// Starting or renewing users.watch is a provider mutation. Until a verified
// Pub/Sub binding exists, do neither. Targeted reply reads are independent.
const unavailable = async () => ({ skipped: "push-unavailable" });
export const gmailWatchOnConnect = inngest.createFunction(
  {
    id: "gmail-watch-on-connect",
    retries: 2,
    triggers: { event: "integration/connected" },
  },
  unavailable,
);

export const gmailWatchRenew = inngest.createFunction(
  { id: "gmail-watch-renew", triggers: { cron: "0 */6 * * *" } },
  unavailable,
);
