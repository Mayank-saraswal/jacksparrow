import { z } from "zod";
import { localParts } from "./goal";

// Find the first second on the next local date. Some days have 23 or 25
// hours, and a time zone transition can skip the wall clock's midnight.
export function endOfLocalDay(now: Date, timeZone: string) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone });
  const today = day.format(now);
  let lo = Math.floor(now.getTime() / 1000);
  let hi = lo + 36 * 3600;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (day.format(mid * 1000) === today) lo = mid;
    else hi = mid;
  }
  return new Date(hi * 1000);
}

// Compare local calendar dates. The next Monday can be less or more
// than a whole number of 24-hour intervals away.
export function endOfLocalWeek(now: Date, tomorrow: Date, timeZone: string) {
  const localDate = (instant: Date) => {
    const { year, month, day } = localParts(instant, timeZone);
    return new Date(Date.UTC(year, month - 1, day));
  };
  const monday = localDate(now);
  monday.setUTCDate(monday.getUTCDate() + 8 - (monday.getUTCDay() || 7));
  let end = tomorrow;
  for (let days = 1; days < 7 && localDate(end) < monday; days++)
    end = endOfLocalDay(end, timeZone);
  return end;
}

export function calendarClock(timeZone: string, from: number, through: number) {
  const offset = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "shortOffset",
  });
  const zoneAt = (at: number) =>
    offset.formatToParts(at).find((p) => p.type === "timeZoneName")?.value;
  return new Intl.DateTimeFormat("en-US", {
    timeZoneName: zoneAt(from) !== zoneAt(through) ? "shortOffset" : undefined,
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  });
}

const page = z.object({
  items: z.array(z.unknown()).max(50),
  nextPageToken: z.string().optional(),
});
const point = z.object({
  date: z.iso.date().optional(),
  dateTime: z.iso.datetime({ offset: true }).optional(),
});
// No titles, notes, locations or attendee identities enter the chat.
const cancelled = z.object({ status: z.literal("cancelled") });
const event = z.object({
  id: z.string().min(1),
  start: point,
  end: point,
  status: z.enum(["confirmed", "tentative"]).optional(),
  transparency: z.enum(["opaque", "transparent"]).optional(),
  endTimeUnspecified: z.boolean().optional(),
  eventType: z.string().optional(),
  organizer: z.object({ self: z.boolean().optional() }).optional(),
  guestsCanSeeOtherGuests: z.boolean().optional(),
  attendeesOmitted: z.boolean().optional(),
  attendees: z
    .array(
      z.object({
        self: z.boolean().optional(),
        email: z.string().optional(),
        additionalGuests: z.number().int().nonnegative().optional(),
        resource: z.boolean().optional(),
        responseStatus: z.string().optional(),
      }),
    )
    .optional(),
  htmlLink: z.string().optional(),
});
const eventLink =
  /^https:\/\/(?:calendar|www)\.google\.com\/calendar\/event\?eid=[a-zA-Z0-9_-]{1,400}(?:=|%3D){0,2}$/;
type Slot = {
  start: number;
  end: number;
  link?: string;
  event: z.infer<typeof event>;
};

function timedEvents(raw: unknown, now: Date, until: Date, timeZone: string) {
  const { items, nextPageToken } = page.parse(raw);
  const seen = new Set<string>();
  const slots: Slot[] = [];
  let partial = Boolean(nextPageToken);
  for (const item of items) {
    if (cancelled.safeParse(item).success) continue;
    const parsed = event.safeParse(item);
    if (!parsed.success) {
      partial = true;
      continue;
    }
    const e = parsed.data;
    if (
      e.transparency === "transparent" ||
      e.attendees?.some((a) => a.self && a.responseStatus === "declined") ||
      (e.start.date && e.end.date)
    )
      continue;
    if (
      e.endTimeUnspecified ||
      e.attendeesOmitted ||
      !e.start.dateTime ||
      !e.end.dateTime
    ) {
      partial = true;
      continue;
    }
    const start = Date.parse(e.start.dateTime),
      end = Date.parse(e.end.dateTime);
    if (!(end > start)) {
      partial = true;
      continue;
    }
    if (seen.has(e.id) || start >= +until || end <= +now) continue;
    seen.add(e.id);
    slots.push({
      start,
      end,
      event: e,
      link: e.htmlLink && eventLink.test(e.htmlLink) ? e.htmlLink : undefined,
    });
  }
  // Keep ongoing entries in the agenda's original order (ending soonest
  // first) while preserving the true bounds for meeting duration.
  slots.sort(
    (a, b) =>
      Math.max(a.start, +now) - Math.max(b.start, +now) ||
      Math.min(a.end, +until) - Math.min(b.end, +until),
  );
  const stamp = calendarClock(timeZone, +now, +until - 1);
  const range = (a: number, b: number) =>
    (a <= +now ? "Now" : stamp.format(a)) +
    "–" +
    (b >= +until ? "midnight" : stamp.format(b));
  return { slots, range, stamp, partial };
}

export function formatAgenda(
  raw: unknown,
  now: Date,
  until: Date,
  timeZone: string,
) {
  const { slots, range, partial } = timedEvents(raw, now, until, timeZone);
  const lines = ["Google Calendar · timed events · " + timeZone];
  // With ordered starts the earliest overlap always has an adjacent pair.
  const index = slots.findIndex((s, i) => i > 0 && s.start < slots[i - 1]!.end);
  if (index > 0) {
    const a = slots[index - 1]!,
      b = slots[index]!;
    lines.push("Overlap · " + range(b.start, Math.min(a.end, b.end)));
  }
  if (!slots.length && !partial) lines.push("No timed busy events left today.");
  for (const s of slots.slice(0, 3)) {
    const label = range(s.start, s.end);
    lines.push("• " + (s.link ? "[" + label + "](" + s.link + ")" : label));
  }
  if (slots.length > 3)
    lines.push("Showing the next 3 of " + slots.length + " timed events.");
  if (partial)
    lines.push("Partial calendar. Some entries could not be checked.");
  return lines.join("\n\n");
}

// A busy block alone isn't evidence of a meeting. Keep resources and the
// calendar owner out of the response counts. No invitation text is rendered.
function guests(slot: Slot) {
  return slot.event.attendees?.filter((a) => !a.self && !a.resource) ?? [];
}

// A calendar entry is external input. Only an unambiguous one-to-one
// invitation the owner accepted or organized may narrow a requested read.
function guestAddress(slot: Slot) {
  const { attendees = [], organizer, guestsCanSeeOtherGuests } = slot.event;
  const owners = attendees.filter((a) => a.self);
  const others = guests(slot);
  const guest = others[0];
  if (
    guestsCanSeeOtherGuests === false ||
    owners.length > 1 ||
    (!organizer?.self && owners[0]?.responseStatus !== "accepted") ||
    attendees.some((a) => a.additionalGuests) ||
    others.length !== 1 ||
    !guest ||
    !["accepted", "tentative", "needsAction"].includes(
      guest.responseStatus ?? "",
    )
  )
    return;
  const address = z.email().max(254).safeParse(guest.email);
  if (!address.success) return;
  const sender = address.data.toLowerCase();
  if (sender !== owners[0]?.email?.toLowerCase()) return sender;
}

export function formatMeeting(
  raw: unknown,
  now: Date,
  until: Date,
  timeZone: string,
  includeGuest = false,
): { text: string; guest?: string } {
  const { slots, range, stamp, partial } = timedEvents(
    raw,
    now,
    until,
    timeZone,
  );
  if (partial)
    return {
      text: "Google Calendar results are incomplete. I couldn’t verify your next meeting today.",
    };
  const meetings = slots.filter(
    (s) =>
      s.start > +now &&
      (s.event.eventType ?? "default") === "default" &&
      guests(s).length > 0,
  );
  const next = meetings[0];
  const source = "Google Calendar · " + timeZone;
  if (!next)
    return {
      text:
        "No upcoming meetings found today among busy events with visible guests.\n\n" +
        source,
    };
  if (meetings[1]?.start === next.start)
    return {
      text:
        "Multiple meetings start together at " +
        stamp.format(next.start) +
        ". Check Google Calendar to choose which to prepare for.\n\n" +
        source,
    };

  const { start, end, link, event } = next;
  // An overnight meeting can continue past the end of the query window.
  const overnight = end > +until;
  const dated = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
  const label = overnight
    ? dated.format(start) + "–" + dated.format(end)
    : range(start, end);
  const minutes = Math.ceil((end - start) / 60000);
  const lines = [
    "Next meeting today · " + source,
    (link ? "[" + label + "](" + link + ")" : label) +
      " · " +
      minutes +
      " min" +
      (event.status === "tentative" ? " · Tentative event" : ""),
  ];
  const overlap = slots.find(
    (s) => s !== next && s.start < end && s.end > start,
  );
  if (overlap)
    lines.push(
      "Overlap · " +
        range(Math.max(start, overlap.start), Math.min(end, overlap.end)),
    );

  const self = event.attendees?.find((a) => a.self);
  if (event.organizer?.self)
    lines.push(
      "You’re organizing. Check the agenda and the decision you need.",
    );
  else if (self?.responseStatus === "needsAction")
    lines.push("Your RSVP is pending. Review the invitation before it starts.");
  else if (self?.responseStatus === "tentative")
    lines.push("Your RSVP is tentative. Check whether you can attend.");
  else if (self?.responseStatus === "accepted")
    lines.push("You accepted the invitation.");

  const others = guests(next);
  const counts = [
    ["accepted", "accepted"],
    ["tentative", "tentative"],
    ["needsAction", "awaiting reply"],
    ["declined", "declined"],
  ] as const;
  const summary: string[] = [];
  let unknown = others.length;
  for (const [status, label] of counts) {
    const n = others.filter((a) => a.responseStatus === status).length;
    if (n) summary.push(n + " " + label);
    unknown -= n;
  }
  if (unknown) summary.push(unknown + " unknown");
  lines.push("Other visible invitees · " + summary.join(" · "));
  if (others.every((a) => a.responseStatus === "declined"))
    lines.push(
      "All other visible invitees declined. Check whether the meeting is still on.",
    );
  const text = lines.join("\n\n");
  const guest = includeGuest ? guestAddress(next) : undefined;
  return guest ? { text, guest } : { text };
}
