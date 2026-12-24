import "server-only";
import { tool } from "ai";
import { z } from "zod";
import type { briefRequest } from "@/lib/brief-request";
import {
  endOfLocalDay,
  formatAgenda,
  formatMeeting,
} from "@/lib/calendar-brief";
import { cachedGmailPriorities } from "@/inngest/jobs/insight";
import { getTenant } from "@/server/corsair";
import { gateTools } from "./policy";
import type { Identity } from "./goals";

async function gmailSummary(userId: string, timeZone: string) {
  const rows = await cachedGmailPriorities(userId);
  const stamp = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const lines = [
    "Gmail · synced unread priorities · last 14 days · " + timeZone,
  ];
  for (const { threadId, label, timestamp, manual } of rows.slice(0, 3)) {
    const rank = manual ? "Marked " + label + " by you" : "Suggested " + label;
    const url =
      "https://mail.google.com/mail/#inbox/" + encodeURIComponent(threadId);
    lines.push(
      "• " + rank + " · [" + stamp.format(timestamp) + "](" + url + ")",
    );
  }
  if (rows.length > 3)
    lines.push("More priorities available. Open Gmail to review your inbox.");
  if (!rows.length)
    lines.push("No matches in synced messages. New mail may still be syncing.");
  return lines.join("\n\n");
}

// Server-selected, read-only capabilities. Neither is exposed to the model
// or inherited by a scheduled brief.
export async function briefSources(
  { userId, workspace, timeZone }: Identity,
  now: Date,
  request: NonNullable<ReturnType<typeof briefRequest>>,
) {
  if (!request.gmail && !request.calendar) return [];
  if (workspace)
    return [
      "Open a personal chat to include " +
        (request.gmail && request.calendar
          ? "Gmail and Google Calendar"
          : request.gmail
            ? "Gmail"
            : "Google Calendar") +
        ".",
    ];
  const inputSchema = z.strictObject({});
  const allowed = gateTools(
    {
      ...(request.gmail && {
        gmailBrief: tool({
          inputSchema,
          execute: () => gmailSummary(userId, timeZone),
        }),
      }),
      ...(request.calendar && {
        calendarBrief: tool({
          inputSchema,
          execute: async () => {
            const until = endOfLocalDay(now, timeZone);
            const page = await getTenant(
              userId,
            ).googlecalendar.api.events.getMany({
              calendarId: "primary",
              singleEvents: true,
              orderBy: "startTime",
              maxResults: 50,
              timeMin: now.toISOString(),
              timeMax: until.toISOString(),
              timeZone,
            });
            const format =
              request.calendar === "meeting" ? formatMeeting : formatAgenda;
            return format(page, now, until, timeZone);
          },
        }),
      }),
    },
    userId,
    null,
    true,
  );
  async function run(name: string, source: string) {
    const result: unknown = await allowed[name]?.execute?.(
      {},
      { toolCallId: name, messages: [] },
    );
    return typeof result === "string"
      ? result
      : "I couldn’t verify " + source + ". Check the connection or try again.";
  }
  const sections: Promise<string>[] = [];
  if (request.calendar) sections.push(run("calendarBrief", "Google Calendar"));
  if (request.gmail) sections.push(run("gmailBrief", "Gmail"));
  return Promise.all(sections);
}
