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
  return clean;
}
