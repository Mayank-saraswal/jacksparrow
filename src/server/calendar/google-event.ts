import { connector } from "@/server/scale/scope";
import "server-only";

import { accountKey } from "@/server/agent/binding";
import { getTenant } from "@/server/corsair";
import { meetCreateRequest, extractMeetLink } from "@/lib/meeting-link";

// The typed Corsair 0.1.4 insert input omits the caller's event ID and
// conferenceData. Use the same tenant's OAuth connection for these fields.
const CALENDAR_BASE = "https://www.googleapis.com/calendar/v3";

export interface GoogleEventInput {
  calendarId: string;
  summary: string;
  description?: string;
  location?: string;
  startDateTime: string;
  endDateTime: string;
  timeZone: string;
  attendees: string[];
  /** Attach a Google Meet conference to the event. */
  withMeet?: boolean;
}

export interface GoogleEventResult {
  id: string | null;
  meetLink: string | null;
  htmlLink: string | null;
}

interface CalendarEventResponse {
  id?: string;
  htmlLink?: string;
  hangoutLink?: string;
  conferenceData?: {
    entryPoints?: { entryPointType?: string; uri?: string }[];
  };
}

export async function createGoogleCalendarEvent(
  userId: string,
  input: GoogleEventInput,
): Promise<GoogleEventResult> {
  const event = await insertGoogleCalendarEvent(userId, input);
  return {
    id: event.id ?? null,
    meetLink: extractMeetLink(event),
    htmlLink: event.htmlLink ?? null,
  };
}

export async function insertGoogleCalendarEvent(
  userId: string,
  input: GoogleEventInput,
  approval?: { id: string; binding: string; current?: () => Promise<boolean> },
): Promise<CalendarEventResponse> {
  const signal = approval ? AbortSignal.timeout(9000) : undefined;
  const tenant = getTenant(userId);
  // The approved worker already refreshed the token through scoped FreeBusy.
  // Preserve the existing refresh for direct calendar edits.
  if (!approval)
    await tenant.googlecalendar.api.events.getMany({
      calendarId: input.calendarId,
      maxResults: 1,
    });
  const accessToken = await tenant.googlecalendar.keys.get_access_token();
  if (!accessToken) throw new Error("Google Calendar is not connected");

  const check = async () => {
    if (
      approval &&
      (input.calendarId !== "primary" ||
        approval.binding !== (await accountKey(userId, "googlecalendar")))
    )
      throw Error("Calendar access changed");
    if (approval?.current && !(await approval.current()))
      throw Error("Calendar access changed");
    signal?.throwIfAborted();
  };
  const body: Record<string, unknown> = {
    ...(approval && { id: approval.id }),
    summary: input.summary,
    start: { dateTime: input.startDateTime, timeZone: input.timeZone },
    end: { dateTime: input.endDateTime, timeZone: input.timeZone },
    attendees: input.attendees.map((email) => ({ email })),
  };
  if (input.description) body.description = input.description;
  if (input.location) body.location = input.location;
  if (input.withMeet) {
    const reqId =
      approval?.id ??
      `js-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    Object.assign(body, meetCreateRequest(reqId));
  }

  const params = new URLSearchParams();
  if (input.withMeet) params.set("conferenceDataVersion", "1");
  params.set("sendUpdates", input.attendees.length > 0 ? "all" : "none");

  return connector(
    "calendar",
    "write",
    async (attempt) => {
      const res = await fetch(
        `${CALENDAR_BASE}/calendars/${encodeURIComponent(input.calendarId)}/events?${params.toString()}`,
        {
          method: "POST",
          redirect: "error",
          signal: signal ? AbortSignal.any([signal, attempt]) : attempt,
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        },
      );

      if (!res.ok) {
        if (approval)
          throw Object.assign(Error("Google Calendar insert unconfirmed"), {
            status: res.status,
            headers: res.headers,
          });
        const text = await res.text();
        throw new Error(
          `Failed to create Google Calendar event (${res.status}): ${text.slice(0, 200)}`,
        );
      }

      return (await res.json()) as CalendarEventResponse;
    },
    check,
  );
}
