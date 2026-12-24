import { z } from "zod";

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
  attendeesOmitted: z.boolean().optional(),
  attendees: z
    .array(
      z.object({
        self: z.boolean().optional(),
        responseStatus: z.string().optional(),
      }),
    )
    .optional(),
  htmlLink: z.string().optional(),
});
const eventLink =
  /^https:\/\/(?:calendar|www)\.google\.com\/calendar\/event\?eid=[a-zA-Z0-9_-]{1,400}(?:=|%3D){0,2}$/;
type Slot = { start: number; end: number; link?: string };

export function formatAgenda(
  raw: unknown,
  now: Date,
  until: Date,
  timeZone: string,
) {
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
      start: Math.max(start, +now),
      end: Math.min(end, +until),
      link: e.htmlLink && eventLink.test(e.htmlLink) ? e.htmlLink : undefined,
    });
  }
  slots.sort((a, b) => a.start - b.start || a.end - b.end);
  const offset = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "shortOffset",
  });
  const zoneAt = (at: number) =>
    offset.formatToParts(at).find((p) => p.type === "timeZoneName")?.value;
  const stamp = new Intl.DateTimeFormat("en-US", {
    timeZoneName:
      zoneAt(+now) !== zoneAt(+until - 1) ? "shortOffset" : undefined,
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  });
  const range = (a: number, b: number) =>
    (a === +now ? "Now" : stamp.format(a)) +
    "–" +
    (b === +until ? "midnight" : stamp.format(b));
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
