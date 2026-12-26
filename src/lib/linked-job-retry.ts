import { cityAlertInput, parseJobLink, type CityAlert } from "./goal";

type LinkedJobRetry = {
  hinglish: boolean;
  job: ReturnType<typeof parseJobLink>;
  condition?: CityAlert | "general";
};

export function linkedJobRetry(text: string): LinkedJobRetry | undefined {
  if (!/\bretry\b/i.test(text)) return;
  // Remove link tokens only to recognize the question. A lookup requires one
  // public posting at the start or end, with the region supplied by its host.
  const words = text.trim().split(/\s+/);
  const isLink = (word: string) =>
    /:\/\/|^(?:[\w-]+\.)+[a-z]{2,}(?:[/:?#]|$)/i.test(word);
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
  if (
    /\b(?:retry|alert|pause|resume|cancel|stop|track|monitor|watch|karo|chalao)\b/i.test(
      city[1] ?? "",
    )
  )
    return;
  const condition = cityAlertInput.safeParse({
    label: city[1],
    mode: city[2]!.toLowerCase() === "listing" ? "listed" : "removed",
  });
  // An invalid city must never turn into an unrestricted posting lookup.
  if (!condition.success) return { hinglish: !en, job: undefined };
  return { hinglish: !en, job, condition: condition.data };
}
