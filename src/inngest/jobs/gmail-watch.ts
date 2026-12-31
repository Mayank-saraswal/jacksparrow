import { connectionGrant } from "@/server/privacy/connection";
import { providerEpoch } from "@/server/privacy/derived";
import { inngest } from "../client";
import { db } from "@/server/db";
import { type SupportedPlugin } from "@/server/corsair";
import { startGmailWatch } from "@/server/gmail-watch";

/**
 * Gmail push watch (Phase 5 infra). Corsair receives Gmail Pub/Sub
 * notifications but doesn't start the watch, so we call Gmail users.watch
 * ourselves: once on connect, then on a renewal cron (watches expire ~7 days).
 */

export const gmailWatchOnConnect = inngest.createFunction(
  {
    id: "gmail-watch-on-connect",
    retries: 2,
    triggers: { event: "integration/connected" },
  },
  async ({ event, step }) => {
    const { clerkUserId, plugin, grant, orgId, tenantKind } = event.data as {
      clerkUserId: string;
      plugin: SupportedPlugin;
      grant?: string;
      orgId?: string;
      tenantKind?: string;
    };
    if (plugin !== "gmail") return { skipped: "not-gmail" };

    const workspace = tenantKind === "org" ? orgId : null;
    if (!grant || workspace === undefined) return { skipped: "missing-grant" };
    const tenant = workspace ? "org:" + workspace : clerkUserId;
    return step.run("start-watch", async () => {
      const account = await providerEpoch(tenant, "gmail");
      if (
        !account ||
        grant !== (await connectionGrant(clerkUserId, workspace, plugin))
      )
        return { skipped: "stale-grant" };
      return startGmailWatch(tenant, account);
    });
  },
);

export const gmailWatchRenew = inngest.createFunction(
  { id: "gmail-watch-renew", triggers: { cron: "0 */6 * * *" } },
  async ({ step }) => {
    const tenantIds = await step.run("list-gmail-tenants", async () => {
      return db.$queryRaw<{ tenant: string; stamp: string }[]>`
        SELECT DISTINCT a.tenant_id tenant,encode(intent_grant(a.tenant_id,NULL,'gmail'),'hex') stamp
        FROM corsair_accounts a JOIN corsair_integrations i ON i.id=a.integration_id
        WHERE i.name='gmail' AND privacy_open(a.tenant_id)
        AND (a.tenant_id NOT LIKE 'org:%' OR EXISTS(SELECT FROM organizations o WHERE a.tenant_id='org:'||o.id))`;
    });
    const results = [];
    for (const { tenant, stamp } of tenantIds) {
      if (!tenant || !stamp) continue;
      const r = await step.run(`watch-${tenant}`, () =>
        startGmailWatch(tenant, stamp),
      );
      results.push({ ok: r.ok, error: r.error });
    }
    return { count: tenantIds.length, results };
  },
);
