import { wakeTurn } from "@/server/scale/worker";
import { recoverReplies } from "@/inngest/jobs/recover-replies";
import { assistantDelivery } from "@/inngest/jobs/delivery";
import { scheduledReceipt } from "@/inngest/jobs/scheduled-receipt";
import {
  assistantClock,
  turnClock,
  receiptClock,
  backgroundClock,
  wakeDeadline,
  wakeReceipt,
} from "@/inngest/jobs/recovery";
import {
  wakeAssistant,
  syncClock,
  maintenanceClock,
  notificationClock,
  mailClock,
  mailReceiptClock,
  memoryClock,
  exportClock,
} from "@/inngest/jobs/assistant";
// src/app/api/inngest/route.ts
import { serve } from "inngest/next";
import { inngest } from "../../../inngest/client";
import {
  accountDelete,
  accountDeletionSweep,
  accountExport,
  analyticsBackfill,
  analyticsCron,
  auditExport,
  autoSummarizeThread,
  backfillIntegration,
  billingSeatsSync,
  clerkMembershipSync,
  clerkOrgSync,
  corsairWebhookReceived,
  firefliesTranscriptReady,
  followUpReminders,
  gmailWatchOnConnect,
  gmailWatchRenew,
  memberOffboarding,
  processTask,
  retentionPurge,
  retentionPurgeCron,
  ruleSuggestionsCron,
  scheduledSend,
  scoreInboxBackfill,
  searchEmbeddingsBackfill,
  snoozeWake,
  summarizeBackfill,
  dodoWebhookReceived,
  styleBackfill,
  styleIngestSent,
  styleProfileRegenerate,
} from "../../../inngest/functions";

export const maxDuration = 120;
const handlers = serve({
  ...(process.env.HEDWIGS_BUILD_STAGE === "active"
    ? {
        serveOrigin: "https://www.hedwigs.site",
        servePath: "/api/inngest",
        enableUnauthedSync: false,
      }
    : {}),
  client: inngest,
  functions: [
    wakeAssistant,
    wakeTurn,
    assistantClock,
    turnClock,
    receiptClock,
    backgroundClock,
    wakeDeadline,
    wakeReceipt,
    syncClock,
    maintenanceClock,
    notificationClock,
    mailClock,
    mailReceiptClock,
    memoryClock,
    exportClock,
    recoverReplies,
    assistantDelivery,
    processTask,
    backfillIntegration,
    corsairWebhookReceived,
    autoSummarizeThread,
    summarizeBackfill,
    firefliesTranscriptReady,
    gmailWatchOnConnect,
    gmailWatchRenew,
    scoreInboxBackfill,
    searchEmbeddingsBackfill,
    snoozeWake,
    scheduledSend,
    scheduledReceipt,
    followUpReminders,
    styleIngestSent,
    styleBackfill,
    styleProfileRegenerate,
    ruleSuggestionsCron,
    clerkOrgSync,
    clerkMembershipSync,
    dodoWebhookReceived,
    billingSeatsSync,
    memberOffboarding,
    retentionPurgeCron,
    retentionPurge,
    analyticsCron,
    analyticsBackfill,
    accountExport,
    accountDeletionSweep,
    accountDelete,
    auditExport,
  ],
});

// Keep the health-only candidate inert even if middleware is skipped.
function unavailable() {
  return Response.json(
    { ok: false },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}
const held = process.env.HEDWIGS_BUILD_STAGE === "verify";
export const GET = held ? unavailable : handlers.GET;
export const PUT = held ? unavailable : handlers.PUT;
export const POST = held ? unavailable : handlers.POST;
