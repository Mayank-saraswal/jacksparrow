"use client";

import * as React from "react";
import { motion } from "framer-motion";
import {
  CheckCircle,
  Warning,
  CircleNotch,
  ArrowsClockwise,
} from "@phosphor-icons/react";

import { isCloudPlugin } from "@/lib/cloud-request";
import { cloudMeta, CloudConnection } from "./cloud-connection";
import { api } from "@/trpc/react";
import type { USER_PLUGINS } from "@/server/corsair";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type SupportedPlugin = (typeof USER_PLUGINS)[number];

const BACKFILL_PLUGINS = ["gmail", "googlecalendar", "outlook"] as const;
type BackfillPlugin = (typeof BACKFILL_PLUGINS)[number];

function isBackfillPlugin(p: string): p is BackfillPlugin {
  return (BACKFILL_PLUGINS as readonly string[]).includes(p);
}

const PLUGIN_META: Record<
  Exclude<SupportedPlugin, keyof typeof cloudMeta>,
  { name: string; description: string; logo: string; example?: string }
> = {
  gmail: {
    name: "Gmail",
    description: "Read, send, and organize email from your Google account.",
    logo: "/logo/gmail.svg",
  },
  googlecalendar: {
    name: "Google Calendar",
    description: "Sync events and availability from your calendars.",
    logo: "/logo/google-calendar.svg",
  },
  googledrive: {
    name: "Google Drive",
    description: "Find files by name and open the original. Metadata only.",
    logo: "/logo/drive-reader.svg",
  },
  googledocs: {
    name: "Google Docs",
    description: "Read and summarize a document you select.",
    logo: "/logo/docs-reader.svg",
  },
  googlesheets: {
    name: "Google Sheets",
    description: "Check a range of cells in a spreadsheet you select.",
    logo: "/logo/sheets-reader.svg",
  },
  googlecontacts: {
    name: "Google Contacts",
    description: "Find an email address for a name you provide.",
    logo: "/logo/contacts-reader.svg",
  },
  googleslides: {
    name: "Google Slides",
    description: "Read text from a presentation you select.",
    logo: "/logo/slides-reader.svg",
  },
  onedrive: {
    name: "OneDrive",
    description: "List files and folders at the top of your drive. Read-only.",
    logo: "/logo/onedrive-reader.svg",
    example: "Show my OneDrive files",
  },
  outlookcalendar: {
    name: "Outlook Calendar",
    description: "See your next 24 hours of events. Read-only.",
    logo: "/logo/outlook-calendar-reader.svg",
    example: "Show my Outlook calendar",
  },
  powerbi: {
    name: "Power BI",
    description: "Read-only workspace list for work or school accounts.",
    logo: "/logo/powerbi-reader.svg",
    example: "Show my Power BI workspaces",
  },
  github: {
    name: "GitHub",
    description: "See repositories you own and when they changed. Read-only.",
    logo: "/logo/github-reader.svg",
    example: "Show my GitHub repositories",
  },
  vercel: {
    name: "Vercel",
    description: "Check the status of recent deployments. Read-only.",
    logo: "/logo/vercel-reader.svg",
    example: "Show my Vercel deployments",
  },
  railway: {
    name: "Railway",
    description: "List the projects you choose to share. Read-only.",
    logo: "/logo/railway-reader.svg",
    example: "Show my Railway projects",
  },
  outlook: {
    name: "Outlook",
    description: "Read, send, and organize email from your Microsoft account.",
    logo: "/logo/outlook.svg",
  },
  notion: {
    name: "Notion",
    description: "Save email threads and summaries to your Notion workspace.",
    logo: "/logo/notion.png",
  },
  zoom: {
    name: "Zoom",
    description: "Attach Zoom meeting links to calendar events you create.",
    logo: "/logo/zoom.png",
  },
  cal: {
    name: "Cal.com",
    description: "Insert Cal.com booking links into email drafts.",
    logo: "/logo/cal.png",
  },
  calendly: {
    name: "Calendly",
    description: "Insert Calendly scheduling links into email drafts.",
    logo: "/logo/calendly.png",
  },
  fireflies: {
    name: "Fireflies",
    description:
      "Ask about your meeting transcripts. Automatic summaries are paused.",
    logo: "/logo/fireflies.png",
  },
  todoist: {
    name: "Todoist",
    description: "Turn emails into Todoist tasks.",
    logo: "/logo/todoist.png",
  },
  asana: {
    name: "Asana",
    description: "Turn emails into Asana tasks.",
    logo: "/logo/asana.webp",
  },
};

function formatSyncedAt(date: Date | null) {
  if (!date) return null;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function IntegrationsList() {
  const [hoveredCard, setHoveredCard] = React.useState<string | null>(null);
  const utils = api.useUtils();
  const statusQuery = api.integrations.status.useQuery();
  const syncQuery = api.integrations.getSyncStatus.useQuery(undefined, {
    // Poll while a connected integration is still backfilling.
    refetchInterval: (query) => {
      const sync = query.state.data;
      const statuses = statusQuery.data;
      if (!sync || !statuses) return 2500;
      const anySyncing = statuses.some(
        (s) =>
          s.state === "connected" &&
          isBackfillPlugin(s.plugin) &&
          (sync[s.plugin].backfilledAt == null || (s.plugin === "googlecalendar" && sync.googlecalendar.recheck === "pending")),
      );
      return anySyncing ? 2500 : false;
    },
  });

  const resync = api.integrations.resync.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.integrations.getSyncStatus.invalidate(),
        utils.integrations.status.invalidate(),
      ]);
    },
  });

  if (statusQuery.isLoading || !statusQuery.data) {
    return (
      <div className="border-border bg-card text-muted-foreground flex items-center gap-2 border px-4 py-6 text-xs">
        <CircleNotch className="size-4 animate-spin" />
        Loading integrations…
      </div>
    );
  }

  const sync = syncQuery.data;

  return (
    <div
      className="relative grid gap-1.5 rounded-[1.25rem] bg-[rgba(0,0,0,0.02)] p-2 sm:grid-cols-2"
      onMouseLeave={() => setHoveredCard(null)}
    >
      {statusQuery.data.map(({ plugin, state }) => {
        const meta = isCloudPlugin(plugin)
          ? cloudMeta[plugin]
          : PLUGIN_META[plugin];
        const saved = state === "key_saved";
        const connected = state === "connected";
        const missingCreds = state === "missing_credentials";
        const backfillCapable = isBackfillPlugin(plugin);
        const backfilledAt =
          backfillCapable && sync ? sync[plugin].backfilledAt : null;
        // Non-backfill integrations (Notion/Zoom) are "synced" once connected.
        const syncing = connected && backfillCapable && backfilledAt == null;
        const synced = connected && (!backfillCapable || backfilledAt != null);
        const isResyncing =
          resync.isPending && resync.variables?.plugin === plugin;
        const isComingSoon = [
          "cal",
          "calendly",
          "fireflies",
          "asana",
          "todoist",
        ].includes(plugin);

        return (
          <div
            key={plugin}
            className="relative z-10"
            onMouseEnter={() => setHoveredCard(plugin)}
          >
            {hoveredCard === plugin && (
              <motion.div
                layoutId="integrationHoverBg"
                className="bg-muted border-border absolute inset-0 -z-10 rounded-xl border shadow-sm"
                transition={{ type: "spring", bounce: 0.2, duration: 0.5 }}
              />
            )}
            <Card className="h-full rounded-xl border-transparent bg-transparent shadow-none">
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-9 items-center justify-center rounded-lg border border-[#E8E8E8] bg-white p-1.5 shadow-sm">
                      {"Icon" in meta ? (
                        <meta.Icon
                          aria-hidden
                          size={22}
                          weight="duotone"
                          className={meta.color}
                        />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={meta.logo}
                          alt=""
                          className="size-full object-contain"
                        />
                      )}
                    </span>
                    <CardTitle className="text-[#262626] dark:text-neutral-200">
                      {meta.name}
                    </CardTitle>
                  </div>
                  {saved && <Badge variant="secondary">Key saved</Badge>}
                  {synced && (
                    <Badge variant="success">
                      <CheckCircle weight="fill" /> Connected
                    </Badge>
                  )}
                  {syncing && (
                    <Badge
                      variant="secondary"
                      className="bg-[rgba(0,0,0,0.04)] text-[#262626] hover:bg-[rgba(0,0,0,0.08)] dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
                    >
                      <CircleNotch className="mr-1 animate-spin" /> Syncing
                    </Badge>
                  )}
                  {missingCreds && (
                    <Badge
                      variant="secondary"
                      className="bg-[rgba(0,0,0,0.04)] text-[#262626] hover:bg-[rgba(0,0,0,0.08)] dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
                    >
                      <Warning weight="fill" className="mr-1" /> Setup required
                    </Badge>
                  )}
                  {state === "not_connected" && (
                    <Badge
                      variant="outline"
                      className="text-muted-foreground border-border"
                    >
                      Not connected
                    </Badge>
                  )}
                </div>
                <CardDescription>{meta.description}</CardDescription>
              </CardHeader>

              <CardContent>
                {saved ? (
                  <p className="text-muted-foreground text-xs">
                    Access is checked when you ask “{meta.example}” in personal
                    chat.
                  </p>
                ) : missingCreds ? (
                  <p className="text-muted-foreground text-xs">
                    An administrator needs to enable {meta.name} before you can
                    connect.
                  </p>
                ) : syncing ? (
                  <p className="text-muted-foreground flex items-center gap-2 text-xs">
                    <CircleNotch className="size-3.5 animate-spin text-[#262626] dark:text-neutral-300" />
                    {plugin === "googlecalendar"
                      ? "Refreshing your primary calendar…"
                      : "Syncing your inbox… this runs in the background."}
                  </p>
                ) : synced && meta.example ? (
                  <p className="text-muted-foreground text-xs">
                    In personal chat, ask “{meta.example}”.
                  </p>
                ) : synced ? (
                  <p className="text-muted-foreground text-xs">
                    Last synced {formatSyncedAt(backfilledAt)}.
                  </p>
                ) : (
                  <p className="text-muted-foreground text-xs">
                    Connect your account to use {meta.name}.
                  </p>
                )}
                {plugin === "googlecalendar" && connected && (
                  <p role="status" className="text-muted-foreground text-xs">
                    {sync?.googlecalendar.recheck === "pending"
                      ? "Rechecking previously synced events. Missing events stay unconfirmed."
                      : sync?.googlecalendar.recheck === "incomplete"
                        ? "Some changes couldn’t be verified. Check Google Calendar before relying on these events."
                        : "Resync can recheck up to 8 known primary events within 30 days either side of today. No continuous alerts."}
                  </p>
                )}
              </CardContent>

              <CardFooter className="mt-auto gap-2">
                {isCloudPlugin(plugin) ? (
                  <CloudConnection plugin={plugin} saved={saved} />
                ) : connected ? (
                  <>
                    <a
                      href={`/api/integrations/${plugin}/connect`}
                      aria-label={`Reconnect ${meta.name}`}
                      className="inline-flex items-center rounded-md border border-transparent bg-[rgba(0,0,0,0.04)] px-3 py-1.5 text-sm font-medium text-[#262626] transition-colors hover:border-[rgba(0,0,0,0.06)] hover:bg-[rgba(0,0,0,0.08)] dark:bg-white/5 dark:text-neutral-200 dark:hover:border-neutral-800 dark:hover:bg-white/10"
                    >
                      Reconnect
                    </a>
                    {backfillCapable && (
                      <button
                        disabled={syncing || isResyncing}
                        onClick={() => {
                          if (isBackfillPlugin(plugin))
                            resync.mutate({ plugin });
                        }}
                        className={
                          "inline-flex items-center gap-1.5 rounded-md border border-transparent bg-[rgba(0,0,0,0.04)] px-3 py-1.5 text-sm font-medium text-[#262626] transition-colors hover:border-[rgba(0,0,0,0.06)] hover:bg-[rgba(0,0,0,0.08)] dark:bg-white/5 dark:text-neutral-200 dark:hover:border-neutral-800 dark:hover:bg-white/10 " +
                          (syncing || isResyncing
                            ? "pointer-events-none opacity-50"
                            : "")
                        }
                      >
                        <ArrowsClockwise
                          className={isResyncing ? "animate-spin" : ""}
                        />
                        Resync
                      </button>
                    )}
                  </>
                ) : isComingSoon ? (
                  <button
                    disabled
                    className="inline-flex cursor-not-allowed items-center rounded-md border border-transparent bg-[rgba(0,0,0,0.04)] px-3 py-1.5 text-sm font-medium text-[#262626] opacity-50 dark:bg-white/5 dark:text-neutral-200"
                  >
                    Coming soon
                  </button>
                ) : (
                  <a
                    href={
                      missingCreds
                        ? undefined
                        : `/api/integrations/${plugin}/connect`
                    }
                    aria-label={`Connect ${meta.name}`}
                    aria-disabled={missingCreds}
                    className={
                      "inline-flex items-center rounded-md border border-transparent bg-[rgba(0,0,0,0.04)] px-3 py-1.5 text-sm font-medium text-[#262626] transition-colors hover:border-[rgba(0,0,0,0.06)] hover:bg-[rgba(0,0,0,0.08)] dark:bg-white/5 dark:text-neutral-200 dark:hover:border-neutral-800 dark:hover:bg-white/10 " +
                      (missingCreds ? "pointer-events-none opacity-50" : "")
                    }
                  >
                    Connect
                  </a>
                )}
              </CardFooter>
            </Card>
          </div>
        );
      })}
    </div>
  );
}
