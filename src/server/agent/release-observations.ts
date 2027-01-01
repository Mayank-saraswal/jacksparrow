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
      if (typeof value !== "string") continue;
      const m =
        /^([\p{L}\d _-]{1,48}) v(\d{1,6}(?:\.\d{1,6}){1,3}) on (\d{4}-\d{2}-\d{2})$/u.exec(
          value.trim(),
        );
      if (!m) {
        if (/\bv?\d+\.\d+/i.test(value)) return;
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
