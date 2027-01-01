import {
  calendarCheckStatus,
  queueCalendarChecks,
} from "@/server/scale/calendar-recheck";
import { connectionGrant } from "@/server/privacy/connection";
import { isCloudPlugin } from "@/lib/cloud-request";
import { z } from "zod";

import {
  createTRPCRouter,
  orgAdminProcedure,
  protectedProcedure,
} from "@/server/api/trpc";
import {
  corsair,
  getConnectionStatus,
  getCloudStatus,
  USER_PLUGINS,
  ORG_PLUGINS,
} from "@/server/corsair";
import { inngest } from "@/inngest/client";

export type PluginConnectionState =
  | "key_saved"
  | "connected"
  | "missing_credentials"
  | "not_connected";

const pluginInput = z.object({
  plugin: z.enum(["gmail", "googlecalendar", "outlook"]),
});

export const integrationsRouter = createTRPCRouter({
  // Only the subscriber can pull the coalesced activity record. No
  // channel name, message, delivery ID, credentials or account ID leave.
  connectorActivity: orgAdminProcedure
    .input(z.strictObject({ after: z.string().uuid().optional() }))
    .query(async ({ ctx, input }) => {
      const { signalsEnabled, connectorActivity } =
        await import("@/server/scale/connector-events");
      if (!signalsEnabled()) return [];
      const status = await getConnectionStatus({
        kind: "org",
        orgId: ctx.orgId,
      });
      if (status.slack !== "connected") return [];
      return connectorActivity(ctx.userId, ctx.orgId, input.after);
    }),
  forgetConnectorActivity: orgAdminProcedure
    .input(
      z.strictObject({ id: z.string().uuid(), confirm: z.literal("forget") }),
    )
    .mutation(async ({ ctx, input }) => {
      const { forgetSignal } = await import("@/server/scale/connector-events");
      return {
        removed: (await forgetSignal(ctx.userId, ctx.orgId, input.id)) === 1,
      };
    }),

  /**
   * Connection status for each personal (user-level) integration, scoped to the
   * signed-in user. Slack is org-level and surfaced on the org settings page.
   */
  status: protectedProcedure.query(async ({ ctx }) => {
    const [status, saved] = await Promise.all([
      getConnectionStatus({ kind: "user", userId: ctx.userId }),
      getCloudStatus(ctx.userId),
    ]);

    return USER_PLUGINS.map((plugin) => ({
      plugin,
      state: isCloudPlugin(plugin)
        ? saved.includes(plugin)
          ? "key_saved"
          : "not_connected"
        : (status[plugin] ?? "not_connected"),
    }));
  }),

  /**
   * Connection status for organization-level integrations.
   */
  orgStatus: protectedProcedure.query(async ({ ctx }) => {
    if (!ctx.orgId) {
      return ORG_PLUGINS.map((plugin) => ({
        plugin,
        state: "not_connected" as const,
      }));
    }

    const status = await corsair.manage.connectionStatus.get({
      tenantId: `org:${ctx.orgId}`,
    });

    return ORG_PLUGINS.map((plugin) => ({
      plugin,
      state: status[plugin] ?? "not_connected",
    }));
  }),

  /**
   * Backfill state per plugin for the current user, derived from the timestamps
   * the Inngest backfill job writes. `backfilledAt === null` while a connected
   * integration is still syncing.
   */
  getSyncStatus: protectedProcedure.query(async ({ ctx }) => {
    const user = await ctx.db.user.findUnique({
      where: { id: ctx.userId },
      select: {
        gmailBackfilledAt: true,
        calendarBackfilledAt: true,
        outlookBackfilledAt: true,
      },
    });

    return {
      gmail: { backfilledAt: user?.gmailBackfilledAt ?? null },
      googlecalendar: {
        backfilledAt: user?.calendarBackfilledAt ?? null,
        recheck: ctx.orgId ? "limited" : await calendarCheckStatus(ctx.userId),
      },
      outlook: { backfilledAt: user?.outlookBackfilledAt ?? null },
    };
  }),

  /**
   * Backfill state per org-level plugin (gmail / outlook). Mirrors getSyncStatus
   * but reads from the Organization row so the org-integrations UI can poll for
   * resync progress.
   */
  getOrgSyncStatus: protectedProcedure.query(async ({ ctx }) => {
    if (!ctx.orgId) {
      return {
        gmail: { backfilledAt: null },
        outlook: { backfilledAt: null },
      };
    }

    const org = await ctx.db.organization.findUnique({
      where: { id: ctx.orgId },
      select: {
        gmailBackfilledAt: true,
        outlookBackfilledAt: true,
      },
    });

    return {
      gmail: { backfilledAt: org?.gmailBackfilledAt ?? null },
      outlook: { backfilledAt: org?.outlookBackfilledAt ?? null },
    };
  }),

  /**
   * Manually re-run the backfill for a plugin. Clears the timestamp (so the UI
   * shows a syncing state again) and re-emits the Inngest event.
   */
  resync: protectedProcedure
    .input(pluginInput)
    .mutation(async ({ ctx, input }) => {
      const data =
        input.plugin === "gmail"
          ? { gmailBackfilledAt: null }
          : input.plugin === "outlook"
            ? { outlookBackfilledAt: null }
            : { calendarBackfilledAt: null };

      const requested = new Date();
      const grant = await connectionGrant(ctx.userId, null, input.plugin);
      await ctx.db.user.upsert({
        where: { id: ctx.userId },
        create: { id: ctx.userId, ...data },
        update: data,
      });

      await inngest.send({
        name: "integration/connected",
        data: { clerkUserId: ctx.userId, plugin: input.plugin, grant },
      });

      if (input.plugin === "googlecalendar" && !ctx.orgId) {
        await queueCalendarChecks(ctx.userId, grant, requested);
      }
      return { ok: true };
    }),

  /**
   * Manually re-run the backfill for an org-level plugin. Clears the org-level
   * backfilledAt timestamp (so the UI shows a syncing state) then re-emits the
   * Inngest event.
   */
  orgResync: orgAdminProcedure
    .input(z.object({ plugin: z.enum(["gmail", "outlook"]) }))
    .mutation(async ({ ctx, input }) => {
      if (!ctx.orgId) {
        throw new Error("No active organization");
      }

      // Clear the backfilledAt timestamp so polling picks up the syncing state.
      const data =
        input.plugin === "gmail"
          ? { gmailBackfilledAt: null }
          : { outlookBackfilledAt: null };

      const grant = await connectionGrant(ctx.userId, ctx.orgId, input.plugin);
      await ctx.db.organization.upsert({
        where: { id: ctx.orgId },
        create: { id: ctx.orgId, name: "Organization", ...data },
        update: data,
      });

      await inngest.send({
        name: "integration/connected",
        data: {
          clerkUserId: ctx.userId,
          plugin: input.plugin,
          tenantKind: "org",
          grant,
          orgId: ctx.orgId,
        },
      });

      return { ok: true };
    }),
});
