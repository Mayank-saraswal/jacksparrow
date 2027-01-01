import { connector } from "@/server/scale/scope";
import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { checkedBusyTimes, eventInstant } from "@/lib/calendar-slot";
import { createEventSchema } from "@/lib/pending-kinds";
import { getTenant } from "@/server/scale/tenant";
import { gateTools } from "./policy";

const unverified =
  "I couldn’t verify availability on your primary Google Calendar. Nothing booked. Check your calendar and draft again.";
const elapsed =
  "The start time has passed. Nothing booked. Choose a later time.";

// The approval covers this primary-calendar event only. Never query guests,
// other calendars, or the Google account for an Outlook/Teams invitation.
export async function bookingBlocker(
  userId: string,
  payload: unknown,
  binding: string,
) {
  try {
    const event = createEventSchema.parse(payload);
    if (event.meetingProvider === "teams" || event.calendarId !== "primary")
      return null;
    const start = eventInstant(event.start, event.timeZone);
    const end = eventInstant(event.end, event.timeZone);
    // actionBinding stores the Calendar key first, followed by Zoom if used.
    const result = await checkPrimaryInterval(
      userId,
      binding.split(";")[0]!,
      start,
      end,
    );
    if (result === "busy")
      return "Your primary Google Calendar is busy at that time. Nothing booked. Choose a different slot.";
    if (result === "elapsed") return elapsed;
    return result === "free" ? null : unverified;
  } catch {
    return unverified;
  }
}

// A read-only snapshot for one exact interval. The approval worker must
// always perform its own check, even after a successful chat recheck.
export async function checkPrimaryInterval(
  userId: string,
  googlecalendar: string,
  start: number,
  end: number,
) {
  try {
    if (end <= start) return "unverified";
    if (start <= Date.now()) return "elapsed";
    const window = {
      timeMin: new Date(start).toISOString(),
      timeMax: new Date(end).toISOString(),
      timeZone: "UTC",
    };
    const tools = gateTools(
      {
        calendarConflict: tool({
          inputSchema: z.strictObject({}),
          execute: async () => {
            const raw = await connector("calendar", "read", () =>
              getTenant(userId).googlecalendar.api.calendar.getAvailability({
                ...window,
                items: [{ id: "primary" }],
              }),
            );
            return checkedBusyTimes(raw, window).some(
              (b) => b.start < end && b.end > start,
            )
              ? "busy"
              : "free";
          },
        }),
      },
      userId,
      null,
      true,
      { googlecalendar },
    );
    const result: unknown = await tools.calendarConflict?.execute?.(
      {},
      { toolCallId: "calendarConflict", messages: [] },
    );
    if (result !== "busy" && result !== "free") return "unverified";
    return start <= Date.now() ? "elapsed" : result;
  } catch {
    return "unverified";
  }
}
