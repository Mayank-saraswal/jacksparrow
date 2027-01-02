// Operator-only. Never print a key, the raw key/info response, or server errors.
const key = process.env.LITELLM_API_KEY?.trim();
try {
  if (!key) throw Error("missing");
  const response = await fetch("https://llm.corsair.dev/v1/key/info", {
    headers: { Authorization: "Bearer " + key },
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
  });
  if (!response.ok) throw Error("unavailable");
  const { info } = await response.json();
  const { max_budget: limit, spend } = info;
  if (!Number.isFinite(spend) || spend < 0) throw Error("unknown");
  /** @param {number} value */
  const usd = (value) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(value);
  console.log("Used", usd(spend));
  if (Number.isFinite(limit)) {
    console.log("Limit", usd(limit));
    console.log("Remaining", usd(Math.max(0, limit - spend)));
  } else console.log("Budget limit unavailable");
  console.log(
    "Duration",
    ["monthly", "1mo"].includes(info.budget_duration)
      ? "calendar candidate"
      : "unverified",
  );
  console.log(
    "Key status",
    info.blocked === false ? "unblocked" : "unverified or blocked",
  );
  console.log(
    "Restricted model count",
    Array.isArray(info.models) &&
      info.models.length &&
      info.models.every(
        /** @param {unknown} v */
        (v) => typeof v === "string" && /^[a-zA-Z0-9._-]{1,96}$/.test(v),
      )
      ? info.models.length
      : "unverified",
  );
  console.log(
    "Provider hard enforcement and rates require independent review.",
  );
  const reset =
    typeof info.budget_reset_at === "string" &&
    /(?:Z|[+-]\d\d:\d\d)$/.test(info.budget_reset_at)
      ? Date.parse(info.budget_reset_at)
      : NaN;
  console.log(
    "Reset",
    Number.isFinite(reset) ? new Date(reset).toISOString() : "unspecified",
  );
} catch {
  console.error(
    key
      ? "Could not read the gateway budget. Check availability and key permissions."
      : "Set the server-only LITELLM_API_KEY before checking the budget.",
  );
  process.exitCode = 1;
}
