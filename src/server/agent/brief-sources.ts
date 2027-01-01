import { connector } from "@/server/scale/scope";
import "server-only";
import { tool } from "ai";
import { z } from "zod";
import {
  calendarDate,
  formatOpening,
  nextWorkingDayOffset,
  openingWindows,
  workdayHorizon,
} from "@/lib/calendar-slot";
import type { briefRequest } from "@/lib/brief-request";
import {
  endOfLocalDay,
  formatAgenda,
  formatMeeting,
} from "@/lib/calendar-brief";
import { cachedGuestMail, cachedGmailPriorities } from "@/inngest/jobs/insight";
import { getTenant } from "@/server/scale/tenant";
import { accountKey } from "./binding";
import { gateTools } from "./policy";
import { hoursPrefix, savedAvailability } from "./working-hours";
import type { Identity } from "./goals";

function mailTime(timeZone: string, timestamp: Date) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(timestamp);
}

function mailLink(timeZone: string, threadId: string, timestamp: Date) {
  const url =
    "https://mail.google.com/mail/#inbox/" + encodeURIComponent(threadId);
  return "[" + mailTime(timeZone, timestamp) + "](" + url + ")";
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
  rangeAccount?: string,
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
    execute: () => Promise<{
      text: string;
      guest?: string;
      found?: boolean;
      starts?: number[];
    }>,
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
        starts: z.array(z.int()).min(1).max(2).optional(),
      })
      .safeParse(raw);
    return result.success
      ? { ...result.data, verified: true }
      : {
          verified: false,
          guest: undefined,
          found: undefined,
          starts: undefined,
          text: unavailable(
            name === "calendarBrief" ? "Google Calendar" : "Gmail",
          ),
        };
  }
  if (request.calendar === "availability") {
    const changed = request.nextWorkingDay
      ? request.hinglish
        ? "Working hours ya chhuttiyan badal gayi hain ya verify nahi hui. Dobara poochho."
        : "Your working hours or days off changed or couldn’t be verified. Please ask again."
      : request.hinglish
        ? "Working hours badal gaye ya verify nahi hue. Dobara poochho ya time range batao."
        : "Working hours changed or couldn’t be verified. Ask again or specify a time range.";
    // Only today and tomorrow allow a one-time override. A next-working-day
    // range narrows the saved schedule and must keep its post-read checks.
    const override = request.hours && !request.nextWorkingDay && !rangeAccount;
    const preferences = override
      ? null
      : await savedAvailability(userId).catch(() => undefined);
    if (preferences === undefined) return [changed];
    const saved = preferences?.hours;
    let workdayOffset: number | undefined;
    if (request.nextWorkingDay) {
      if (!saved)
        return [
          request.hinglish
            ? "Tumhare working hours kya hain? Hedwigs ki personal chat mein save karo. Jaise “Mere working hours weekdays par 9 AM se 5 PM set karo”."
            : "What are your working hours? Save them in a personal Hedwigs chat. For example, “Set my working hours to 9 AM to 5 PM on weekdays.”",
        ];
      workdayOffset = nextWorkingDayOffset(
        now,
        timeZone,
        saved.groups,
        preferences.daysOff,
      );
      if (!workdayOffset)
        return [
          hoursPrefix +
            timeZone +
            "\n\n" +
            (request.hinglish
              ? `Agle ${workdayHorizon} din mein koi working day nahi mila. Saved chhuttiyan aur working hours check karo.`
              : `No working day in the next ${workdayHorizon} days. Check your saved days off and working hours.`),
        ];
    }
    const date = calendarDate(
      now,
      timeZone,
      workdayOffset ?? (request.tomorrow ? 1 : 0),
    );
    const dayOff = preferences?.daysOff.includes(date) ? date : undefined;
    // A short clarification can't override a newly saved shift or day off.
    if (rangeAccount && (saved || dayOff)) return [changed];
    const effective = {
      ...request,
      hours: saved ?? request.hours,
      within: request.nextWorkingDay ? request.hours : undefined,
      dayOff,
      workdayOffset,
    };
    const prefix = dayOff
      ? hoursPrefix + timeZone + "\n\n"
      : saved
        ? hoursPrefix + saved.label + " · " + timeZone + "\n\n"
        : "";
    // Ask only for busy intervals. A partial agenda cannot prove an opening.
    const windows = openingWindows(now, timeZone, effective);
    if (typeof windows === "string") return [prefix + windows];
    if (!Array.isArray(windows)) return windows;
    // Even one opening can be followed by a request to hold that time.
    const pin =
      rangeAccount ??
      (await accountKey(userId, "googlecalendar").catch(() => null));
    if (!pin) return [unavailable("Google Calendar")];

    // Only a verified suggestion can carry over to the next shift. Busy
    // intervals stay inside the gate and the intervening break stays private.
    const midnight = +endOfLocalDay(now, timeZone);
    let previousStart: number | undefined;
    for (const [index, window] of windows.entries()) {
      const result = await read(
        "calendarBrief",
        async () => {
          const raw = await connector("calendar", "read", () =>
            getTenant(userId).googlecalendar.api.calendar.getAvailability({
              ...window,
              items: [{ id: "primary" }],
            }),
          );
          return formatOpening(
            raw,
            window,
            effective,
            Date.now(),
            previousStart,
          );
        },
        pin,
      );
      if (!result.verified || result.found === undefined)
        return [unavailable("Google Calendar")];
      if (preferences) {
        const current = await savedAvailability(userId).catch(() => undefined);
        if (
          current === undefined ||
          current.hours?.id !== saved?.id ||
          current.hours?.label !== saved?.label ||
          current.daysOff.includes(date) ||
          // Removing an earlier day off can move the target backwards.
          (workdayOffset &&
            current.hours &&
            nextWorkingDayOffset(
              now,
              timeZone,
              current.hours.groups,
              current.daysOff,
            ) !== workdayOffset)
        )
          return [changed];
      }
      if (Date.now() >= midnight)
        return [
          request.nextWorkingDay
            ? request.hinglish
              ? "Din badal gaya hai. Agle working day ke liye dobara poochho."
              : "The local date changed. Ask again for your next working day."
            : request.hinglish
              ? "Din badal gaya hai. Aaj ya kal ka free slot dobara poochho."
              : "The local date changed during the check. Ask again for today or tomorrow.",
        ];
      if (result.found) {
        // “Clear all day” and “clear until” never nominate a time to hold.
        if (!result.starts)
          return request.pair
            ? [unavailable("Google Calendar")]
            : [prefix + result.text];
        if (result.starts[0]! < Date.now())
          return [
            request.hinglish
              ? "Check karte waqt pehla slot shuru ho gaya. Dobara poochho."
              : "The first slot started during the check. Please ask again.",
          ];
        if (
          request.pair &&
          result.starts.length === 1 &&
          index < windows.length - 1
        ) {
          previousStart = result.starts[0];
          continue;
        }
        return {
          text: prefix + result.text,
          starts: result.starts,
          bounds: windows.map((w) => ({
            start: Date.parse(w.timeMin),
            end: Date.parse(w.timeMax),
          })),
          minutes: request.minutes,
          hinglish: request.hinglish,
          account: pin,
          date,
        };
      }
      if (index === windows.length - 1) return [prefix + result.text];
    }
    return [unavailable("Google Calendar")];
  }
  const calendar = () =>
    read("calendarBrief", async () => {
      const until = endOfLocalDay(now, timeZone);
      const page = await connector("calendar", "read", () =>
        getTenant(userId).googlecalendar.api.events.getMany({
          calendarId: "primary",
          singleEvents: true,
          orderBy: "startTime",
          maxResults: 50,
          timeMin: now.toISOString(),
          timeMax: until.toISOString(),
          timeZone,
        }),
      );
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
          (message.unread ? " · Unread" : " · Read") +
          (message.replyAt
            ? "\n\nReply in Sent · " + mailTime(timeZone, message.replyAt)
            : ""),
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
