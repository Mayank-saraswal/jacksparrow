import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { parseJobLink, type Goal } from "@/lib/goal";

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

function compare<K extends string>(
  expected: Target,
  names: readonly K[],
  fields: Record<K, unknown>,
) {
  const previous = expected.baseline?.replace(/^missing:/, "").split(".");
  const changed: string[] = [];
  const baseline = names
    .map((label, index) => {
      const digest = createHash("sha256")
        .update(JSON.stringify(fields[label] ?? null))
        .digest("hex");
      if (previous && previous[index] !== digest) changed.push(label);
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

function comparePosting<K extends string>(
  expected: Target,
  item: { id: string | number },
  saved: unknown,
  names: readonly K[],
  fields: Record<K, unknown>,
) {
  if (String(item.id) !== expected.jobId) throw Error("Wrong opening");
  const hash = createHash("sha256").update(JSON.stringify(item)).digest("hex");
  // Older workers may still update the whole digest. Only compare individual
  // fields when the snapshot belongs to that same posting revision.
  const prefix = "v1:" + expected.baseline + ":";
  const prior =
    typeof saved === "string" && saved.startsWith(prefix)
      ? saved.slice(prefix.length).split(".")
      : undefined;
  const valid =
    prior?.length === names.length &&
    prior.every((d) => /^[0-9a-f]{64}$/.test(d));
  const detail = compare(
    {
      ...expected,
      goal: "Job · " + expected.goal,
      baseline: valid ? prior.join(".") : undefined,
    },
    names,
    fields,
  );
  const changed = expected.baseline && expected.baseline !== hash;
  return {
    closed: false,
    baseline: hash,
    jobFields: "v1:" + hash + ":" + detail.baseline,
    message: !changed
      ? null
      : valid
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
  return comparePosting(expected, job, saved, leverFields, {
    title: job.text,
    location: job.categories.location,
    "employment type": job.categories.commitment,
    team: job.categories.team,
    description: job.descriptionPlain,
    "additional details": job.lists,
    "salary range": job.salaryRange,
    workplace: job.workplaceType,
  });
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
