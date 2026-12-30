export type Counts = Record<string, { n: number; ms: number }>;

// Never retain statement text or values. Use a separate process for SQL profiling.
export function countQuery(counts: Counts, query: string, duration: number) {
  const sql = query.replace(/"public"\.|"/g, "").trim();
  const key = sql.includes("pg_advisory_xact_lock")
    ? "lock " + (sql.match(/,(\d{3})\)/)?.[1] ?? "")
    : (sql.match(/^[A-Z]+/)?.[0] ?? "other") +
      " " +
      (sql.match(/\b(?:FROM|INTO|UPDATE)\s+(\w+)/)?.[1] ?? "");
  const bucket = (counts[key] ??= { n: 0, ms: 0 });
  bucket.n++;
  bucket.ms += duration;
}
