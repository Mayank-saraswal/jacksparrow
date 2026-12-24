import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { endOfLocalDay, formatAgenda } from "@/lib/calendar-brief";
import { getTenant } from "@/server/corsair";
import { gateTools } from "./policy";
import type { Identity } from "./goals";

// The server fixes the user, calendar and time window. The model never gets
// this tool and a daily briefing does not inherit a one-turn calendar grant.
export async function calendarBrief(
  { userId, workspace, timeZone }: Identity,
  now: Date,
) {
  if (workspace) return "Open a personal chat to include Google Calendar.";
  const read = tool({
    inputSchema: z.strictObject({}),
    execute: async () => {
      const until = endOfLocalDay(now, timeZone);
      const page = await getTenant(userId).googlecalendar.api.events.getMany({
        calendarId: "primary",
        singleEvents: true,
        orderBy: "startTime",
        maxResults: 50,
        timeMin: now.toISOString(),
        timeMax: until.toISOString(),
        timeZone,
      });
      return formatAgenda(page, now, until, timeZone);
    },
  });
  const allowed = gateTools({ calendarBrief: read }, userId, null, true);
  const result: unknown = await allowed.calendarBrief?.execute?.(
    {},
    { toolCallId: "calendar-brief", messages: [] },
  );
  return typeof result === "string"
    ? result
    : "I couldn’t verify Google Calendar. Check the connection or try again.";
}
