// Web renders Markdown and Expo linkifies plain URLs. Treat provider names
// as labels only. Hide unsafe labels entirely instead of joining fragments.
export function label(value: string, hi: boolean) {
  if (!value.trim()) return hi ? "Bina title" : "Untitled";
  // Underscores inside words cannot open or close Markdown emphasis.
  if (
    !/^[\p{L}\p{M}\p{N}\p{Extended_Pictographic}\p{Emoji_Modifier} .,'()–_&!+%-]+$/u.test(
      value,
    ) ||
    /www\.|(?<![\p{L}\p{M}\p{N}])_|_(?![\p{L}\p{M}\p{N}])/iu.test(value)
  )
    return hi ? "Naam chhupaya gaya" : "Name hidden";
  const chars = Array.from(value.trim());
  return (
    "“" + chars.slice(0, 80).join("") + (chars.length > 80 ? "…" : "") + "”"
  );
}
