export const microsoftPrefix = "Microsoft · ";
export type MicrosoftRequest = {
  plugin: "onedrive" | "outlookcalendar" | "powerbi";
  hinglish: boolean;
};

// A more specific filter, a negation or a mixed action cannot authorize a
// different provider. In particular "Outlook calendar" would match both
// mail and Google Calendar in the general report planner.
export function microsoftTurn(text: string) {
  const read = microsoftRequest(text);
  if (read) return read;
  if (
    /^\s*(?:remind me|set (?:a )?reminder|(?:mujhe )?yaad dila\w*)\b/i.test(
      text,
    ) ||
    !/\b(?:one\s*drive|power\s*bi|outlook(?:['’]s|\s+k[aei])?\s+calendars?)\b/i.test(
      text,
    ) ||
    !/\b(?:calendars?|files?|folders?|items?|reports?|workspaces?|show|list|display|read|search|find|open|send|share|delete|create|upload|edit|dikha\w*|bata\w*|bhej\w*|karo)\b/i.test(
      text,
    )
  )
    return;
  const hinglish =
    /\b(?:mer[iae]|kal|aaj|dikha\w*|bata\w*|bhej\w*|karo)\b/i.test(text);
  return {
    hinglish,
    clarification: hinglish
      ? "Koi app access nahi ki. Ek baar mein ek list maango. OneDrive files, agle 24 ghante ka Outlook calendar ya Power BI workspaces dikha sakta hoon."
      : "No apps accessed. Ask for one list at a time. I can show OneDrive files, the next 24 hours on Outlook Calendar or Power BI workspaces.",
  };
}

// Only a complete, single-source question grants a read. Keep dates, filters,
// links and requests for further actions outside these fixed list operations.
export function microsoftRequest(text: string): MicrosoftRequest | undefined {
  const request = text
    .trim()
    .toLowerCase()
    .replace(/[ \t]+/g, " ")
    .replace(/[.!?]$/, "");
  const en =
    /^(?:(?:can|could) you )?(?:please )?(?:show(?: me)?|list|display) (?:my )?(.+)$/.exec(
      request,
    )?.[1];
  if (en) {
    if (/^onedrive (?:root )?(?:files(?: and folders)?|items)$/.test(en))
      return { plugin: "onedrive", hinglish: false };
    if (/^power ?bi workspaces$/.test(en))
      return { plugin: "powerbi", hinglish: false };
    if (
      /^outlook calendar(?: events)?(?: (?:for )?(?:the )?next 24 hours)?$/.test(
        en,
      )
    )
      return { plugin: "outlookcalendar", hinglish: false };
  }
  const hi =
    /^(?:mujhe )?(?:mer[iae] )?(.+) (?:dikhao|dikha do|batao|list karo)$/.exec(
      request,
    )?.[1];
  if (hi) {
    if (/^onedrive (?:ki )?(?:files(?: aur folders)?|items)$/.test(hi))
      return { plugin: "onedrive", hinglish: true };
    if (/^power ?bi (?:ke )?workspaces$/.test(hi))
      return { plugin: "powerbi", hinglish: true };
    if (
      /^(?:agle 24 ghante (?:ka|ke) )?outlook calendar(?: (?:ke )?events)?$/.test(
        hi,
      ) ||
      /^outlook calendar agle 24 ghante ke liye$/.test(hi)
    )
      return { plugin: "outlookcalendar", hinglish: true };
  }
}
