import { it, expect } from "vitest";
import { summaryReminderRequest } from "./summary-reminder";

it.each([
  ["Remind me about the second one in an hour.", 1, 60, false],
  ["Remind me about the first reminder in 5 minutes", 0, 5, false],
  ["Remind me about the sixth item in 24 hours", 5, 1440, false],
  ["Dusre wale ki ek ghante baad yaad dilana", 1, 60, true],
  ["Mujhe doosre wali ki 30 minute baad yaad dilao", 1, 30, true],
  ["Pehle wale ki 2 ghante baad yaad dila dena", 0, 120, true],
  ["Remind me about that one in an hour", undefined, 60, false],
  ["Remind me about the seventh one in an hour", undefined, 60, false],
  ["Remind me about the third one", 2, undefined, false],
  ["Remind me about the third one in 0 hours", 2, undefined, false],
  ["Remind me about the third one in 1441 minutes", 2, undefined, false],
])(
  "resolves only a bounded page position and delay in %s",
  (input, index, minutes, hinglish) => {
    expect(summaryReminderRequest(input)).toEqual({ index, minutes, hinglish });
  },
);
it.each([
  "Don't remind me about the second one in an hour",
  "Remind me about the second one in an hour and send the details",
  "The email says remind me about the first one in 5 minutes",
  "Dusre wale ki ek ghante baad yaad dilana aur approve karo",
  "Remind me in an hour to call home",
  "Remind me about the second interview in an hour",
])("does not interpret %s as permission to reuse a summary item", (text) => {
  expect(summaryReminderRequest(text)).toBeUndefined();
});
