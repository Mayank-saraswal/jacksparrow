export const cloudPrefix = "Cloud · ";
export const cloudPlugins = [
  "supabase",
  "neon",
  "cloudflare",
  "higgsfield",
  "sentry",
  "pagerduty",
  "stripe",
] as const;
export type CloudPlugin = (typeof cloudPlugins)[number];
export function isCloudPlugin(value: string): value is CloudPlugin {
  return cloudPlugins.some((plugin) => plugin === value);
}

export const maxCloudflarePage = 9999;
export type CloudInput = { requestId?: string; page?: number };
export type CloudPage = { items: string[]; more: boolean };
export type CloudTurn = { hinglish: boolean } & (
  | { clarification: string }
  | { plugin: "higgsfield"; requestId: string }
  | { plugin: "cloudflare"; page?: number }
  | { plugin: Exclude<CloudPlugin, "higgsfield" | "cloudflare"> }
);

export const cloudSubjects = {
  supabase: "Supabase projects",
  neon: "Neon projects",
  cloudflare: "Cloudflare zones",
  higgsfield: "Higgsfield request status",
  sentry: "Sentry organizations",
  pagerduty: "PagerDuty incidents",
  stripe: "Stripe active products",
} satisfies Record<CloudPlugin, string>;

// Only a complete question about one resource can authorize a read. Never
// drop filters, split a multi-action turn or extract a request ID from a URL.
function read(text: string): CloudTurn | undefined {
  const input = text
    .trim()
    .replace(/[ \t]+/g, " ")
    .replace(/[.!?]$/, "");
  if (input.length > 180 || !/^[ -~]+$/.test(input)) return;
  const words = input.toLowerCase();
  const en =
    /^(?:(?:can|could) you )?(?:please )?(?:show(?: me)?|list|display|check) (?:my )?(.+)$/.exec(
      words,
    )?.[1];
  const hi =
    /^(?:mujhe )?(?:mer[iae] )?(.+) (?:dikhao|dikha do|batao|list k(?:a)?ro|check k(?:a)?ro)$/.exec(
      words,
    )?.[1];
  const subject = en ?? hi;
  if (!subject) return;
  const hinglish = !en;
  const zonePage = hinglish
    ? /^cloudflare (?:ke )?zones (?:ka )?page ([1-9]\d*)$/.exec(subject)?.[1]
    : (/^cloudflare zones page ([1-9]\d*)$/.exec(subject)?.[1] ??
      /^page ([1-9]\d*) of (?:my )?cloudflare zones$/.exec(subject)?.[1]);
  if (zonePage && Number(zonePage) <= maxCloudflarePage)
    return { plugin: "cloudflare", page: Number(zonePage), hinglish };

  const requestId =
    /^higgsfield (?:request )?(\S+) status$/.exec(subject)?.[1] ??
    /^higgsfield status (?:for (?:request )?)?(\S+)$/.exec(subject)?.[1] ??
    (hinglish
      ? /^higgsfield (?:request )?(\S+) ka status$/.exec(subject)?.[1]
      : /^(?:the )?status of (?:my )?higgsfield request (\S+)$/.exec(
          subject,
        )?.[1]);
  if (
    requestId &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(requestId)
  )
    return { plugin: "higgsfield", requestId, hinglish };

  const list = subject
    .replace(/^pager duty /, "pagerduty ")
    .replace(/^(sentry )(?:orgs|organisations)$/, "$1organizations")
    .replace(/^active stripe products$/, "stripe active products");
  for (const plugin of cloudPlugins) {
    if (plugin === "higgsfield") continue;
    const expected = cloudSubjects[plugin].toLowerCase();
    if (
      list === expected ||
      (hinglish && list.replace(/^(\w+) k[ei] /, "$1 ") === expected)
    )
      return { plugin, hinglish };
  }
}

export function cloudTurn(text: string): CloudTurn | undefined {
  const request = read(text);
  if (request) return request;
  // A company name inside a job link or a release watch is not a command.
  const words = text.trim().replace(/https?:\/\/\S+/gi, "");
  const provider =
    /\b(supabase|neon|cloudflare|higgsfield|higsfiled|sentry|pager ?duty|stripe)\b/i
      .exec(words)?.[1]
      ?.toLowerCase()
      .replace(" ", "")
      .replace("higsfiled", "higgsfield");
  if (
    !provider ||
    !isCloudPlugin(provider) ||
    /^(?:please )?(?:remind me|set (?:a )?reminder|(?:mujhe )?yaad dila\w*|how (?:do|can) i|how to|explain)\b/i.test(
      words,
    ) ||
    !/\b(?:projects?|zones?|requests?|status|orgs?|organi[sz]ations?|incidents?|products?|keys?|tokens?|secrets?|show|display|list|read|check|search|find|open|send|share|create|update|delete|deploy|generate|cancel|refund|resolve|dikha\w*|bata\w*|bhej\w*|karo|kro)\b/i.test(
      words,
    )
  )
    return;
  const hinglish =
    /\b(?:mer[iae]|mujhe|mat|dikha\w*|bata\w*|bhej\w*|karo|kro)\b/i.test(words);
  if (
    provider === "cloudflare" &&
    /\bpages?\b/i.test(words) &&
    /\bzones?\b/i.test(words)
  )
    return {
      hinglish,
      clarification: hinglish
        ? `Koi app access nahi ki. 1 se ${maxCloudflarePage} tak ka ek page maango, jaise “Cloudflare ke zones ka page 2 dikhao”.`
        : `No apps accessed. Ask for one page from 1 to ${maxCloudflarePage}, for example “Show my Cloudflare zones page 2”.`,
    };
  const example =
    provider === "higgsfield"
      ? "Higgsfield request <UUID>" + (hinglish ? " ka status" : " status")
      : cloudSubjects[provider];
  return {
    hinglish,
    clarification: hinglish
      ? "Koi app access nahi ki. Ek baar mein ek sawaal poochho, jaise “" +
        example +
        " dikhao”."
      : "No apps accessed. Ask one question at a time, like “Show my " +
        example +
        "”.",
  };
}
