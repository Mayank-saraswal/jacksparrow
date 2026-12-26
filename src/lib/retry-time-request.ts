export const retryOrdinals = [
  ["first", "1st", "pehli", "pahli"],
  ["second", "2nd", "doosri", "dusri"],
  ["third", "3rd", "teesri", "tisri"],
  ["fourth", "4th", "chauthi"],
  ["fifth", "5th", "paanchvi", "panchvi"],
];

type RetryTimeRequest = {
  kind: "job" | "release" | "either";
  ordinal: number | undefined;
  hinglish: boolean;
};

export function retryTimeRequest(text: string): RetryTimeRequest | undefined {
  // Remove links only to recognize a question that needs clarification.
  const words: string[] = [];
  let linked = false;
  for (const word of text.trim().toLowerCase().split(/\s+/)) {
    if (/:\/\/|^(?:[\w-]+\.)+[a-z]{2,}(?:[/:?#]|$)/.test(word)) {
      linked = true;
      if (/^(?:for|and|or|aur|ya)$/.test(words.at(-1) ?? "")) words.pop();
    } else words.push(word);
  }
  const request = words.join(" ").replace(/[:.!?]$/, "");
  const en =
    /^when will (?:the )?(\w+) (one|repo|release watch|job(?: watch| alert)?) retry$/.exec(
      request,
    );
  const hi =
    /^(\w+)(?: wali)?(?: (repo|release watch|job(?: watch| alert)?))? ka (?:(?:agla|next) )?retry kab (?:hai|hoga)$/.exec(
      request,
    );
  const match = en ?? hi;
  if (!match) return;
  const index = retryOrdinals.findIndex((names) => names.includes(match[1]!));
  if (index < 0) return;
  const noun = match[2] ?? "one";
  return {
    kind:
      noun === "one" ? "either" : noun.startsWith("job") ? "job" : "release",
    ordinal: linked ? undefined : index + 1,
    hinglish: !!hi,
  };
}
