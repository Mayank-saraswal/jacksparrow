import { z } from "zod";

// File discovery and reading must share one turn-local set of file IDs.
// Additional sources share the third stage so total work remains bounded.
export function reportGroups(sources: string[]) {
  const groups: string[][] = [];
  const files: string[] = [];
  for (const source of sources) {
    if (
      ["googledrive", "googledocs", "googlesheets", "googleslides"].includes(
        source,
      )
    ) {
      if (!files.length) groups.push(files);
      files.push(source);
    } else groups.push([source]);
  }
  return groups.length > 3
    ? [groups[0]!, groups[1]!, groups.slice(2).flat()]
    : groups;
}
export const reportNotes = z
  .array(
    z.object({
      sources: z.array(z.string()).max(12),
      summary: z.string().min(1).max(3600),
      links: z.array(z.string().max(320)).max(12),
    }),
  )
  .max(3);
export type ReportNotes = z.infer<typeof reportNotes>;

export function clearReportNotes(scope: unknown) {
  const clean = { ...(scope as Record<string, string>) };
  delete clean.notes;
  delete clean.plan;
  return clean;
}

// Only the server compiles this bounded DAG. Source readers are independent,
// synthesis depends on every receipt. A retry keeps the same logical step.
export function compilePlan(sources: string[], revision = 1) {
  const groups = reportGroups(sources);
  const readers = (groups.length ? groups : [[]]).map((scope, index) => ({
    id: index + 1,
    role: scope.length ? "reader" : "analysis",
    scope,
    dependsOn: [] as number[],
    seconds: 65,
    maxOutputTokens: 3600,
  }));
  if (readers.length > 1)
    readers.push({
      id: readers.length + 1,
      role: "synthesis",
      scope: [],
      dependsOn: readers.map((r) => r.id),
      seconds: 65,
      maxOutputTokens: 3600,
    });
  return { revision, steps: readers };
}
export function workerStep(scope: unknown) {
  const input = z
    .object({
      sources: z.array(z.string()).default([]),
      notes: reportNotes.default([]),
      plan: z.unknown().optional(),
      progress: z.number().default(0),
    })
    .parse(scope);
  const expected = compilePlan(input.sources);
  if (input.plan !== undefined) {
    const spec = z
      .object({
        revision: z.number().int().positive(),
        steps: z.array(
          z.object({
            id: z.number(),
            role: z.string(),
            scope: z.array(z.string()),
            dependsOn: z.array(z.number()),
            seconds: z.number(),
            maxOutputTokens: z.number(),
          }),
        ),
      })
      .parse(input.plan);
    if (JSON.stringify(spec.steps) !== JSON.stringify(expected.steps))
      throw Error("Invalid worker plan");
    expected.revision = spec.revision;
  }
  const step = expected.steps[input.notes.length];
  if (
    !step ||
    input.progress !== input.notes.length ||
    input.notes.some(
      (n, i) => n.sources.join() !== expected.steps[i]?.scope.join(),
    ) ||
    step.dependsOn.some((id) => !input.notes[id - 1])
  )
    throw Error("Missing dependency");
  return { ...step, revision: expected.revision };
}
