import { connector } from "@/server/scale/scope";
import "server-only";
import { tool } from "ai";
import { z } from "zod";
import type {
  CalendarSelection,
  CalendarReplacement,
} from "@/lib/brief-request";
import { calendarClock, endOfLocalDay } from "@/lib/calendar-brief";
import {
  type CalendarWindow,
  calendarCutoff,
  calendarDate,
  calendarRangeResolver,
  clockMinutes,
  findOpenings,
  openingWindows,
} from "@/lib/calendar-slot";
import { createEventSchema, OPERATION_PATH } from "@/lib/pending-kinds";
import { getTenant } from "@/server/scale/tenant";
import { db } from "@/server/db";
import { propose } from "./approval";
import { accountKey } from "./binding";
import { briefSources } from "./brief-sources";
import { checkPrimaryInterval } from "./calendar-conflict";
import { gateTools } from "./policy";
import { savedAvailability } from "./working-hours";
import { ciDeliveryMarker, previousReply, rangeTag } from "./follow-up";
import type { Identity } from "./goals";

type Thread = Identity & { conversationId: string };
type Scope = "personal" | { channel: string; linkId: string };
type CalendarLookup = "direct" | "recheck" | "replacement";

// End an unresolved choice without retaining any account or slot details.
// A late ordinal is still a calendar reply, never a fresh model request.
const closedChoice = rangeTag + "closed";
const instant = z.int().min(0).max(8640000000000000);
const calendarTurn = z.strictObject({
  requestId: z.string(),
  linkId: z.string().nullable(),
  account: z.string().min(1),
  timeZone: z.string(),
  date: z.iso.date(),
  until: z.int(),
  minutes: z.int().min(5).max(240),
  hinglish: z.boolean(),
  holdStart: instant.optional(),
  recheckedReplacement: z.literal(true).optional(),
  choosingHold: z.literal(true).optional(),
  choosingRecheck: z.literal(true).optional(),
  // A free recheck offers a hold on that position alone. Keep the list
  // for exclusions if the selected interval later becomes busy.
  recheckedIndex: z.int().min(0).max(1).optional(),
  // Only displayed times carry starts. A question cannot be rechecked
  // and a list of suggestions cannot start a new range search.
  starts: z.array(instant).min(1).max(2).optional(),
  // Older offers can still be rechecked, but have no replacement scope.
  bounds: z
    .array(z.strictObject({ start: instant, end: instant }))
    .min(1)
    .max(2)
    .optional(),
  replacement: z.literal(true).optional(),
  // A legacy conflict can still offer any alternative, but has no anchor
  // for a request that specifically asks for an earlier or later time.
  conflictIndex: z.int().min(0).max(1).optional(),
  pendingRange: z.literal(true).optional(),
  pendingCutoff: z
    .strictObject({
      side: z.enum(["before", "after"]),
      time: z.string().max(8),
    })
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

async function readCalendarTurn(
  identity: Thread,
  scope: Scope,
  incomingId: string,
  purpose: CalendarLookup = "direct",
) {
  const { userId, conversationId, timeZone } = identity;
  const lookup = (mode: "direct" | "status") =>
    previousReply(db, userId, conversationId, incomingId, mode);
  const explicitRead =
    scope === "personal" &&
    (purpose === "recheck" || purpose === "replacement");
  const last = await lookup(explicitRead ? "status" : "direct");
  if (scope === "personal" && last?.cursor === ciDeliveryMarker) {
    // Classify an interrupted “Second” or “AM” without restoring the offer.
    // Unrelated replies can still belong to a reminder.
    const prior = await lookup("status");
    return prior?.cursor?.startsWith(rangeTag) ? undefined : null;
  }
  // Only an unrelated turn can pass a short clock reply to another handler.
  // An expired or invalid calendar cursor must fail closed instead.
  if (!last?.cursor?.startsWith(rangeTag)) return null;
  if (last.cursor === closedChoice) return;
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
  return { state, messageId: last.id, cursor: last.cursor };
}

async function previousCalendarTurn(
  identity: Thread,
  scope: Scope,
  incomingId: string,
  purpose: CalendarLookup = "direct",
) {
  const turn = await readCalendarTurn(identity, scope, incomingId, purpose);
  if (!turn) return turn;
  // A free recheck can only continue as a hold. A replacement cannot
  // reopen the original search, even via a bare time range.
  const { holdStart, recheckedIndex, recheckedReplacement } = turn.state;
  if (recheckedIndex !== undefined || recheckedReplacement) return;
  if (holdStart === undefined || purpose === "recheck") return turn.state;
}

export async function answerCalendarRange(
  identity: Thread,
  scope: Scope,
  incomingId: string,
  hours: { from: string; to: string },
  hinglishReply: boolean,
) {
  const state = await previousCalendarTurn(identity, scope, incomingId);
  if (state?.replacement)
    return searchReplacement(identity, scope, incomingId, state, {
      hinglish: hinglishReply || state.hinglish,
      range: hours,
    });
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
  {
    index,
    hinglish,
    replacementOnly,
  }: {
    index: number | undefined;
    hinglish: boolean;
    replacementOnly?: boolean;
  },
) {
  const state = await previousCalendarTurn(
    identity,
    scope,
    incomingId,
    "recheck",
  );
  if (!state || state.replacement) return;
  if (state.holdStart !== undefined) {
    if (index !== undefined || state.starts || state.bounds) return;
    return checkShownSlot(
      identity,
      scope,
      incomingId,
      state,
      "replacement",
      hinglish,
    );
  }
  if (!state.starts || replacementOnly) return;
  if (index === undefined && state.starts.length === 2) {
    if (state.choosingRecheck)
      return {
        text: hinglish
          ? "Kaunsa time check karna hai clear nahi hua. Naye slots poochho."
          : "I couldn’t tell which time to check. Ask for fresh slots.",
        cursor: closedChoice,
      };
    return prompt(
      hinglish
        ? "Pehla ya doosra slot check karun?"
        : "Which slot should I check, the first or the second?",
      {
        ...state,
        requestId: incomingId,
        hinglish,
        choosingHold: undefined,
        choosingRecheck: true,
      },
    );
  }
  return checkShownSlot(
    identity,
    scope,
    incomingId,
    state,
    index ?? 0,
    hinglish,
  );
}

async function checkShownSlot(
  identity: Thread,
  scope: Scope,
  incomingId: string,
  state: z.infer<typeof calendarTurn>,
  index: number | "replacement",
  hinglish: boolean,
) {
  const start =
    index === "replacement" ? state.holdStart : state.starts?.[index];
  if (start === undefined) return;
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
  const text =
    "Primary Google Calendar · " +
    state.date +
    " · " +
    timeZone +
    "\n\n" +
    range +
    " " +
    status +
    (hinglish ? ". Kuch book nahi kiya." : ". Nothing booked.");
  if (result === "busy")
    return index !== "replacement" && state.bounds
      ? conflictPrompt(state, incomingId, index, hinglish, text)
      : text;
  return prompt(
    text +
      (hinglish
        ? " Draft dekhne ke liye “Ye slot book kar do” likho."
        : " Reply “Hold this slot” to review a draft."),
    {
      ...state,
      requestId: incomingId,
      choosingHold: undefined,
      choosingRecheck: undefined,
      ...(index === "replacement"
        ? { recheckedReplacement: true }
        : { recheckedIndex: index }),
      hinglish,
    },
  );
}

function conflictPrompt(
  state: z.infer<typeof calendarTurn>,
  incomingId: string,
  index: number,
  hinglish: boolean,
  text: string,
) {
  return prompt(
    text +
      (hinglish
        ? "\n\nIsi range mein naya time chahiye? “Koi aur slot batao” likho."
        : "\n\nFor a different time in the same window, reply “Find another slot”."),
    {
      ...state,
      requestId: incomingId,
      choosingHold: undefined,
      choosingRecheck: undefined,
      recheckedIndex: undefined,
      replacement: true,
      conflictIndex: index,
    },
  );
}

// Intersect the original search with current shifts. Never join across a
// break or read either suggested interval again, even if it has since cleared.
function remainingWindows(
  state: z.infer<typeof calendarTurn>,
  prefs: Awaited<ReturnType<typeof savedAvailability>>,
  now: number,
  direction: CalendarReplacement["direction"],
  limits: { start?: number; end?: number },
) {
  const { bounds, starts, date, timeZone, minutes } = state;
  if (!bounds || !starts || prefs.daysOff.includes(date)) return;
  const duration = minutes * 60_000;
  // Clip before spending the two-read budget. A reopened gap between the
  // options can be later than the first choice but earlier than the second.
  let from = Math.max(now, limits.start ?? now),
    through = limits.end ?? Infinity;
  if (direction) {
    if (state.conflictIndex === undefined) return;
    const selected = starts[state.conflictIndex];
    if (selected === undefined) return;
    if (direction === "later") from = Math.max(from, selected + duration);
    else through = Math.min(through, selected);
  }
  const day = (at: number) => calendarDate(new Date(at), timeZone);
  if (
    bounds.some(
      ({ start, end }, i) =>
        start >= end ||
        day(start) !== date ||
        day(end - 1) !== date ||
        start < (bounds[i - 1]?.end ?? 0),
    )
  )
    return;
  const shifts = prefs.hours
    ? openingWindows(new Date(bounds[0]!.start), timeZone, {
        minutes,
        hinglish: false,
        hours: prefs.hours,
      })
    : undefined;
  if (shifts !== undefined && !Array.isArray(shifts)) return;
  const windows: CalendarWindow[] = [];
  for (const bound of bounds) {
    for (const shift of shifts ?? [undefined]) {
      let cursor = Math.max(
        bound.start,
        from,
        shift ? Date.parse(shift.timeMin) : 0,
      );
      const end = Math.min(
        bound.end,
        through,
        shift ? Date.parse(shift.timeMax) : bound.end,
      );
      const append = (until: number) => {
        const start = Math.ceil(cursor / 60_000) * 60_000;
        if (start + duration <= until)
          windows.push({
            timeMin: new Date(start).toISOString(),
            timeMax: new Date(until).toISOString(),
            timeZone,
          });
      };
      for (const start of starts) {
        append(Math.min(start, end));
        cursor = Math.max(cursor, start + duration);
      }
      append(end);
    }
  }
  return windows;
}

async function readReplacement(
  userId: string,
  googlecalendar: string,
  window: CalendarWindow,
  minutes: number,
) {
  const tools = gateTools(
    {
      calendarBrief: tool({
        inputSchema: z.strictObject({}),
        execute: async () => {
          const raw = await connector("calendar", "read", () =>
            getTenant(userId).googlecalendar.api.calendar.getAvailability({
              ...window,
              items: [{ id: "primary" }],
            }),
          );
          return findOpenings(raw, window, { minutes }, Date.now()).starts;
        },
      }),
    },
    userId,
    null,
    true,
    { googlecalendar },
  );
  const raw: unknown = await tools.calendarBrief?.execute?.(
    {},
    { toolCallId: "calendarBrief", messages: [] },
  );
  return z.array(instant).max(1).safeParse(raw).data;
}

export async function replaceCalendarOption(
  identity: Thread,
  scope: Scope,
  incomingId: string,
  input: CalendarReplacement | { clockReply: string },
) {
  // A bare time must still answer the immediately preceding question.
  const state = await previousCalendarTurn(
    identity,
    scope,
    incomingId,
    "clockReply" in input ? "direct" : "replacement",
  );
  // Only this question consumes a bare clock. Otherwise leave it to the
  // existing reminder and chat handlers. Keep the original expiry.
  if ("clockReply" in input) {
    if (state === null) return null;
    if (!state?.replacement || !state.pendingCutoff) return;
    const { side, time } = state.pendingCutoff;
    const value = input.clockReply;
    input = {
      hinglish: state.hinglish,
      cutoff: { side, time: /^(am|pm)$/.test(value) ? time + value : value },
    };
  }
  if (!state?.replacement) return;
  return searchReplacement(identity, scope, incomingId, state, input);
}

async function searchReplacement(
  identity: Thread,
  scope: Scope,
  incomingId: string,
  state: z.infer<typeof calendarTurn>,
  { hinglish, direction, cutoff, range }: CalendarReplacement,
) {
  // A partial answer cannot silently remove a pending constraint.
  if ((state.pendingCutoff && !cutoff) || (state.pendingRange && !range))
    return;
  const { userId, timeZone } = identity;
  const { minutes, date, account } = state;
  const limits: { start?: number; end?: number } = {};
  if (range) {
    const bounds = calendarRangeResolver(
      Date.parse(date),
      timeZone,
      hinglish,
    )(range);
    if (typeof bounds === "string") {
      if (state.pendingRange)
        return hinglish
          ? "Range verify nahi hui. Naye slots poochho."
          : "I can’t verify that range. Please ask for fresh slots.";
      return prompt(bounds, {
        ...state,
        hinglish,
        pendingRange: true,
        requestId: incomingId,
      });
    }
    limits.start = bounds.lower;
    limits.end = bounds.upper;
  }
  if (cutoff) {
    const at = calendarCutoff(date, timeZone, cutoff.time);
    if (typeof at !== "number") {
      const question =
        at === "clock-change"
          ? hinglish
            ? "Clock change se ye time skip ya repeat hota hai. Doosra time batao."
            : "That time is skipped or repeated by a clock change. Please choose another time."
          : hinglish
            ? "AM ya PM? Pura time batao, jaise 2 PM ya 14:00."
            : "AM or PM? Give the full time, for example 2 PM or 14:00.";
      if (state.pendingCutoff)
        return hinglish
          ? "Time verify nahi hua. Naye slots poochho."
          : "I can’t verify that time. Please ask for fresh slots.";
      return prompt(question, {
        ...state,
        hinglish,
        pendingCutoff: cutoff,
        requestId: incomingId,
      });
    }
    if (cutoff.side === "after") limits.start = at;
    else limits.end = at;
  }
  const prefs = await savedAvailability(userId).catch(() => null);
  if (!prefs) return;
  const windows = remainingWindows(state, prefs, Date.now(), direction, limits);
  if (!windows) return;
  const title = "Primary Google Calendar · " + date + " · " + timeZone + "\n\n";
  // Splitting at two previously shown slots can create more fragments
  // than a normal two-shift search. Preserve the two-read limit.
  if (!(await active(userId, scope)) || Date.now() >= state.until) return;
  for (const window of windows.slice(0, 2)) {
    const result = await readReplacement(userId, account, window, minutes);
    if (!result) return;
    const latest = await savedAvailability(userId).catch(() => null);
    if (
      JSON.stringify(latest) !== JSON.stringify(prefs) ||
      !(await active(userId, scope)) ||
      Date.now() >= state.until
    )
      return;
    const start = result[0];
    if (start === undefined) continue;
    if (start <= Date.now()) return;
    const end = start + minutes * 60_000;
    const clock = calendarClock(timeZone, start - 86400000, end + 86400000);
    return prompt(
      title +
        (hinglish
          ? minutes + " min ka naya free slot"
          : "Another " + minutes + "-minute opening") +
        " · " +
        clock.format(start) +
        "–" +
        clock.format(end) +
        (hinglish
          ? "\n\nKuch book nahi kiya. Draft ke liye “Ye slot book karo” likho."
          : "\n\nNothing booked. Reply “Hold this slot” to review a draft."),
      {
        requestId: incomingId,
        linkId: state.linkId,
        account,
        timeZone,
        date,
        minutes,
        hinglish,
        until: Math.min(state.until, start),
        holdStart: start,
      },
    );
  }
  if (windows.length > 2)
    return hinglish
      ? "Puri range check nahi hui. Chhoti range ke saath dobara poochho."
      : "I couldn’t check the entire window. Ask again with a narrower range.";
  const when =
    direction === "later"
      ? "iske baad "
      : direction === "earlier"
        ? "isse pehle "
        : "";
  return (
    title +
    (hinglish
      ? "Is range mein " + when + minutes + " min ka koi aur slot nahi mila."
      : "No " +
        (direction ?? "other") +
        " " +
        minutes +
        "-minute opening fits in that window.")
  );
}

// Select from the displayed order, never from a new search. The original
// positions stay fixed even if a time has since passed or become busy.
export async function answerCalendarSelection(
  identity: Thread,
  scope: Scope,
  incomingId: string,
  request: CalendarSelection,
  onDraft: (id: string) => void,
) {
  const offer = await readCalendarTurn(identity, scope, incomingId);
  if (offer === null && request.replyOnly) return null;
  if (!offer || offer.state.replacement) return;
  const state = offer.state;
  const { replyOnly, replacementOnly } = request;
  const hinglish = request.hinglish || (replyOnly === true && state.hinglish);
  // A bare answer to a read question must never reach the draft path.
  if (replyOnly && state.choosingRecheck) {
    if (request.index === undefined || state.starts?.length !== 2) return;
    return checkShownSlot(
      identity,
      scope,
      incomingId,
      state,
      request.index,
      hinglish,
    );
  }
  if (replyOnly && !state.choosingHold) return;

  // Only the separate replacement carries holdStart. Do not renumber
  // it as the first option or substitute it for an unavailable second.
  const choices = replacementOnly ? undefined : state.starts;
  const { recheckedIndex } = state;
  if (
    recheckedIndex !== undefined &&
    (replacementOnly ||
      (request.index !== undefined && request.index !== recheckedIndex))
  )
    return;
  const index =
    recheckedIndex ?? request.index ?? (choices?.length === 1 ? 0 : undefined);
  if (
    index === undefined &&
    choices?.length === 2 &&
    !state.choosingHold &&
    !state.choosingRecheck
  ) {
    return prompt(
      hinglish
        ? "Pehla ya doosra slot hold karna hai? Kuch book nahi kiya."
        : "Which slot should I hold, the first or the second? Nothing booked.",
      { ...state, requestId: incomingId, hinglish, choosingHold: true },
    );
  }
  const start = index === undefined ? state.holdStart : choices?.[index];
  if (start === undefined) return;
  const { userId, conversationId, timeZone } = identity;
  const { account, date, minutes, until, linkId } = offer.state;
  const end = start + minutes * 60_000;
  const eligible = async () =>
    (await allowedSlot(userId, timeZone, start, minutes)) &&
    Date.now() < Math.min(start, until);
  if (
    calendarDate(new Date(start), timeZone) !== date ||
    calendarDate(new Date(end - 1), timeZone) !== date ||
    !(await eligible())
  )
    return;
  const checked = await checkPrimaryInterval(userId, account, start, end);
  if (!(await active(userId, scope)) || !(await eligible())) return;
  if (checked === "busy") {
    const text = hinglish
      ? "Ye slot ab busy hai. Kuch book nahi kiya."
      : "That slot is now busy. Nothing booked.";
    return index !== undefined && state.bounds
      ? conflictPrompt(state, incomingId, index, hinglish, text)
      : text;
  }
  if (checked !== "free") return;

  const channel = scope === "personal" ? "web" : scope.channel;
  const draftPayload = createEventSchema.parse({
    summary: "Personal hold",
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    timeZone,
  });
  const tools = gateTools(
    {
      createEvent: tool({
        inputSchema: z.strictObject({}),
        execute: async () => {
          const action = await propose({
            conversationId,
            calendarOffer: {
              messageId: offer.messageId,
              cursor: offer.cursor,
              account,
              linkId,
              expiresAt: new Date(Math.min(until, start)),
            },
            data: {
              userId,
              channel,
              kind: "create_event",
              status: "pending",
              corsairOperationPath: OPERATION_PATH.create_event,
              draftPayload,
            },
          });
          return action.id;
        },
      }),
    },
    userId,
    null,
    false,
  );
  const id: unknown = await tools.createEvent?.execute?.(
    {},
    { toolCallId: "createEvent", messages: [] },
  );
  if (typeof id !== "string") return;
  const clock = calendarClock(timeZone, start - 86400000, end + 86400000);
  const when =
    date +
    " · " +
    clock.format(start) +
    "–" +
    clock.format(end) +
    " · " +
    timeZone;
  onDraft(id);
  return (
    "Personal hold · Primary Google Calendar\n" +
    when +
    (hinglish
      ? "\n\nDraft approval ka intezaar kar raha hai. Koi guest nahi hai. Kuch book nahi kiya."
      : "\n\nDraft ready for approval. No guests. Nothing booked.")
  );
}
