import { directFetch } from "@/server/scale/http";
import { providerEpoch } from "@/server/privacy/derived";
import "server-only";

import { getTenant } from "@/server/scale/tenant";
import { corsair } from "@/server/corsair";

const GMAIL_WATCH_URL = "https://gmail.googleapis.com/gmail/v1/users/me/watch";

export interface GmailWatchResult {
  ok: boolean;
  historyId?: string;
  expiration?: string;
  error?: string;
}

/**
 * Starts (or refreshes) a Gmail push watch for a tenant. Corsair receives the
 * resulting Pub/Sub notifications, but it has no `watch` operation — so we call
 * Gmail's REST `users.watch` directly.
 *
 * Gmail watches expire after 7 days, so this is also run on a renewal cron.
 */
export async function startGmailWatch(
  clerkUserId: string,
  expected: string,
): Promise<GmailWatchResult> {
  const current = async () =>
    expected && expected === (await providerEpoch(clerkUserId, "gmail"));
  const stale = { ok: false, error: "grant_changed" };
  if (!(await current())) return stale;
  const topicName = await corsair.keys.gmail.get_topic_id();
  if (!topicName) return { ok: false, error: "no_topic_id" };

  const tenant = getTenant(clerkUserId);

  // A cheap API call forces Corsair to refresh the access token if it's stale,
  // so the token we read next is valid.
  try {
    if (!(await current())) return stale;
    await tenant.gmail.api.labels.list({});
  } catch {
    return {
      ok: false,
      error: "token_refresh_failed",
    };
  }

  const accessToken = await tenant.gmail.keys.get_access_token();
  if (!accessToken) return { ok: false, error: "no_access_token" };

  if (!(await current())) return stale;
  const res = await directFetch(
    "gmail",
    "write",
    { kind: "user", userId: clerkUserId },
    GMAIL_WATCH_URL,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ topicName }),
    },
    async () => {
      if (!(await current())) throw Error("Grant changed");
    },
  );

  if (!res.ok) {
    return { ok: false, error: `watch_failed_${res.status}` };
  }

  const data = (await res.json()) as {
    historyId?: string;
    expiration?: string;
  };
  if (!(await current())) return stale;
  if (!clerkUserId.startsWith("org:")) {
    const { observeWatch } = await import("@/server/scale/mail-page");
    if (
      !(await observeWatch(
        clerkUserId,
        expected,
        data.historyId,
        data.expiration,
      ))
    )
      return { ok: false, error: "watch_unconfirmed" };
  }
  return { ok: true, historyId: data.historyId, expiration: data.expiration };
}
