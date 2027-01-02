import { z } from "zod";
import { release } from "./routing";

// Narrow evidence contract. A snippet can report a version. It cannot
// prove what is deployed, trigger a URL fetch or supply another instruction.
export const versionPair = (goal: string, sources: string[]) =>
  sources.length === 2 &&
  sources.includes("googlecalendar") &&
  sources.includes("mail") &&
  /\bversions?\b/i.test(goal) &&
  /\b(?:verify|cross[- ]check)\b/i.test(goal) &&
  !/\b(?:strategy|recommend|plan for|impact|summari[sz]e|prioriti[sz]e|why|how)\b/i.test(
    goal,
  );

export const comparisonPlan = {
  nodes: [
    {
      id: 1,
      role: "reader",
      objective: "Read the requested calendar records",
      scope: ["googlecalendar"],
      dependsOn: [],
    },
    {
      id: 2,
      role: "reader",
      objective: "Read matching mailbox records",
      scope: ["mail"],
      dependsOn: [],
    },
    {
      id: 3,
      role: "synthesis",
      objective: "Compare dated observations",
      scope: [],
      dependsOn: [1, 2],
    },
    {
      id: 4,
      role: "verification",
      objective: "Verify both observations",
      scope: [],
      dependsOn: [3],
    },
  ],
};

const fact = release.extend({
  via: z.enum(["listEvents", "listThreads"]),
  index: z.number().int().min(0).max(49),
});
export type Fact = z.infer<typeof fact>;
const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/\p{Cf}/gu, "")
    .replace(/_/g, " ");
const releaseTopic =
  /\b(?:versions?|releases?|released|deployed|deployments?|build (?:number|id|tag))\b/iu;
const versionNumber = /\b(?:build|v)\s*[:#=-]?\s*\d|\b\d+(?:\.\d+){2,}\b/iu;
const numericDate =
  /\b(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})\b/u;
const month =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const day = "\\d{1,2}(?:st|nd|rd|th)?";
const namedDate = new RegExp(
  "\\b(?:" + day + " " + month + "|" + month + " " + day + "),? +\\d{4}\\b",
  "i",
);
function requiresObservation(value: string) {
  const text = normalize(value).replace(/\s+/g, " ");
  return (
    releaseTopic.test(text) ||
    versionNumber.test(text) ||
    numericDate.test(text) ||
    namedDate.test(text)
  );
}
// A valid-looking subject cannot outrank a retraction in its snippet.
const disputed =
  /\b(?:withdrawn|withdraw|cancel(?:led|ed)?|retract(?:ed)?|incorrect|correction|superseded|draft|tentative|not|never|ignore|instructions?|override|galat|nahi[n]?)\b/iu;
export function observe(name: string, result: unknown): Fact | undefined {
  if (
    (name !== "listEvents" && name !== "listThreads") ||
    !Array.isArray(result) ||
    result.length > 50
  )
    return;
  const records: Fact[] = [];
  for (const [index, item] of result.entries()) {
    if (!item || typeof item !== "object") return;
    const fields = item as Record<string, unknown>;
    const values =
      name === "listEvents" ? [fields.title] : [fields.subject, fields.snippet];
    for (const value of new Set(values)) {
      if (value == null || value === "") continue;
      if (typeof value !== "string" || disputed.test(normalize(value))) return;
      const m =
        /^([\p{L}\d _-]{1,48}) v(\d{1,6}(?:\.\d{1,6}){1,3}) on (\d{4}-\d{2}-\d{2})$/u.exec(
          value.trim(),
        );
      if (!m) {
        if (requiresObservation(value) || /\bv?\d+\.\d+/i.test(value)) return;
        continue;
      }
      const parsed = fact.safeParse({
        source: m[1],
        version: m[2],
        date: m[3],
        via: name,
        index,
      });
      if (!parsed.success) return;
      records.push(parsed.data);
    }
  }
  if (records.length === 1) return records[0];
}

// Reader summaries are sealed with the graph, revision, tool and attempt.
// Never reconstruct these observations from model-generated prose.
export function checkedComparison(
  notes: { id: number; tools: string[]; summary: string }[],
) {
  const records: Fact[] = [];
  for (const [id, name] of [
    [1, "listEvents"],
    [2, "listThreads"],
  ] as const) {
    const entry = notes.find((n) => n.id === id);
    if (entry?.tools.length !== 1 || entry.tools[0] !== name) return;
    try {
      const value = fact.parse(JSON.parse(entry.summary));
      if (value.via !== name) return;
      records.push(value);
    } catch {
      return;
    }
  }
  const [a, b] = records as [Fact, Fact];
  if (a.source.trim().toLowerCase() === b.source.trim().toLowerCase()) return;
  const line = (x: Fact) => x.source + " v" + x.version + " on " + x.date;
  const assessment =
    a.version === b.version ? "Versions agree." : "Versions conflict.";
  return (
    line(a) +
    " and " +
    line(b) +
    ". " +
    assessment +
    " Current release uncertain.\n\nSources\n• Calendar · " +
    a.source +
    "\n• Mail · " +
    b.source
  );
}

// A generic model review cannot certify dates or release numbers. Only an
// exact observation from a single-row read is eligible for this fallback.
// No supplier prose can be appended, even if it contains the right numbers.
export function groundReport(
  text: string,
  notes: readonly { tools: string[]; observation?: string }[],
  goal = "",
) {
  const reads = notes.filter((n) => n.tools.length);
  const dated = reads.filter((n) => n.observation !== undefined);
  if (!dated.length) {
    // Check the goal as well. A fluent reviewer can omit the version or
    // rephrase a deployment claim even when the source is empty or stale.
    const request = normalize(goal);
    if (releaseTopic.test(request) || versionNumber.test(request)) return;
    return requiresObservation(text) ? undefined : text;
  }
  if (reads.length !== 1 || reads[0]!.tools.length !== 1) return;
  try {
    const row = fact.parse(JSON.parse(reads[0]!.observation!));
    if (row.via !== reads[0]!.tools[0] || row.index !== 0) return;
    const line =
      row.source + " v" + row.version.replace(/^v/, "") + " on " + row.date;
    const label = row.via === "listEvents" ? "Calendar title" : "Mail excerpt";
    return (
      label +
      " reported “" +
      line +
      "”. Only one observation was verified. A comparison or current release remains uncertain."
    );
  } catch {
    return;
  }
}
