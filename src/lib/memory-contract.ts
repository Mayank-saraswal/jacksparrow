export const kinds = [
  "fact",
  "preference",
  "project",
  "interest",
  "decision",
  "episode",
  "procedure",
] as const;
export type MemoryEdit = {
  id?: string;
  version?: number;
  text: string;
  kind: (typeof kinds)[number];
  semantic: boolean;
  candidate: boolean;
  days?: number;
  audience?: "personal" | "shared" | "workspace";
};
export type MemoryRow = {
  id: string;
  text: string;
  kind: string;
  source: string;
  sourceAt: Date;
  version: number;
  audience: string;
  available: boolean;
  semantic: boolean;
  status: string;
  roomName: string | null;
  expiresAt: Date | null;
  validFrom?: string | null;
  validUntil?: string | null;
  job: string;
};
export const scopeName = (r: MemoryRow) =>
  (
    ({
      personal: "Hedwigs & linked chats",
      shared: "All private Bots & linked chats",
      workspace: "Just you in this workspace",
      thread: "One chat",
      bot: "Private Bot",
      group: "Group",
    }) as Record<string, string>
  )[r.audience] ?? "Calendar";
export const describeMemory = (r: MemoryRow) =>
  [
    scopeName(r),
    r.roomName,
    r.kind,
    r.source.split("/")[0],
    r.sourceAt.toLocaleDateString(),
    r.validFrom ? "Effective " + r.validFrom : "",
    r.validUntil ? "Replaced on " + r.validUntil : "",
    r.version ? "v" + r.version : "",
    r.status === "candidate" ? "Needs confirmation" : "",
    !r.available
      ? "Inactive"
      : r.expiresAt
        ? "Until " + r.expiresAt.toLocaleDateString()
        : "",
    r.semantic
      ? r.job === "done"
        ? "Semantic search"
        : r.job === "failed"
          ? "Keyword search only"
          : "Index pending"
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
export const draftMemory = (row?: MemoryRow): MemoryEdit => ({
  id: row?.id,
  version: row?.version,
  text: row?.text ?? "",
  kind: kinds.find((k) => k === row?.kind) ?? "fact",
  semantic: row?.semantic ?? false,
  candidate: row?.status === "candidate",
});
export const memoryHelp =
  "Say “Remember that…” in a Bot or group to save there. In Hedwigs, “Remember in this chat: …” keeps a note in one thread. For a dated decision, say “Remember that as of 2025-01-01, Project Maple is green”. Ask “What was Project Maple on 2025-02-01?” or say “skip memory” to ask without recall.";
export const semanticHelp =
  "Semantic search sends this note and future eligible queries to the configured embedding provider. Keyword search works locally.";
export const forgetHelp =
  "Forget removes the local note and its index. Original chats and separate Mem0 records remain.";
export const workflowHelp =
  "Use three parts separated by |. For example, “Weekly figures | Group by project | Verify totals”. Procedures never start work or grant permission.";
export function procedureParts(text: string) {
  const pieces = text.split("|").map((p) => p.trim());
  if (pieces.length !== 3 || pieces.some((p) => p.length < 3)) return;
  return { inputs: pieces[0]!, steps: pieces[1]!, verification: pieces[2]! };
}
