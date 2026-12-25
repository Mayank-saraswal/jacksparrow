import "server-only";
import { z } from "zod";
import { calendarDate, clockMinutes } from "@/lib/calendar-slot";
import { db } from "@/server/db";
import { accountKey } from "./binding";
import { briefSources } from "./brief-sources";
import { previousReply, rangeTag } from "./follow-up";
import type { Identity } from "./goals";

type Thread = Identity & { conversationId: string };
type Scope = "personal" | { channel: string; linkId: string };

const question = z.strictObject({
  requestId: z.string(),
  linkId: z.string().nullable(),
  account: z.string().min(1),
  timeZone: z.string(),
  date: z.string(),
  until: z.int(),
  minutes: z.int().min(5).max(240),
  hinglish: z.boolean(),
});

async function active(userId: string, scope: Scope) {
  if (scope === "personal") return true;
  return !!(await db.channelLink.findFirst({
    where: { userId, id: scope.linkId, channel: scope.channel },
    select: { id: true },
  }));
}

function prompt(text: string, state: z.infer<typeof question>) {
  return { text, cursor: rangeTag + JSON.stringify(state) };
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

export async function answerCalendarRange(
  identity: Thread,
  scope: Scope,
  incomingId: string,
  hours: { from: string; to: string },
) {
  const { userId, conversationId, timeZone } = identity;
  const last = await previousReply(db, userId, conversationId, incomingId);
  if (!last?.cursor?.startsWith(rangeTag)) return;
  let state: z.infer<typeof question>;
  try {
    state = question.parse(JSON.parse(last.cursor.slice(rangeTag.length)));
  } catch {
    return;
  }
  // The original request must immediately precede the server question.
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
  if (
    Array.isArray(result) &&
    (await active(userId, scope)) &&
    Date.now() < state.until
  )
    return result.join("\n\n");
}
