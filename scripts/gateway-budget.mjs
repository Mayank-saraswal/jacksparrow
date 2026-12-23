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
  if (!Number.isFinite(spend)) throw Error("unknown");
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
  const reset = Date.parse(info.budget_reset_at);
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
