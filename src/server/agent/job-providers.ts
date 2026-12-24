import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { parseJobLink } from "@/lib/goal";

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
  const fields = {
    title: job.name,
    location: job.location,
    "employment type": job.typeOfEmployment?.id,
    description: sections?.jobDescription?.text,
    qualifications: sections?.qualifications?.text,
    "additional details": sections?.additionalInformation?.text,
  };
  return compare(expected, fields);
}

function compare(expected: Target, fields: Record<string, unknown>) {
  const previous = expected.baseline?.replace(/^missing:/, "").split(".");
  const changed: string[] = [];
  const baseline = Object.entries(fields)
    .map(([label, value], index) => {
      const digest = createHash("sha256")
        .update(JSON.stringify(value ?? null))
        .digest("hex");
      if (previous && previous[index] !== digest) changed.push(label);
      return digest;
    })
    .join(".");
  return {
    closed: false,
    baseline,
    message: changed.length
      ? expected.goal +
        " · Updated " +
        changed.join(", ") +
        ".\n\n[View opening](" +
        expected.link +
        ")"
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
  return compare(expected, {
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
