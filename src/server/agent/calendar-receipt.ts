import "server-only";
import { createHash } from "node:crypto";
import { tool } from "ai";
import { z } from "zod";
import { eventInstant } from "@/lib/calendar-slot";
import type { createEventSchema } from "@/lib/pending-kinds";
import { insertGoogleCalendarEvent } from "@/server/calendar/google-event";
import { getTenant } from "@/server/corsair";
import { accountKey } from "./binding";
import { gateTools } from "./policy";

type Draft = z.infer<typeof createEventSchema>;
const time = z.object({ dateTime: z.string(), date: z.never().optional() });
const receipt = z.object({
  id: z.string(),
  organizer: z.object({ self: z.literal(true) }),
  status: z.literal("confirmed"),
  summary: z.string(),
  description: z.string().optional(),
  location: z.string().optional(),
  start: time,
  end: time,
  endTimeUnspecified: z.literal(false).optional(),
  recurrence: z.never().optional(),
  recurringEventId: z.never().optional(),
  attendeesOmitted: z.literal(false).optional(),
  attendees: z.array(z.object({ email: z.email() })).default([]),
  hangoutLink: z.string().optional(),
});

function addresses(list: string[]) {
  return list
    .map((email) => email.toLowerCase())
    .sort()
    .join("\n");
}

// Keep the response inside the gateway. Only the verification result may leave.
function match(raw: unknown, id: string, draft: Draft) {
  const parsed = receipt.safeParse(raw);
  if (!parsed.success) return "unknown";
  const e = parsed.data;
  if (
    e.id !== id ||
    e.summary !== draft.summary ||
    (e.description ?? "") !== (draft.description ?? "") ||
    (e.location ?? "") !== (draft.location ?? "") ||
    eventInstant(e.start.dateTime) !==
      eventInstant(draft.start, draft.timeZone) ||
    eventInstant(e.end.dateTime) !== eventInstant(draft.end, draft.timeZone) ||
    addresses(e.attendees.map((a) => a.email)) !== addresses(draft.attendees)
  )
    return "unknown";
  return /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(
    e.hangoutLink ?? "",
  )
    ? "meet"
    : "event";
}

export async function bookPrimaryEvent(
  userId: string,
  actionId: string,
  binding: string,
  draft: Draft,
) {
  // One opaque Google-compatible ID per tenant and immutable review revision.
  const id = createHash("sha256")
    .update(JSON.stringify(["calendar-v1", userId, actionId]))
    .digest("hex");
  const withMeet = draft.meetingProvider === "meet";
  let result: unknown;
  try {
    const inserted = await insertGoogleCalendarEvent(
      userId,
      {
        calendarId: "primary",
        summary: draft.summary,
        description: draft.description,
        location: draft.location,
        startDateTime: draft.start,
        endDateTime: draft.end,
        timeZone: draft.timeZone ?? "UTC",
        attendees: draft.attendees,
        withMeet,
      },
      { id, binding },
    );
    result = match(inserted, id, draft);
  } catch {
    result = "unknown";
  }
  if (result === "unknown") {
    // An accepted insert may lose its response. Never repeat the POST.
    const tools = gateTools(
      {
        calendarReceipt: tool({
          inputSchema: z.strictObject({}),
          execute: async () => {
            const event = await getTenant(userId).googlecalendar.api.events.get(
              { calendarId: "primary", id, timeZone: "UTC" },
            );
            return match(event, id, draft);
          },
        }),
      },
      userId,
      null,
      true,
      { googlecalendar: binding },
    );
    result = await tools.calendarReceipt?.execute?.(
      {},
      { toolCallId: "calendarReceipt", messages: [] },
    );
  } else if ((await accountKey(userId, "googlecalendar")) !== binding) {
    throw Error("Calendar access changed");
  }
  if (result !== "event" && result !== "meet")
    throw Error("Unverified Calendar receipt");
  const note = !withMeet
    ? ""
    : result === "meet"
      ? " A Google Meet link is attached."
      : " Check Calendar for the Google Meet link.";
  return {
    summary:
      'Verified event "' + draft.summary + '" on Google Calendar.' + note,
  };
}
