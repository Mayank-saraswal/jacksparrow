// Show the original Activity text even if a recurring task was renamed.
// Keep the label on a single line and inert in the Markdown chat renderer.
export function activityLabel(message: string) {
  const chars = Array.from(
    message
      .replace(/[\u202a-\u202e\u2066-\u2069]/g, "")
      .replace(/\x60/g, "’")
      .replace(/\s+/g, " ")
      .trim(),
  );
  return (
    "`" + chars.slice(0, 140).join("") + (chars.length > 140 ? "…" : "") + "`"
  );
}
