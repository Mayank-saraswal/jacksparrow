import { cityAlertInput, parseJobLink, type CityAlert } from "./goal";

type LinkedJobRetry = {
  hinglish: boolean;
  job: ReturnType<typeof parseJobLink>;
  condition?: CityAlert | "general";
};

const isLink = (word: string) =>
  /:\/\/|^(?:[\w-]+\.)+[a-z]{2,}(?:[/:?#]|$)/i.test(word);
const action =
  /\b(?:retry|alert|pause|resume|cancel|stop|track|monitor|watch|karo|chalao)\b/i;

function cityCondition(label: string | undefined, mode: string) {
  return cityAlertInput.safeParse({
    label,
    mode: mode.toLowerCase() === "listing" ? "listed" : "removed",
  });
}

export function linkedJobRetryChoice(
  text: string,
):
  | {
      hinglish: boolean;
      condition: CityAlert | "general";
      contextOnly: boolean;
    }
  | undefined {
  if (text.length > 160 || !/\b(?:listing|removal|watch)\b/i.test(text)) return;
  const words = text.trim().split(/\s+/);
  const input = words.join(" ").replace(/[.!?]$/, "");
  if (/^general (?:job )?watch$/i.test(input))
    return { hinglish: false, condition: "general", contextOnly: false };

  const city = /^(.+?)(?: (wal[iae]))? (listing|removal)( alert)?$/i.exec(
    input,
  );
  if (!city || words.some(isLink)) return;
  // Keep saved-location choices and standalone commands out of the city label.
  const label = city[1]!;
  if (
    action.test(label) ||
    /^(?:the$|my|this|that|what|which|when|how|is|can|please|kya|remind|remember|mujhe|kal|yaad|draft|create|write)\b/i.test(
      label,
    ) ||
    /\b(?:job|general|listing|removal|wal[iae]|no|don[’']?t|show|tell|send|find|check|search|email|open|delete|remove|notify|dikhao|batao)\b/i.test(
      label,
    )
  )
    return;
  const condition = cityCondition(label, city[3]!);
  if (condition.success)
    return {
      hinglish: !!city[2],
      condition: condition.data,
      contextOnly: !city[2] && !city[4],
    };
}

export function linkedJobRetry(text: string): LinkedJobRetry | undefined {
  if (!/\bretry\b/i.test(text)) return;
  // Remove link tokens only to recognize the question. A lookup requires one
  // public posting at the start or end, with the region supplied by its host.
  const words = text.trim().split(/\s+/);
  const links = words.filter(isLink);
  const command = words.filter((word) => !isLink(word)).join(" ");
  const question = (
    links.length > 1
      ? command.replace(/^(?:and|or|aur|ya) | (?:and|or|aur|ya)$/gi, "")
      : command
  ).replace(/[:.!?]$/, "");
  const [url] = links;
  const job =
    url &&
    links.length === 1 &&
    url.indexOf("://") === url.lastIndexOf("://") &&
    (url === words[0] || url === words.at(-1))
      ? parseJobLink(url)
      : undefined;

  const en =
    /^when will (.+) retry$/i.exec(question) ??
    /^is (.+) retry (?:still )?pending$/i.exec(question) ??
    /^is the retry for (.+?) (?:still )?pending$/i.exec(question);
  if (en && /^this job(?: watch)?$/i.test(en[1]!))
    return { hinglish: false, job };
  if (en && /^the general job watch$/i.test(en[1]!))
    return { hinglish: false, job, condition: "general" };

  const hi =
    /^(?:kya )?iss? job ka (general )?retry (?:kab (?:hoga|hai)|(?:abhi bhi )?pending hai)$/i.exec(
      question,
    );
  if (hi)
    return hi[1]
      ? { hinglish: true, job, condition: "general" }
      : { hinglish: true, job };

  const city = en
    ? /^the (?:(.+) )?(listing|removal) alert$/i.exec(en[1]!)
    : /^(?:(.+) wale )?(listing|removal) alert ka retry (?:kab (?:hoga|hai)|pending hai)$/i.exec(
        question,
      );
  if (!city) return;
  // A second question or action must not become part of a city name.
  if (action.test(city[1] ?? "")) return;
  const condition = cityCondition(city[1], city[2]!);
  // An invalid city must never turn into an unrestricted posting lookup.
  if (!condition.success) return { hinglish: !en, job: undefined };
  return { hinglish: !en, job, condition: condition.data };
}
