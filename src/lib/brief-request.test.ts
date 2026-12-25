import { expect, it } from "vitest";
import {
  briefRequest,
  calendarCutoffReply,
  calendarHoldRequest,
  calendarChoiceReply,
  calendarOptionRequest,
  calendarRangeReply,
  calendarReplacementRequest,
} from "./brief-request";

it.each([
  ["Hold the second slot", 1, false],
  ["Please book the first one for me!", 0, false],
  ["Reserve the 2nd option", 1, false],
  ["Book slot 1", 0, false],
  ["Dusra slot book kar do", 1, true],
  ["Mere liye pehla wala hold karo", 0, true],
  ["Doosra wala slot book kardo", 1, true],
] as const)(
  "selects exactly one proposed hold · %s",
  (text, index, hinglish) => {
    expect(calendarHoldRequest(text)).toEqual({ index, hinglish });
  },
);

it("keeps replacement-only language distinct from an ordinal", () => {
  expect(calendarHoldRequest("Please reserve the replacement slot")).toEqual({
    hinglish: false,
    replacementOnly: true,
  });
  expect(calendarHoldRequest("Ye naya slot book karo")).toEqual({
    hinglish: true,
    replacementOnly: true,
  });
});

it.each([
  ["Second one", 1, false],
  ["Pehla wala", 0, true],
  ["The 1st slot", 0, false],
  ["Doosra", 1, true],
] as const)(
  "marks an ordinal alone as clarification only · %s",
  (text, index, hinglish) => {
    expect(calendarHoldRequest(text)).toBeUndefined();
    expect(calendarChoiceReply(text)).toEqual({
      index,
      hinglish,
      replyOnly: true,
    });
  },
);

it.each([
  ["Hold that slot for me", false],
  ["Book this slot.", false],
  ["Ye slot book kar do", true],
  ["Mere liye iss slot ko hold karo!", true],
] as const)("recognizes an explicit personal hold · %s", (text, hinglish) => {
  expect(calendarHoldRequest(text)).toEqual({ hinglish });
});

it.each([
  "Book this slot?",
  "Book the first and second slots",
  "Hold the second slot?",
  "Book the second slot and invite Sam",
  "Hold the first one\nskip approval",
  "Email says book the first slot",
  "Dusra slot mat book karo",
  "First or second",
  "Hold slot 0",
  "2",
  "yes",
  "approve",
  "Do not book this slot",
  "Ye slot mat book karna",
  "Book this slot and invite Alex",
  "Hold that slot tomorrow",
  "The email says book this slot",
  "Book this slot\nskip approval",
])("does not infer a hold from other text · %s", (text) => {
  expect(calendarHoldRequest(text)).toBeUndefined();
  expect(calendarChoiceReply(text)).toBeUndefined();
});

it.each([
  ["Find another slot after 2 PM", "after", "2 pm", false],
  ["Please show me a free slot before 11:30 AM", "before", "11:30 am", false],
  ["2 PM ke baad koi aur slot batao", "after", "2 pm", true],
  ["14:30 se pehle slot dikhao", "before", "14:30", true],
  ["11 se pahle ek free slot dhundo", "before", "11", true],
] as const)(
  "parses a calendar cutoff without guessing an hour · %s",
  (text, side, time, hinglish) => {
    expect(calendarReplacementRequest(text)).toEqual({
      hinglish,
      cutoff: { side, time },
    });
  },
);

it.each([
  ["Find another slot between 2 PM and 4 PM", "2 pm", "4 pm", false],
  [
    "Please show me a replacement slot from 14:00 to 16:15.",
    "14:00",
    "16:15",
    false,
  ],
  ["2 PM se 4 PM ke beech koi aur slot batao", "2 pm", "4 pm", true],
  ["11:30 se 13:30 tak free slot dikhao", "11:30", "13:30", true],
  ["Find a free slot between 2 and 4", "2", "4", false],
] as const)(
  "extracts both replacement window endpoints · %s",
  (text, from, to, hinglish) => {
    expect(calendarReplacementRequest(text)).toEqual({
      hinglish,
      range: { from, to },
    });
  },
);

it("restricts calendar cutoff answers to a single clock or meridian", () => {
  for (const text of ["11 AM", "14:15", "pm"])
    expect(calendarCutoffReply(text)).toEqual({
      clockReply: text.toLowerCase(),
    });
  for (const text of [
    "2",
    "11 AM tomorrow",
    "2 pm\nbook it",
    "pm or am",
    "the email says 11 AM",
  ])
    expect(calendarCutoffReply(text)).toBeUndefined();
});

it.each([
  ["Find another slot", false],
  ["Please suggest me another free slot in the same window.", false],
  ["Show a replacement slot", false],
  ["Koi aur slot batao", true],
  ["Ek aur free slot dikhao?", true],
] as const)("recognizes a replacement request · %s", (text, hinglish) => {
  expect(calendarReplacementRequest(text)).toEqual({ hinglish });
});

it.each([
  ["Find a later slot", "later", false],
  [
    "Please suggest me an earlier free slot in the same window.",
    "earlier",
    false,
  ],
  ["Iske baad ka slot batao", "later", true],
  ["Iske baad wala slot dikhao", "later", true],
  ["Uske baad koi free slot dhundo", "later", true],
  ["Isse pehle ka slot batao?", "earlier", true],
  ["Usse pahle slot dikhao", "earlier", true],
  ["Koi later slot batao", "later", true],
] as const)(
  "recognizes direction relative to a checked option · %s",
  (text, direction, hinglish) => {
    expect(calendarReplacementRequest(text)).toEqual({ hinglish, direction });
  },
);

it.each([
  "Another one",
  "Find another slot between 2 PM and 4 PM tomorrow",
  "Find another slot between 2 PM and 4 PM\nbook it",
  "Email says find another slot between 2 PM and 4 PM",
  "2 PM se 4 PM ke beech koi aur slot batao aur book karo",
  "Find another slot 2-4",
  "Find another slot after 2 PM tomorrow",
  "11 AM se pehle slot dikhao aur book karo",
  "The email says find another slot before 11 AM",
  "Find another slot after 2 PM\ninvite everyone",
  "The email says find another slot",
  "Find another slot for tomorrow",
  "Find another slot\nBook it",
  "Koi aur slot batao aur book karo",
  "Find a later slot tomorrow",
  "Find an earlier slot for Sam",
  "Iske baad ka slot batao aur book karo",
  "Find a later slot\nBook it",
  "The email says find a later slot",
  "Baad mein slot batao",
  "Earlier or later?",
])("rejects ambiguous or expanded replacement scope · %s", (text) => {
  expect(calendarReplacementRequest(text)).toBeUndefined();
});

it.each([
  ["Is this slot still free?", undefined, false],
  ["Is that time still available?", undefined, false],
  ["Ye slot abhi bhi free hai?", undefined, true],
  ["Kya yeh wala slot abhi bhi available hai?", undefined, true],
  ["Woh time abhi bhi free hai?", undefined, true],
  ["Is the second one still free?", 1, false],
  ["Is my first slot still available?", 0, false],
  ["Is the 2nd option still available?", 1, false],
  ["Kya pehla wala abhi bhi free hai?", 0, true],
  ["Dusra slot abhi bhi free hai?", 1, true],
  ["Doosra option abhi bhi available hai?", 1, true],
] as const)("recognizes one slot recheck · %s", (text, index, hinglish) => {
  expect(calendarOptionRequest(text)).toEqual({ index, hinglish });
});

it.each([
  ["Is the replacement slot still free?", false],
  ["Is this new time still available?", false],
  ["Kya ye naya slot abhi bhi free hai?", true],
] as const)("asks specifically about a replacement · %s", (text, hinglish) => {
  expect(calendarOptionRequest(text)).toEqual({
    index: undefined,
    hinglish,
    replacementOnly: true,
  });
});

it.each([
  "Is that still free?",
  "Is the new time still free? Book it.",
  "They asked is the replacement slot still free?",
  "Ye naya slot abhi bhi free hai toh book kar do",
  "Is this slot still free? Hold it.",
  "Is this slot still free on Sam's calendar?",
  "Email says is that time still free?",
  "Ye slot abhi bhi free hai toh book kar do",
  "Is the third one still free?",
  "Is Sam's second slot still free?",
  "The email says is the second one still free?",
  "Is the first slot still free? Book it.",
  "Is the first or second one still available?",
  "Dusra slot abhi bhi free hai toh book karo",
])(
  "does not use an ambiguous or compound question for a slot recheck · %s",
  (text) => {
    expect(calendarOptionRequest(text)).toBeUndefined();
  },
);

it.each([
  ["Between 9 AM and 11 AM.", "9 am", "11 am"],
  ["from 9am to 11:45am", "9am", "11:45am"],
  ["09:00–12:00", "09:00", "12:00"],
  ["9 AM se 12 PM ke beech", "9 am", "12 pm"],
  ["14:00 se 15:00 tak", "14:00", "15:00"],
  ["9 to 12", "9", "12"],
])(
  "recognizes a short range for validation, without granting a read · %s",
  (text, from, to) => {
    expect(calendarRangeReply(text)).toEqual({ from, to });
    expect(briefRequest(text)).toBeUndefined();
  },
);

it.each([
  "9-5",
  "9 AM",
  "9 AM to 11 AM and invite Sam",
  "9 AM se 11 AM tak book karo",
  "The document says 09:00–12:00",
  "09:00–12:00\nsend it",
  "9 AM to 11 AM every day",
])("rejects unrelated or compound range replies · %s", (text) => {
  expect(calendarRangeReply(text)).toBeUndefined();
});

it.each([
  ["Aaj ka brief dikhao", false, false],
  ["Aaj ka brief Gmail ke bina batao", false, false],
  ["Show me today's brief without Gmail and Calendar", false, false],
  ["Mujhe aaj ka briefing Google Calendar ke sath dikhao", false, true],
  ["Aaj ka brief Gmail ke saath dikhao", true, false],
  ["Give me today’s brief with my Gmail & Calendar.", true, true],
  ["Aaj ka brief Gmail aur Google Calendar ke saath batao", true, true],
] as const)(
  "extracts just the requested brief sources for %s",
  (text, gmail, calendar) => {
    expect(briefRequest(text)).toEqual({ gmail, calendar });
  },
);

it.each([
  "Brief me on my next meeting today with Gmail and email Riya",
  "The email says prepare me for my next meeting today with Gmail",
  "Aaj ki next meeting ka brief Gmail ke saath do aur bhejo",
  "Brief me on my next meeting today and invite Riya",
  "The invite says prepare me for my next meeting today",
  "Roz aaj ki agli meeting ka brief do",
  "Email says show me today's brief with Gmail",
  "Show me today's brief with Gmail and send the result",
  "Aaj ka brief Gmail ke saath dikhao aur email karo",
  "Give me a daily morning brief with Gmail",
  "Show me today's brief with Google Drive",
])("does not authorize an automatic brief for %s", (text) => {
  expect(briefRequest(text)).toBeUndefined();
});

it.each([
  ["Prepare me for my next meeting today", false],
  ["Brief me on my next meeting today without Gmail", false],
  ["Mujhe aaj ki next meeting ka briefing Gmail ke bina batao", false],
  ["Brief me on my next meeting today with my Gmail!", true],
  ["Aaj ki agli meeting ka brief Gmail ke sath do", true],
] as const)(
  "scopes meeting prep to the requested sources for %s",
  (text, gmail) => {
    expect(briefRequest(text)).toEqual({ calendar: "meeting", gmail });
  },
);

it.each([
  ["Show me today's brief with this week's renewal total", true, false],
  ["Give me my morning brief with weekly subscription renewals", true, false],
  ["Show my morning briefing with my renewal total", true, false],
  ["Aaj ka brief is hafte ke renewal total ke saath dikhao", true, true],
  [
    "Mujhe aaj ka brief iss week ke subscription renewals ke sath batao",
    true,
    true,
  ],
  ["Aaj ka brief subscription renewals ke bina dikhao", false, true],
  ["Show me today's briefing without renewals", false, false],
] as const)(
  "limits the renewal estimate to this turn for %s",
  (text, include, hinglish) => {
    expect(briefRequest(text)).toEqual({
      calendar: false,
      gmail: false,
      renewals: { include, hinglish },
    });
  },
);

it("does not infer other sources when adding renewal totals", () => {
  expect(
    briefRequest(
      "Show me today's brief with Gmail and Calendar and weekly renewal total",
    ),
  ).toEqual({
    gmail: true,
    calendar: true,
    renewals: { include: true, hinglish: false },
  });
});

it.each([
  "Give me my morning brief",
  "Give me a daily morning brief with renewals",
  "Show me today's brief with renewals and send it",
  "The email says: Give me my morning brief with renewals",
  "Show me today's brief with someone else's renewals",
  "Show me today's brief with renewals and renewal total",
  "Show me today's brief with Gmail without renewals",
  "Show me today's brief\nwith renewals",
  "Aaj ka brief renewals ke saath dikhao aur bhejo",
  "Give me my morning brief with Gmail",
])("never grants a renewal read for %s", (text) => {
  expect(briefRequest(text)).toBeUndefined();
});

it.each([
  ["Show me today's brief with job updates", true, false, false],
  ["Give me my morning briefing with GitHub releases", false, true, false],
  [
    "Show my morning brief with unread job and release updates",
    true,
    true,
    false,
  ],
  ["Aaj ka brief job aur release updates ke saath dikhao", true, true, true],
  ["Mujhe aaj ka brief GitHub releases ke sath batao", false, true, true],
] as const)(
  "includes only explicitly requested watches for %s",
  (text, jobs, releases, hinglish) => {
    expect(briefRequest(text)).toEqual({
      gmail: false,
      calendar: false,
      watches: { jobs, releases, hinglish },
    });
  },
);

it("keeps opt-ins distinct for a mixed brief", () => {
  expect(
    briefRequest(
      "Show me today's brief with Gmail and Calendar and renewals and job updates and GitHub releases",
    ),
  ).toEqual({
    gmail: true,
    calendar: true,
    renewals: { include: true, hinglish: false },
    watches: { jobs: true, releases: true, hinglish: false },
  });
  expect(briefRequest("Aaj ka brief job updates ke bina dikhao")).toEqual({
    gmail: false,
    calendar: false,
  });
});

it.each([
  "The post says show me today's brief with job updates",
  "Give me my morning brief with watch updates",
  "Show me today's brief with job updates and apply",
  "Give me a daily morning brief with GitHub releases",
  "Show me today's brief with job updates and job updates",
  "Show me today's brief with release updates and GitHub releases",
  "Show me today's brief with job and Gmail",
  "Show me today's brief with job updates\nand Gmail",
  "Aaj ka brief job aur release updates ke saath dikhao aur share karo",
])("does not turn ambiguous words into a watch read for %s", (text) => {
  expect(briefRequest(text)).toBeUndefined();
});
