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

export const maxCloudPage = 9999;
export type CloudInput = { requestId?: string; page?: number; statuses?: true };
export type CloudPage = { items: string[]; more: boolean };
export type CloudTurn = { hinglish: boolean } & (
  | { clarification: string }
  | { plugin: "higgsfield"; requestId: string }
  | { plugin: "cloudflare"; page?: number }
  | { plugin: "supabase"; page?: number; statuses?: true }
  | { plugin: Exclude<CloudPlugin, "higgsfield" | "cloudflare" | "supabase"> }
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

export const supabaseStatuses = "Supabase project statuses";

export function cloudPageExample(
  plugin: "supabase" | "cloudflare",
  page: number,
  hinglish: boolean,
  statuses = false,
) {
  const statusList = plugin === "supabase" && statuses;
  if (!hinglish) {
    const subject = statusList ? supabaseStatuses : cloudSubjects[plugin];
    return `Show my ${subject} page ${page}`;
  }
  const topic =
    plugin === "cloudflare"
      ? "Cloudflare ke zones ka"
      : statusList
        ? "Supabase projects ka status"
        : "Supabase projects ka";
  return `${topic} page ${page} dikhao`;
}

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
  // Only these two readers accept pages. Keep the original subject intact
  // for every other reader so an unsupported page cannot become a full list.
  const paged = hinglish
    ? subject.replace(/^(cloudflare|supabase) ke /, "$1 ")
    : subject.replace(/^page ([1-9]\d*) of (?:my )?(.+)$/, "$2 page $1");
  const numbered = (
    hinglish ? /^(.+?) (?:ka )?page ([1-9]\d*)$/ : /^(.+) page ([1-9]\d*)$/
  ).exec(paged);
  const resource = numbered?.[1] ?? paged;
  const page = numbered ? Number(numbered[2]) : undefined;
  if (page && page > maxCloudPage) return;
  if (page && resource === "cloudflare zones")
    return { plugin: "cloudflare", page, hinglish };
  if (page && resource === "supabase projects")
    return { plugin: "supabase", page, hinglish };
  if (
    resource === "supabase project statuses" ||
    resource === "supabase projects status" ||
    (hinglish && resource === "supabase projects ka status")
  )
    return {
      plugin: "supabase",
      statuses: true,
      ...(page ? { page } : {}),
      hinglish,
    };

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
    /\bpages?\b/i.test(words) &&
    ((provider === "cloudflare" && /\bzones?\b/i.test(words)) ||
      (provider === "supabase" && /\bprojects?\b/i.test(words)))
  ) {
    const statuses =
      provider === "supabase" && /\bstatus(?:es)?\b/i.test(words);
    const prompt = cloudPageExample(provider, 2, hinglish, statuses);
    return {
      hinglish,
      clarification: hinglish
        ? `Koi app access nahi ki. 1 se ${maxCloudPage} tak ka ek page maango, jaise “${prompt}”.`
        : `No apps accessed. Ask for one page from 1 to ${maxCloudPage}, for example “${prompt}”.`,
    };
  }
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
