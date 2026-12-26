// A target can only lead to clarification. Never treat words in a URL as
// instructions, or silently turn a scoped question into a private list.
export function jobRetryRequest(text: string) {
  const words = text.trim().split(/\s+/);
  const command = words.filter(
    (word) => !/:\/\/|^(?:[\w-]+\.)+[a-z]{2,}(?:[/:?#]|$)/i.test(word),
  );
  const clarify = command.length !== words.length;
  const request = command.join(" ").replace(/[:.!?]$/, "");
  const list = clarify
    ? request.replace(/^(?:and|or|aur|ya) | (?:for|and|or|aur|ya)$/gi, "")
    : request;
  const english =
    /^which (?:of my )?job (?:watches|alerts) are (?:waiting for (?:a )?retry|pending (?:a )?retry|retrying)$/i.test(
      list,
    ) ||
    /^(?:show|list) (?:me )?(?:all )?(?:my )?pending job (?:(?:watch|alert) )?retries$/i.test(
      list,
    );
  const hinglish =
    /^(?:meri )?(?:kaun|kon)(?: (?:kaun|kon))? si job (?:watches|alerts) retry (?:ka (?:wait|intezaar) kar rahi|pe|par) (?:hai|hain)$/i.test(
      list,
    ) ||
    /^(?:meri )?pending job (?:(?:watch|alert) )?retries (?:dikhao|batao)$/i.test(
      list,
    );
  if (english || hinglish) return { hinglish, clarify };
}
