export const conversations = [
  ["yes, send it", "executed"],
  ["haan bhej do", "executed"],
  ["no, cancel", "rejected"],
  ["mat bhejo", "rejected"],
  ["yes", "pending"],
  ["haan", "pending"],
  ["yes, send it but change the address", "pending"],
  ["he said ‘haan bhej do’", "pending"],
  ["> yes, send it", "pending"],
  ["yes, send it?", "pending"],
] as const;
export function percentiles(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p: number) =>
    Math.round(sorted[Math.ceil(sorted.length * p) - 1]!);
  return { p50: at(0.5), p95: at(0.95) };
}
