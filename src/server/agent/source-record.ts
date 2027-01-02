// Reject duplicate object keys (including escaped spellings). JSON.parse
// alone would silently collapse an earlier conflicting observation.
export function record(input: string) {
  if (input.length > 24000) return;
  try {
    const data: unknown = JSON.parse(input);
    const keys = input.match(/"(?:[^"\\]|\\.)*"\s*:/g)?.length ?? 0;
    let count = 0;
    JSON.stringify(data, function (this: unknown, key, value: unknown) {
      if (!Array.isArray(this)) count++;
      return value;
    });
    if (count - 1 !== keys) return;
    return data;
  } catch {
    return;
  }
}
