import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  cityAlertInput,
  locationLabel,
  parseJobLink,
  type CityAlert,
  type Goal,
} from "@/lib/goal";

export const jobBoardNames: Record<NonNullable<Goal["board"]>, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  "lever-eu": "Lever EU",
  ashby: "Ashby",
  smartrecruiters: "SmartRecruiters",
};

const short = z.string().trim().max(300);
const section = z.object({ text: z.string().max(500000) }).nullish();
const posting = z.object({
  id: z.string(),
  company: z.object({ identifier: short }),
  postingUrl: z.string().max(2048),
  name: short.min(1),
  location: z.object({
    city: short.nullish(),
    region: short.nullish(),
    country: short.nullish(),
    remote: z.boolean().nullish(),
  }),
  typeOfEmployment: z.object({ id: short }).nullish(),
  jobAd: z
    .object({
      sections: z.object({
        jobDescription: section,
        qualifications: section,
        additionalInformation: section,
      }),
    })
    .optional(),
});

// Compare only fields useful to an applicant. Keep provider text, tracking
// links and recruiter metadata out of the saved scope and user notifications.
type Target = {
  company: string;
  jobId: string;
  link: string;
  goal: string;
  baseline?: string;
};

// These positions also define the stored digest order. Preserve them when
// reading older watches, including the first check after an Ashby omission.
const smartFields = [
  "title",
  "location",
  "employment type",
  "description",
  "qualifications",
  "additional details",
] as const;
const ashbyFields = [
  "title",
  "location",
  "workplace",
  "employment type",
  "description",
] as const;
const greenhouseFields = ["title", "location", "description"] as const;
const leverFields = [
  "title",
  "location",
  "employment type",
  "team",
  "description",
  "additional details",
  "salary range",
  "workplace",
] as const;
type Board = NonNullable<Goal["board"]>;
const byBoard = {
  ashby: ashbyFields,
  smartrecruiters: smartFields,
  greenhouse: greenhouseFields,
  lever: leverFields,
  "lever-eu": leverFields,
} satisfies Record<Board, readonly string[]>;

const marker = " · Updated ";
const footer = (link: string) => ".\n\n[View opening](" + link + ")";

// Labels before the final marker are user editable and may imitate an alert.
// Return only names from the worker's list, never substrings from the message.
export function changedJobFields(
  provider: Board,
  message: string,
  link: string,
) {
  const end = footer(link);
  const start = message.lastIndexOf(marker);
  if (start <= 0 || !message.endsWith(end)) return;
  const saved = message.slice(start + marker.length, -end.length);
  const names: readonly string[] = byBoard[provider];
  const fields = saved.split(", ");
  const verified = names.filter((name) => fields.includes(name));
  if (verified.length && verified.join(", ") === saved) return verified;
}

export function smartRecruitersUpdate(data: unknown, expected: Target) {
  const job = posting.parse(data);
  const target = parseJobLink(job.postingUrl);
  if (
    job.id !== expected.jobId ||
    job.company.identifier !== expected.company ||
    target?.board !== "smartrecruiters" ||
    target.company !== expected.company ||
    target.jobId !== expected.jobId
  )
    throw Error("Posting mismatch");

  const sections = job.jobAd?.sections;
  return compare(expected, smartFields, {
    title: job.name,
    location: job.location,
    "employment type": job.typeOfEmployment?.id,
    description: sections?.jobDescription?.text,
    qualifications: sections?.qualifications?.text,
    "additional details": sections?.additionalInformation?.text,
  });
}

function fingerprint(value: unknown) {
  return createHash("sha256")
    .update(JSON.stringify(value ?? null))
    .digest("hex");
}

function compare<K extends string>(
  expected: Target,
  names: readonly K[],
  fields: Record<K, unknown>,
  alsoChanged?: "location",
) {
  const previous = expected.baseline?.replace(/^missing:/, "").split(".");
  const changed: string[] = [];
  const baseline = names
    .map((label, index) => {
      const digest = fingerprint(fields[label]);
      if (previous && (previous[index] !== digest || label === alsoChanged))
        changed.push(label);
      return digest;
    })
    .join(".");
  return {
    closed: false,
    baseline,
    message: changed.length
      ? expected.goal + marker + changed.join(", ") + footer(expected.link)
      : null,
  };
}

const board = z.object({
  jobs: z
    .array(
      z.looseObject({
        jobUrl: z.string().max(2048),
        isListed: z.boolean(),
        id: z.string().optional(),
      }),
    )
    .min(1)
    .max(5000),
});
const listedJob = z.object({
  title: short.min(1),
  location: short,
  workplaceType: short.nullish(),
  employmentType: short.nullish(),
  descriptionPlain: z.string().max(500000).nullish(),
  secondaryLocations: z
    .array(z.object({ location: short }))
    .max(250)
    .optional(),
});

// Ashby publishes a board, not an individual job endpoint. Never infer
// closure from a failed request, an empty board or an ambiguous response.
export function ashbyUpdate(data: unknown, expected: Target) {
  const { jobs } = board.parse(data);
  const matches = jobs.filter((row) => {
    const target = parseJobLink(row.jobUrl);
    if (
      target?.board !== "ashby" ||
      target.company !== expected.company ||
      (row.id !== undefined && row.id.toLowerCase() !== target.jobId)
    )
      throw Error("Wrong board");
    return target.jobId === expected.jobId;
  });
  if (matches.length > 1) throw Error("Ambiguous opening");
  const row = matches[0];
  if (!row?.isListed) {
    if (!expected.baseline) throw Error("No listed opening");
    const closed = expected.baseline.startsWith("missing:");
    return {
      closed,
      baseline: closed ? expected.baseline : "missing:" + expected.baseline,
      message: closed
        ? "This opening is no longer listed. " + expected.link
        : null,
    };
  }
  const job = listedJob.parse(row);
  return compare(expected, ashbyFields, {
    title: job.title,
    location: [
      job.location,
      ...(job.secondaryLocations ?? []).map((x) => x.location).sort(),
    ],
    workplace: job.workplaceType,
    "employment type": job.employmentType,
    description: job.descriptionPlain,
  });
}

// Keep schema order and optional fields identical to the original worker.
// The legacy digest is computed on this validated object, never raw JSON.
const greenhouse = z.object({
  id: z.number(),
  title: z.string().max(300),
  location: z.object({ name: z.string().max(300) }),
  content: z.string().max(500000).optional(),
});
const lever = z.object({
  id: z.string().uuid(),
  text: z.string().max(300),
  categories: z.object({
    location: z.string().max(300).optional(),
    commitment: z.string().max(300).optional(),
    team: z.string().max(300).optional(),
    allLocations: z.unknown().optional(),
  }),
  descriptionPlain: z.string().max(500000).optional(),
  lists: z
    .array(z.object({ text: z.string(), content: z.string() }))
    .max(60)
    .optional(),
  salaryRange: z
    .object({
      currency: z.string(),
      interval: z.string(),
      min: z.number(),
      max: z.number(),
    })
    .nullish(),
  workplaceType: z.string().optional(),
});

// Lever repeats the primary location in allLocations. Validate the optional
// list separately so old whole-posting digests keep their original meaning.
function leverLocations(list: unknown, primary?: string) {
  if (!primary || !Array.isArray(list) || list.length > 250) return;
  const places = new Set<string>();
  for (const value of list) {
    if (typeof value !== "string" || value.length > 300 || !value.trim())
      return;
    places.add(value.trim().normalize("NFC"));
  }
  if (!places.has(primary.trim().normalize("NFC"))) return;
  return [...places].sort();
}

export function cityReceipt(alert: CityAlert, link: string) {
  return (
    (alert.mode === "listed" ? "Listed in " : "No longer listed in ") +
    alert.label +
    footer(link)
  );
}

// Only suggest a qualification of the exact requested city. Never interpret
// a neighborhood, substring, job description or region code as a city alias.
// Build a bounded local vocabulary only if a posting has a named qualifier.
// A two-letter label stays literal (e.g. CA could have different meanings).
let regionNames: Set<string> | undefined;
function knownRegion(suffix: string) {
  if (/^[A-Z]{2}$/.test(suffix)) return true;
  if (!regionNames) {
    const names = new Intl.DisplayNames("en", {
      type: "region",
      fallback: "none",
    });
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    regionNames = new Set<string>();
    for (const a of letters)
      for (const b of letters) {
        const code = a + b;
        const name = names.of(code);
        if (name && code !== "ZZ") regionNames.add(name);
      }
  }
  return regionNames.has(suffix);
}

export function qualifiedCity(alert: CityAlert, suffix: string) {
  if (alert.label.includes(",") || !knownRegion(suffix)) return;
  const result = cityAlertInput.safeParse({
    mode: alert.mode,
    label: alert.label + ", " + suffix,
  });
  if (result.success) return result.data;
}

function cityChoices(alert: CityAlert, places: string[]) {
  const target = locationLabel(alert.label);
  if (target.includes(",")) return [];
  const choices = new Set<string>();
  for (const place of places) {
    const [name, suffix, extra] = place.split(", ");
    if (
      !name ||
      !suffix ||
      extra !== undefined ||
      locationLabel(name) !== target
    )
      continue;
    if (qualifiedCity(alert, suffix)) choices.add(suffix);
  }
  return [...choices].sort().slice(0, 3);
}

// A primary match alone is positive evidence. Absence requires a complete
// list and a previous positive observation on this same watch.
export function checkCity(data: unknown, expected: Target, alert: CityAlert) {
  const job = lever.parse(data);
  if (job.id !== expected.jobId) throw Error("Wrong opening");
  const { location, allLocations } = job.categories;
  const places = leverLocations(allLocations, location);
  const target = locationLabel(alert.label);
  const present =
    locationLabel(location ?? "") === target ||
    places?.some((value) => locationLabel(value) === target) === true;
  const seen = expected.baseline === "city:seen";
  const matched =
    alert.mode === "listed" ? present : seen && !!places && !present;
  return {
    baseline: seen || present ? "city:seen" : "city:waiting",
    choices: !seen && !present && places ? cityChoices(alert, places) : [],
    closed: matched,
    message: matched ? cityReceipt(alert, expected.link) : null,
  };
}

function postingSnapshot(
  saved: unknown,
  baseline: string | undefined,
  names: readonly string[],
) {
  if (!baseline || typeof saved !== "string") return;
  const parts = saved.split(":");
  const [version, hash, fields, locations] = parts;
  const digest = /^[0-9a-f]{64}$/;
  if (hash !== baseline || !digest.test(hash) || !fields) return;
  if (version === "v2") {
    if (
      names !== leverFields ||
      parts.length !== 4 ||
      !locations ||
      !digest.test(locations)
    )
      return;
  } else if (version !== "v1" || parts.length !== 3) return;
  const values = fields.split(".");
  if (values.length !== names.length || !values.every((d) => digest.test(d)))
    return;
  return { fields, values, locations };
}

function comparePosting<K extends string>(
  expected: Target,
  item: z.infer<typeof greenhouse> | z.infer<typeof lever>,
  saved: unknown,
  names: readonly K[],
  fields: Record<K, unknown>,
  locations?: string,
) {
  if (String(item.id) !== expected.jobId) throw Error("Wrong opening");
  const hash = fingerprint(item);
  // Older workers may still update the whole digest. Only compare individual
  // fields when the snapshot belongs to that same posting revision.
  const prior = postingSnapshot(saved, expected.baseline, names);
  const locationsChanged =
    locations !== undefined &&
    prior?.locations !== undefined &&
    locations !== prior.locations;
  const detail = compare(
    {
      ...expected,
      goal: "Job · " + expected.goal,
      baseline: prior?.fields,
    },
    names,
    fields,
    locationsChanged ? "location" : undefined,
  );
  // Missing or incomplete data is not a removal. A new primary resets the
  // comparison if the provider did not supply a corresponding complete set.
  let nextLocations = locations;
  if (!nextLocations && prior?.locations) {
    const index = names.findIndex((name) => name === "location");
    if (prior.values[index] === detail.baseline.split(".")[index])
      nextLocations = prior.locations;
  }
  const changed =
    locationsChanged || (expected.baseline && expected.baseline !== hash);
  return {
    closed: false,
    baseline: hash,
    jobFields: nextLocations
      ? ["v2", hash, detail.baseline, nextLocations].join(":")
      : ["v1", hash, detail.baseline].join(":"),
    message: !changed
      ? null
      : prior
        ? detail.message
        : "Opening updated · " +
          expected.goal +
          "\n\n[View opening](" +
          expected.link +
          ")",
  };
}

export function postingUpdate(
  provider: "greenhouse" | "lever" | "lever-eu",
  data: unknown,
  expected: Target,
  saved?: unknown,
) {
  if (provider === "greenhouse") {
    const job = greenhouse.parse(data);
    return comparePosting(expected, job, saved, greenhouseFields, {
      title: job.title,
      location: job.location.name,
      description: job.content,
    });
  }
  const job = lever.parse(data);
  const { allLocations, ...categories } = job.categories;
  const places = leverLocations(allLocations, categories.location);
  return comparePosting(
    expected,
    { ...job, categories },
    saved,
    leverFields,
    {
      title: job.text,
      location: categories.location,
      "employment type": categories.commitment,
      team: categories.team,
      description: job.descriptionPlain,
      "additional details": job.lists,
      "salary range": job.salaryRange,
      workplace: job.workplaceType,
    },
    places && fingerprint(places),
  );
}

// Enforce the cap on decoded bytes even if the server omits Content-Length.
export async function readPosting(response: Response): Promise<unknown> {
  const limit = 12 * 1024 * 1024;
  const reader = response.body?.getReader();
  if (!reader) throw Error("Empty response");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0,
    body = "";
  try {
    if (Number(response.headers.get("content-length")) > limit)
      throw Error("Posting response too large");
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw Error("Posting response too large");
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode()) as unknown;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
