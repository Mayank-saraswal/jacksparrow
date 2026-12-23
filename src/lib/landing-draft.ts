// Single-use and tab-local. Drafts stay out of URLs, referrers and auth logs.
const key = "hedwigs:landing-draft";
const ttl = 15 * 60 * 1000;
export function stashLandingDraft(text: string) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ text, at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}
export function takeLandingDraft() {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    sessionStorage.removeItem(key);
    const data = JSON.parse(raw) as { text?: unknown; at?: unknown };
    const now = Date.now();
    if (
      typeof data?.text === "string" &&
      data.text.length <= 16000 &&
      typeof data.at === "number" &&
      data.at <= now &&
      now - data.at < ttl
    )
      return data.text;
  } catch {
    return;
  }
}
