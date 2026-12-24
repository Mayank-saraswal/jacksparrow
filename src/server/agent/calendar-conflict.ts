import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { checkedBusyTimes, eventInstant } from "@/lib/calendar-slot";
import { createEventSchema } from "@/lib/pending-kinds";
import { getTenant } from "@/server/corsair";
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
    if (end <= start) return unverified;
    if (start <= Date.now()) return elapsed;
    const window = {
      timeMin: new Date(start).toISOString(),
      timeMax: new Date(end).toISOString(),
      timeZone: "UTC",
    };
    // actionBinding stores the Calendar key first, followed by Zoom if used.
    const googlecalendar = binding.split(";")[0]!;
    const tools = gateTools(
      {
        calendarConflict: tool({
          inputSchema: z.strictObject({}),
          execute: async () => {
            const raw = await getTenant(
              userId,
            ).googlecalendar.api.calendar.getAvailability({
              ...window,
              items: [{ id: "primary" }],
            });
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
    if (result === "busy")
      return "Your primary Google Calendar is busy at that time. Nothing booked. Choose a different slot.";
    if (result !== "free") return unverified;
    return start <= Date.now() ? elapsed : null;
  } catch {
    return unverified;
  }
}
