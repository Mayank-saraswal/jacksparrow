import { publicRepoFromUrl } from "./goal";

// Keep words inside URLs out of intent detection. Count every link, including
// invalid destinations, before considering a target for either proposal path.
function parts(text: string) {
  const words = text.trim().split(/\s+/);
  const links = words.filter((word) => /^https?:\/\//i.test(word));
  const command = words
    .filter((word) => !/^https?:\/\//i.test(word))
    .join(" ")
    .replace(/[:.!]$/, "")
    .trim();
  const repository =
    links.length === 1 && !/https?:\/\//i.test(command)
      ? publicRepoFromUrl(links[0]!)
      : undefined;
  return { command, repository };
}

function singleCommand(command: string, repository?: string) {
  // A separator left by multiple links may only lead to a clarification.
  return repository
    ? command
    : command.replace(/^(?:aur|ya|or|and) | (?:aur|ya|or|and)$/gi, "");
}

const retryOrdinals = [
  ["first", "1st", "pehli", "pahli"],
  ["second", "2nd", "doosri", "dusri"],
  ["third", "3rd", "teesri", "tisri"],
  ["fourth", "4th", "chauthi"],
  ["fifth", "5th", "paanchvi", "panchvi"],
];

// Timings come from a saved watch. A question cannot authorize a new one.
export function releaseStatusRequest(text: string) {
  // Drop a separator only between links. Keep both URLs for the target count.
  const { command, repository } = parts(
    text
      .trim()
      .replace(/\?$/, "")
      .replace(
        /(^|\s)(https?:\/\/\S+)\s+(?:or|and|ya|aur)(?=\s+https?:\/\/)/gi,
        "$1$2",
      ),
  );
  const request = singleCommand(command, repository).replace(/\?$/, "");
  const en =
    /^when did (?:the )?(\w+) (?:one|repo|release watch) last succeed$/i.exec(
      request,
    );
  const hi =
    /^(\w+)(?: wali)?(?: repo)? (?:last successfully kab check hui thi|ka last successful release check kab (?:hua )?tha)$/i.exec(
      request,
    );
  const whenEn =
    /^when will (?:the )?(\w+) (?:one|repo|release watch) retry$/i.exec(
      request,
    );
  const whenHi =
    /^(\w+)(?: wali)?(?: repo)? ka (?:(?:agla|next) )?retry kab (?:hai|hoga)$/i.exec(
      request,
    );
  const position = (en ?? hi ?? whenEn ?? whenHi)?.[1]?.toLowerCase();
  if (position) {
    const index = retryOrdinals.findIndex((names) => names.includes(position));
    if (index >= 0) {
      // A link alongside an ordinal is ambiguous. Never silently strip it.
      const linked = /https?:\/\//i.test(text);
      if (whenEn || whenHi)
        return {
          retries: "when",
          hinglish: !!whenHi,
          ordinal: linked ? undefined : index + 1,
        };
      return linked
        ? { hinglish: !!hi }
        : { hinglish: !!hi, ordinal: index + 1 };
    }
  }
  const statusEn =
    /^is (?:(?:this|the|my) )?(?:github )?release (?:(?:watch )?retry (?:for )?(?:still )?pending|watch (?:for )?(?:still )?pending retry)(?: for)?$/i.test(
      request,
    ) ||
    /^when will (?:(?:this|the|my) )?(?:github )?release watch (?:for )?retry$/i.test(
      request,
    );
  const retryHi = request.replace(/^kya | kya$/i, "");
  const statusHi =
    /^(?:(?:is repo )?ka (?:(?:github )?release )?|(?:meri )?(?:github )?release )retry (?:abhi bhi )?pending hai$/i.test(
      retryHi,
    ) ||
    /^(?:is repo ki |meri )?(?:github )?release watch ka retry (?:(?:abhi bhi )?pending hai|kab (?:hai|hoga))$/i.test(
      retryHi,
    );
  if (statusEn || statusHi)
    return { repository, retries: "status", hinglish: statusHi };

  const listEn =
    /^(?:which (?:of my )?(?:github )?release watches are (?:waiting for (?:a )?retry|pending retry|retrying)|(?:show|list)(?: me)? (?:my )?pending (?:github )?release (?:watch )?retries)$/i.test(
      request,
    );
  const listHi =
    /^(?:(?:meri )?(?:kaun|kon)(?: (?:kaun|kon))? si (?:github )?release watches retry (?:ka (?:wait|intezaar) kar rahi|pe|par) (?:hai|hain)|(?:meri )?pending (?:github )?release (?:watch )?retries (?:dikhao|batao))$/i.test(
      request,
    );
  // Never broaden a question with a target into an account-wide read.
  if (listEn || listHi)
    return {
      hinglish: listHi,
      retries: /https?:\/\//i.test(text) ? "clarify" : "list",
    };

  if (
    /^(?:when was (?:the |my )?last successful (?:github )?release check|when did you last (?:successfully )?check (?:github )?releases)(?: for)?$/i.test(
      request,
    )
  )
    return { repository, hinglish: false, last: true };
  if (
    /^(?:(?:is repo )?(?:ko |ki releases? )last (?:successfully )?kab check (?:kiya tha|ki thi)|(?:is repo ka |ka )?last successful release check kab (?:hua )?tha)$/i.test(
      request,
    )
  )
    return { repository, hinglish: true, last: true };
  if (
    /^(?:when is (?:my |the )?next release check|when will you (?:next )?check releases|(?:show (?:me )?)?(?:my )?release watch status)(?: for)?$/i.test(
      request,
    )
  )
    return { repository, hinglish: false };
  if (
    /^(?:is repo )?(?:(?:ki|ka) )?(?:github )?(?:release watch kab check hogi|(?:agla |next )?release check kab (?:hai|hoga)|release watch ka status(?: dikhao| batao)?)$/i.test(
      request,
    )
  )
    return { repository, hinglish: true };
}

// The model may handle less structured wording, but must not pick a repository
// from alternatives or turn a refusal into a draft.
export function releaseTarget(text: string) {
  if (releaseStatusRequest(text)) return;
  const { command, repository } = parts(text);
  if (
    !/\b(?:releases?|versions?)\b/i.test(command) ||
    // "Watch" can name an existing watch in a retry question.
    /\bretr(?:y|ies|ying)\b/i.test(command) ||
    !/\b(?:watch|monitor|track|notify|alert|tell me when|let me know|nazar|batana|bata dena)\b/i.test(
      command,
    ) ||
    /\b(?:mat|mt|nahin?|nhi|na|band|rok|no|not|don['’]?t|never|stop|cancel|avoid|skip|without|instead|except|unwatch|how to|pre[- ]?releases?|alpha|beta|nightly|rc)\b/i.test(
      command,
    )
  )
    return;
  return repository;
}

export function parseReleaseRequest(text: string) {
  const { command, repository } = parts(text);
  const request = singleCommand(command, repository);
  if (
    /^(?:watch|monitor|track) (?:github )?releases (?:for|of|on)$/i.test(
      request,
    )
  )
    return { hinglish: false, repository };

  const subject = request.replace(
    /^(?:mujhe )?(?:jab )?(?:(?:is |yeh? )?(?:github )?(?:repo|repository) )?(?:iski |ki |ke |ka )?(?:github )?/i,
    "",
  );
  const track =
    /^(?:stable )?releases?(?: ko)? (?:track|monitor|watch) (mat )?(?:karo|kro|kar do|karna)$/i.exec(
      subject,
    );
  const observe =
    /^(?:stable )?releases? (?:pe|par) nazar (?:rakho|rakhna)$/i.test(subject);
  const notify =
    /^(?:(?:nayi|nai) (?:stable )?release|naya (?:stable )?version) (?:aaye|aye) (?:toh?|tab) (?:mujhe )?(?:batana|bata dena)$/i.test(
      subject,
    );
  if (track?.[1])
    return { hinglish: true, negated: true, repository: undefined };
  if (track || observe || notify) return { hinglish: true, repository };
}
