import "server-only";
import { tool } from "ai";
import { z } from "zod";
import {
  calendarDate,
  formatOpening,
  openingWindows,
} from "@/lib/calendar-slot";
import type { briefRequest } from "@/lib/brief-request";
import {
  endOfLocalDay,
  formatAgenda,
  formatMeeting,
} from "@/lib/calendar-brief";
import { cachedGuestMail, cachedGmailPriorities } from "@/inngest/jobs/insight";
import { getTenant } from "@/server/corsair";
import { accountKey } from "./binding";
import { gateTools } from "./policy";
import { hoursPrefix, savedAvailability } from "./working-hours";
import type { Identity } from "./goals";

function mailLink(timeZone: string, threadId: string, timestamp: Date) {
  const stamp = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const url =
    "https://mail.google.com/mail/#inbox/" + encodeURIComponent(threadId);
  return "[" + stamp.format(timestamp) + "](" + url + ")";
}

async function gmailSummary(userId: string, timeZone: string) {
  const rows = await cachedGmailPriorities(userId);
  const lines = [
    "Gmail · synced unread priorities · last 14 days · " + timeZone,
  ];
  for (const { threadId, label, timestamp, manual } of rows.slice(0, 3)) {
    const rank = manual ? "Marked " + label + " by you" : "Suggested " + label;
    lines.push("• " + rank + " · " + mailLink(timeZone, threadId, timestamp));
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
  const withGuest = request.calendar === "meeting" && request.gmail;
  // Keep Calendar bound across both reads. Each individual read also
  // checks its own connector before and after execution.
  const calendarKey = withGuest
    ? await accountKey(userId, "googlecalendar").catch(() => null)
    : null;
  if (withGuest && !calendarKey) return [unavailable("Google Calendar")];

  async function read(
    name: "calendarBrief" | "gmailBrief",
    execute: () => Promise<{ text: string; guest?: string; found?: boolean }>,
    pinnedCalendar = calendarKey,
  ) {
    const allowed = gateTools(
      { [name]: tool({ inputSchema: z.strictObject({}), execute }) },
      userId,
      null,
      true,
      name === "calendarBrief" && pinnedCalendar
        ? { googlecalendar: pinnedCalendar }
        : undefined,
    );
    const raw: unknown = await allowed[name]?.execute?.(
      {},
      { toolCallId: name, messages: [] },
    );
    const result = z
      .strictObject({
        text: z.string(),
        guest: z.email().max(254).optional(),
        found: z.boolean().optional(),
      })
      .safeParse(raw);
    return result.success
      ? { ...result.data, verified: true }
      : {
          verified: false,
          guest: undefined,
          found: undefined,
          text: unavailable(
            name === "calendarBrief" ? "Google Calendar" : "Gmail",
          ),
        };
  }
  if (request.calendar === "availability") {
    // Only an explicit availability request reaches this path. A supplied
    // range wins for this turn and never reads or changes the preference.
    const changed = request.hinglish
      ? "Working hours badal gaye ya verify nahi hue. Dobara poochho ya time range batao."
      : "Working hours changed or couldn’t be verified. Ask again or specify a time range.";
    const preferences = request.hours
      ? null
      : await savedAvailability(userId).catch(() => undefined);
    if (preferences === undefined) return [changed];
    const saved = preferences?.hours;
    const date = calendarDate(now, timeZone, request.tomorrow ? 1 : 0);
    const dayOff = preferences?.daysOff.includes(date) ? date : undefined;
    const effective = { ...request, hours: saved ?? request.hours, dayOff };
    const prefix = dayOff
      ? hoursPrefix + timeZone + "\n\n"
      : saved
        ? hoursPrefix + saved.label + " · " + timeZone + "\n\n"
        : "";
    // Ask only for busy intervals. A partial agenda cannot prove an opening.
    const windows = openingWindows(now, timeZone, effective);
    if (typeof windows === "string") return [prefix + windows];
    const pin =
      windows.length > 1
        ? await accountKey(userId, "googlecalendar").catch(() => null)
        : null;
    if (windows.length > 1 && !pin) return [unavailable("Google Calendar")];

    // Read the second shift only after a verified miss on the same account.
    // Keep raw busy times inside the gate and never query the intervening break.
    const midnight = +endOfLocalDay(now, timeZone);
    for (const [index, window] of windows.entries()) {
      const result = await read(
        "calendarBrief",
        async () => {
          const raw = await getTenant(
            userId,
          ).googlecalendar.api.calendar.getAvailability({
            ...window,
            items: [{ id: "primary" }],
          });
          return formatOpening(raw, window, effective, Date.now());
        },
        pin,
      );
      if (!result.verified || result.found === undefined)
        return [unavailable("Google Calendar")];
      if (!request.hours) {
        const current = await savedAvailability(userId).catch(() => undefined);
        if (
          current === undefined ||
          current.hours?.id !== saved?.id ||
          current.hours?.label !== saved?.label ||
          current.daysOff.includes(date)
        )
          return [changed];
      }
      if (Date.now() >= midnight)
        return [
          request.hinglish
            ? "Din badal gaya hai. Aaj ya kal ka free slot dobara poochho."
            : "The local date changed during the check. Ask again for today or tomorrow.",
        ];
      if (result.found || index === windows.length - 1)
        return [prefix + result.text];
    }
    return [unavailable("Google Calendar")];
  }
  const calendar = () =>
    read("calendarBrief", async () => {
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
      return request.calendar === "meeting"
        ? formatMeeting(page, now, until, timeZone, withGuest)
        : { text: formatAgenda(page, now, until, timeZone) };
    });

  if (withGuest) {
    const { text, guest, verified } = await calendar();
    if (!verified) return [text];
    if (!guest)
      return [
        text,
        "Skipped Gmail. I need one visible guest on a meeting you accepted or organized.",
      ];
    const mail = await read("gmailBrief", async () => {
      const message = await cachedGuestMail(userId, guest, now);
      if (!message)
        return {
          text: "No matching inbox message in the last 30 days of synced Gmail.",
        };
      return {
        text:
          "Gmail · latest synced inbox match for the guest’s address · last 30 days\n\n" +
          mailLink(timeZone, message.threadId, message.timestamp) +
          (message.unread ? " · Unread" : " · Read"),
      };
    });
    if (
      calendarKey !==
      (await accountKey(userId, "googlecalendar").catch(() => null))
    )
      return [unavailable("Google Calendar")];
    return [text, mail.text];
  }

  const sections = [];
  if (request.calendar) sections.push(calendar());
  if (request.gmail)
    sections.push(
      read("gmailBrief", async () => ({
        text: await gmailSummary(userId, timeZone),
      })),
    );
  return (await Promise.all(sections)).map((section) => section.text);
}

function unavailable(source: string) {
  return "I couldn’t verify " + source + ". Check the connection or try again.";
}
