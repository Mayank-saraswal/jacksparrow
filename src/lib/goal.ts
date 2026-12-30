import { z } from "zod";

// A reminder validates the zone at several trust boundaries and then
// resolves local wall time. Reuse only formatters, never dates or offsets.
const formatters = new Map<string, Intl.DateTimeFormat>();
function localFormatter(timeZone: string) {
  const cached = formatters.get(timeZone);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  if (formatters.size >= 32) formatters.delete(formatters.keys().next().value!);
  formatters.set(timeZone, formatter);
  return formatter;
}

export const zone = z
  .string()
  .max(80)
  .refine((value) => {
    try {
      localFormatter(value);
      return true;
    } catch {
      return false;
    }
  });
export const githubRepository = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_-][a-z0-9._-]{0,99}$/);
export function publicRepoFromUrl(input: string) {
  const match =
    /^https:\/\/github\.com\/([^/?#]+\/[^/?#]+)(?:\/releases)?\/?$/i.exec(
      input,
    );
  const repo = githubRepository.safeParse(match?.[1]);
  return repo.success ? repo.data : undefined;
}
const jobBoard = z.enum([
  "greenhouse",
  "lever",
  "lever-eu",
  "smartrecruiters",
  "ashby",
]);
const postingId = z.string().regex(/^\d{1,18}$/);
const uuidPosting = z.string().uuid();
const companySlug = z.string().regex(/^[a-zA-Z0-9_-]{1,90}$/);
export function jobLink(board: unknown, company: unknown, jobId: unknown) {
  const b = jobBoard.safeParse(board ?? "greenhouse");
  const slug = companySlug.safeParse(company);
  if (!b.success || !slug.success) return;
  if (b.data === "smartrecruiters") {
    const id = postingId.safeParse(jobId);
    if (id.success)
      return "https://jobs.smartrecruiters.com/" + slug.data + "/" + id.data;
    return;
  }
  if (b.data === "greenhouse") {
    const id = postingId.safeParse(jobId);
    if (id.success)
      return (
        "https://job-boards.greenhouse.io/" + slug.data + "/jobs/" + id.data
      );
    return;
  }
  const id = uuidPosting.safeParse(jobId);
  if (b.data === "ashby") {
    if (id.success)
      return "https://jobs.ashbyhq.com/" + slug.data + "/" + id.data;
    return;
  }
  if (id.success)
    return (
      (b.data === "lever"
        ? "https://jobs.lever.co/"
        : "https://jobs.eu.lever.co/") +
      slug.data +
      "/" +
      id.data
    );
}
export function parseJobLink(url: string) {
  // Use the numeric posting ID. The optional title and tracking parameters
  // can change without changing the job.
  const smart =
    /^https:\/\/jobs\.smartrecruiters\.com\/([\w-]{1,90})\/(\d{1,18})(?:-[\w.%~-]+)?\/?(?:[?#]\S*)?$/i.exec(
      url,
    );
  if (smart && !/%(?:2f|5c)/i.test(url.split(/[?#]/, 1)[0]!))
    return {
      board: "smartrecruiters",
      company: smart[1]!,
      jobId: smart[2]!,
    } as const;
  const ashby =
    /^https:\/\/jobs\.ashbyhq\.com\/([\w-]{1,90})\/([a-f0-9-]{36})(?:\/application)?\/?(?:[?#]\S*)?$/i.exec(
      url,
    );
  if (ashby && uuidPosting.safeParse(ashby[2]).success)
    return {
      board: "ashby",
      company: ashby[1]!,
      jobId: ashby[2]!.toLowerCase(),
    } as const;
  const gh =
    /^https:\/\/(?:job-)?boards\.greenhouse\.io\/([\w-]+)\/jobs\/(\d+)\/?(?:[?#].*)?$/.exec(
      url,
    );
  const lever =
    /^https:\/\/jobs\.(eu\.)?lever\.co\/([\w-]+)\/([a-f0-9-]+)(?:\/apply)?\/?(?:[?#].*)?$/i.exec(
      url,
    );
  const board = gh ? "greenhouse" : lever?.[1] ? "lever-eu" : "lever";
  const company = gh?.[1] ?? lever?.[2];
  const jobId = gh?.[2] ?? lever?.[3];
  if (company && jobId && jobLink(board, company, jobId))
    return { board, company, jobId } as const;
}

// A public link alone doesn't authorize reading saved watches. Match only
// a complete request, with one URL before or after the command.
export function savedJobRequest(text: string) {
  const input = text.trim();
  if (/^https:\/\/jobs\.(?:eu\.)?lever\.co\/\S+$/i.test(input))
    return { bare: true, hinglish: false, job: undefined };
  if (!/locations/i.test(input)) return;
  const words = input.split(/\s+/);
  const isUrl = (word: string) => /^https?:\/\//i.test(word);
  const links = words.filter(isUrl);
  const command = words
    .filter((word) => !isUrl(word))
    .join(" ")
    .replace(/[:.!?]$/, "");
  const en =
    /^show (?:me )?(?:saved )?locations for (?:this|the) job(?: in (.+))?$/i.exec(
      command,
    );
  const hi =
    /^(?:is|iss|ye|yeh) job ki (?:(.+?) wali )?(?:saved )?locations (?:dikhao|batao)$/i.exec(
      command,
    );
  if (!en && !hi) return;
  const label = en?.[1] ?? hi?.[1];
  const city = cityAlertInput.shape.label.safeParse(label);
  const [url] = links;
  const job =
    url && links.length === 1 && (url === words[0] || url === words.at(-1))
      ? parseJobLink(url)
      : undefined;
  return {
    bare: false,
    hinglish: !!hi,
    // Never widen a malformed condition to all watches on the posting.
    city: label === undefined ? undefined : city.success ? city.data : null,
    job: job?.board === "lever" || job?.board === "lever-eu" ? job : undefined,
  };
}

export function savedJobMode(text: string) {
  const match =
    /^(?:job (listing|removal) alert|(listing|hatne) wala alert)[.!]?$/i.exec(
      text.trim(),
    );
  if (!match) return;
  return {
    mode:
      (match[1] ?? match[2])!.toLowerCase() === "listing"
        ? "listed"
        : "removed",
    hinglish: !!match[2],
  } as const;
}

// Alerts use a single literal location label, never a guessed home city.
export const cityAlertInput = z
  .object({
    label: z
      .string()
      .trim()
      .max(80)
      .regex(/^\p{L}[\p{L}\p{M}.'’-]*(?:,? \p{L}[\p{L}\p{M}.'’-]*){0,7}$/u)
      .refine(
        (value) =>
          !/\b(?:or|and|either|except|until|before|after|only|unless|not|never|don't|without|by|then|but|if|aur|ya|mat|nahi|nahin|sirf|tak|lekin)\b/i.test(
            value.replace(/, OR$/, ""),
          ),
      ),
    mode: z.enum(["listed", "removed"]),
  })
  .strict();
export type CityAlert = z.infer<typeof cityAlertInput>;

export function locationLabel(value: string) {
  return value.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
}

export function openingKey(url: string, alert?: CityAlert) {
  return (
    "opening:" +
    url +
    (alert ? ":" + alert.mode + ":" + locationLabel(alert.label) : "")
  );
}

function cityCommand(command: string) {
  const en =
    /^(?:tell|notify|alert) me (?:when|if) (?:this |the )?(?:job|opening) (?:is |becomes )?(no longer )?(?:listed|available) in (.+)$/i.exec(
      command,
    );
  const add =
    /^(.+?) (?:mein|me) (?:ye |yeh |is )?(?:job|opening) (?:available|listed) ho (?:to|toh) (?:mujhe )?(?:batana|bata dena)$/i.exec(
      command,
    );
  const remove =
    /^(.+?) se (?:ye |yeh )?(?:job|opening) hat (?:jaaye|jaye) (?:to|toh) (?:mujhe )?(?:batana|bata dena)$/i.exec(
      command,
    );
  if (!en && !add && !remove) return;
  const parsed = cityAlertInput.safeParse({
    label: en?.[2] ?? add?.[1] ?? remove?.[1],
    mode: en?.[1] || remove ? "removed" : "listed",
  });
  return { hinglish: !en, cityAlert: parsed.success ? parsed.data : null };
}

// Accept a single explicit command in either order. Do not interpret the
// contents of the URL as instructions or silently drop extra conditions.
export function parseJobRequest(text: string):
  | {
      hinglish: boolean;
      job: ReturnType<typeof parseJobLink>;
      // Null means an invalid condition. Never turn it into an unrestricted watch.
      cityAlert?: CityAlert | null;
    }
  | undefined {
  const input = text.trim().replace(/\s+/g, " ");
  const link = /^(https:\/\/\S+) (.+)$/i.exec(input);
  const trailing = link ? null : /^(.+?) (https:\/\/\S+)$/i.exec(input);
  const command = (link?.[2] ?? trailing?.[1] ?? input)
    .replace(/[:.!]$/, "")
    .trim();
  const city = cityCommand(command);
  const url = link?.[1] ?? trailing?.[2] ?? "";
  if (city) return { ...city, job: parseJobLink(url) };
  const hinglish =
    /^(?:is |ye |yeh )?(?:job|opening)(?:(?: ko)? (?:track|monitor|watch) (?:karo|kro)| (?:pe|par) nazar (?:rakho|rakhna))$/i.test(
      command,
    );
  if (
    !hinglish &&
    !/^(?:watch|track|monitor) (?:this |the )?(?:job|opening|job opening)$/i.test(
      command,
    )
  )
    return;
  return { hinglish, job: parseJobLink(url) };
}

export const goalInput = z.object({
  goal: z.string().trim().min(1).max(300),
  kind: z.enum([
    "reminder",
    "reply",
    "subscription",
    "opening",
    "briefing",
    "document",
    "release",
  ]),
  at: z
    .string()
    .datetime({ offset: true })
    .optional()
    .describe("Next reminder or first renewal instant with offset"),
  threadId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,160}$/)
    .optional(),
  repository: githubRepository
    .optional()
    .describe("Public GitHub repository, owner/name"),
  documentId: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{8,180}$/)
    .optional(),
  phrase: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .optional()
    .describe(
      "Stop when this literal phrase is present. Omit to track text changes.",
    ),
  sender: z.string().email().optional(),
  cadence: z
    .enum([
      "daily",
      "weekdays",
      "sunday",
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
    ])
    .optional()
    .describe(
      "Local wall clock reminder recurrence. Requires at. Use instead of everyHours.",
    ),
  everyHours: z.number().int().min(1).max(8760).optional(),
  board: jobBoard.optional(),
  company: companySlug.optional().describe("Job board site slug"),
  jobId: z.union([postingId, uuidPosting]).optional(),
  cents: z
    .number()
    .int()
    .positive()
    .max(100000000)
    .optional()
    .describe("Monthly USD amount in cents"),
  until: z.string().datetime({ offset: true }).optional(),
});
export type Goal = z.infer<typeof goalInput>;

export function localParts(date: Date, timeZone: string) {
  const values = Object.fromEntries(
    localFormatter(timeZone)
      .formatToParts(date)
      .map((p) => [p.type, Number(p.value)]),
  );
  return {
    year: values.year!,
    month: values.month!,
    day: values.day!,
    hour: values.hour!,
    minute: values.minute!,
  };
}
// Convert wall time with a second offset pass for DST boundaries.
export function wallTime(date: Date, timeZone: string) {
  let instant = date;
  for (let i = 0; i < 3; i++) {
    const p = localParts(instant, timeZone);
    const diff =
      date.getTime() - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    if (!diff) break;
    instant = new Date(instant.getTime() + diff);
  }
  return instant;
}
export function renewal(
  year: number,
  month: number,
  anchor: string,
  timeZone: string,
) {
  const p = localParts(new Date(anchor), timeZone);
  const day = Math.min(
    p.day,
    new Date(Date.UTC(year, month + 1, 0)).getUTCDate(),
  );
  return wallTime(
    new Date(Date.UTC(year, month, day, p.hour, p.minute)),
    timeZone,
  );
}
// Keep the exact first instant. For later months use the original local
// day and time, so a short February never changes the March anchor.
export function nextRenewal(anchor: string, timeZone: string, now: Date) {
  const first = new Date(anchor);
  if (first > now) return first;
  const start = localParts(first, timeZone);
  const current = localParts(now, timeZone);
  const sameMonth =
    start.year === current.year && start.month === current.month;
  const at = sameMonth
    ? first
    : renewal(current.year, current.month - 1, anchor, timeZone);
  return at > now ? at : renewal(current.year, current.month, anchor, timeZone);
}

export function tomorrow(timeZone: string, now = new Date()) {
  const p = localParts(now, timeZone);
  return wallTime(
    new Date(Date.UTC(p.year, p.month - 1, p.day + 1, 9)),
    timeZone,
  );
}
