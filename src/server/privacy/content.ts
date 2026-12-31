// Never serialize connector configuration. Reject common pasted credentials
// and untrusted tool payloads before they enter a model or an export.
export function sensitive(text: string) {
  return /(?:-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:authorization|cookie|password|api[-_ ]?key|access[-_ ]?token|refresh[-_ ]?token|client[-_ ]?secret|private[-_ ]?key|secret[-_ ]?key|credentials?)["']?\s*(?:[:=]|\bis\s+\S{6,})|\bBearer\s+[\w.+/=-]{6,}|\b(?:sk-(?:proj-)?|gh[pousr]_|github_pat_|xox[baprs]-|sk_live_|AKIA|AIza|ya29\.|eyJ)[\w./+=-]{12,}|\w+:\/\/[^\s/:@]+:[^\s/@]+@)/iu.test(
    text.normalize("NFKC").replace(/\p{Cf}/gu, ""),
  );
}
export const modelText = (text: string) =>
  sensitive(text) ? "[credential omitted]" : text;
