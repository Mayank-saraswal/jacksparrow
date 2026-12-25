import "server-only";
import { z } from "zod";
import { calendarClock, endOfLocalDay } from "@/lib/calendar-brief";
import {
  calendarDate,
  clockMinutes,
  openingWindows,
} from "@/lib/calendar-slot";
import { db } from "@/server/db";
import { accountKey } from "./binding";
import { briefSources } from "./brief-sources";
import { checkPrimaryInterval } from "./calendar-conflict";
import { savedAvailability } from "./working-hours";
import { previousReply, rangeTag } from "./follow-up";
import type { Identity } from "./goals";

type Thread = Identity & { conversationId: string };
type Scope = "personal" | { channel: string; linkId: string };

const calendarTurn = z.strictObject({
  requestId: z.string(),
  linkId: z.string().nullable(),
  account: z.string().min(1),
  timeZone: z.string(),
  date: z.iso.date(),
  until: z.int(),
  minutes: z.int().min(5).max(240),
  hinglish: z.boolean(),
  // Only checked pair results carry starts. A question cannot be rechecked
  // and a list of suggestions cannot start a new range search.
  starts: z
    .array(z.int().min(0).max(8640000000000000))
    .min(1)
    .max(2)
    .optional(),
});

async function active(userId: string, scope: Scope) {
  if (scope === "personal") return true;
  return !!(await db.channelLink.findFirst({
    where: { userId, id: scope.linkId, channel: scope.channel },
    select: { id: true },
  }));
}

function prompt(text: string, state: z.infer<typeof calendarTurn>) {
  return { text, cursor: rangeTag + JSON.stringify(state) };
}

export function calendarOptions(
  {
    text,
    ...options
  }: Extract<Awaited<ReturnType<typeof briefSources>>, { starts: number[] }>,
  scope: Scope,
  requestId: string,
  now: Date,
  timeZone: string,
) {
  return prompt(text, {
    ...options,
    requestId,
    timeZone,
    linkId: scope === "personal" ? null : scope.linkId,
    until: Math.min(+now + 15 * 60_000, +endOfLocalDay(now, timeZone)),
  });
}

// Only the server's missing-hours branch issues this question. Do not persist
// busy intervals, provider content or a grant to use other calendar tools.
export async function askCalendarRange(
  { userId, timeZone }: Thread,
  scope: Scope,
  requestId: string,
  now: Date,
  { minutes, hinglish }: { minutes: number; hinglish: boolean },
  text: string,
) {
  const account = await accountKey(userId, "googlecalendar").catch(() => null);
  if (!account || !(await active(userId, scope)))
    return hinglish
      ? "Google Calendar aur chat connection check karo."
      : "Check your Google Calendar and chat connections first.";
  return prompt(text, {
    requestId,
    account,
    timeZone,
    minutes,
    hinglish,
    linkId: scope === "personal" ? null : scope.linkId,
    date: calendarDate(now, timeZone, 1),
    until: +now + 15 * 60_000,
  });
}

async function previousCalendarTurn(
  identity: Thread,
  scope: Scope,
  incomingId: string,
) {
  const { userId, conversationId, timeZone } = identity;
  const last = await previousReply(db, userId, conversationId, incomingId);
  if (!last?.cursor?.startsWith(rangeTag)) return;
  let state: z.infer<typeof calendarTurn>;
  try {
    state = calendarTurn.parse(JSON.parse(last.cursor.slice(rangeTag.length)));
  } catch {
    return;
  }
  // The original request must immediately precede the server answer.
  // This also rejects a late answer from another in-flight turn.
  if (
    last.expired ||
    state.until <= Date.now() ||
    last.requestId !== state.requestId ||
    state.timeZone !== timeZone ||
    state.linkId !== (scope === "personal" ? null : scope.linkId) ||
    !(await active(userId, scope))
  )
    return;
  return state;
}

export async function answerCalendarRange(
  identity: Thread,
  scope: Scope,
  incomingId: string,
  hours: { from: string; to: string },
) {
  const state = await previousCalendarTurn(identity, scope, incomingId);
  if (!state || state.starts) return;
  const { userId, timeZone } = identity;
  const now = new Date();
  if (state.date !== calendarDate(now, timeZone, 1)) return;
  const { minutes, hinglish } = state;
  if (
    clockMinutes(hours.from) === undefined ||
    clockMinutes(hours.to) === undefined
  )
    return prompt(
      hinglish
        ? "Dono time AM/PM ke saath ya 14:00 se 17:00 jaise likho."
        : "Please give both times with AM or PM, or use 24-hour times like 14:00 to 17:00.",
      { ...state, requestId: incomingId },
    );

  const result = await briefSources(
    identity,
    now,
    {
      calendar: "availability",
      pair: true,
      tomorrow: true,
      nextWorkingDay: false,
      minutes,
      hinglish,
      hours,
      gmail: false,
    },
    state.account,
  );
  if (!(await active(userId, scope)) || Date.now() >= state.until) return;
  if (Array.isArray(result)) return result.join("\n\n");
  if ("starts" in result)
    return calendarOptions(result, scope, incomingId, now, timeZone);
}

// A one-time override does not carry forward. Re-evaluate the exact slot
// against current local shifts and days off without searching for alternatives.
async function allowedSlot(
  userId: string,
  timeZone: string,
  start: number,
  minutes: number,
) {
  const prefs = await savedAvailability(userId).catch(() => null);
  const at = new Date(start);
  if (!prefs || prefs.daysOff.includes(calendarDate(at, timeZone)))
    return false;
  if (!prefs.hours) return true;
  const windows = openingWindows(at, timeZone, {
    minutes,
    hinglish: false,
    hours: prefs.hours,
  });
  return (
    Array.isArray(windows) &&
    windows.some(
      (w) =>
        Date.parse(w.timeMin) <= start &&
        start + minutes * 60_000 <= Date.parse(w.timeMax),
    )
  );
}

export async function recheckCalendarOption(
  identity: Thread,
  scope: Scope,
  incomingId: string,
  { index, hinglish }: { index: number; hinglish: boolean },
) {
  const state = await previousCalendarTurn(identity, scope, incomingId);
  const start = state?.starts?.[index];
  if (!state || start === undefined) return;
  const { userId, timeZone } = identity;
  const end = start + state.minutes * 60_000;
  const eligible = async () =>
    (await allowedSlot(userId, timeZone, start, state.minutes)) &&
    Date.now() < state.until &&
    Date.now() < start;
  if (
    calendarDate(new Date(start), timeZone) !== state.date ||
    !(await eligible())
  )
    return;
  const result = await checkPrimaryInterval(userId, state.account, start, end);
  if (!(await active(userId, scope)) || !(await eligible())) return;
  if (result !== "free" && result !== "busy")
    return hinglish
      ? "Google Calendar par slot verify nahi hua. Kuch book nahi kiya."
      : "I couldn’t verify that slot on Google Calendar. Nothing booked.";
  const clock = calendarClock(timeZone, start - 86400000, end + 86400000);
  const range = clock.format(start) + "–" + clock.format(end);
  const status = hinglish
    ? result === "free"
      ? "abhi bhi free hai"
      : "ab busy hai"
    : result === "free"
      ? "is still free"
      : "is now busy";
  return (
    "Primary Google Calendar · " +
    state.date +
    " · " +
    timeZone +
    "\n\n" +
    range +
    " " +
    status +
    (hinglish ? ". Kuch book nahi kiya." : ". Nothing booked.")
  );
}
