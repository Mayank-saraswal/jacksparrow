/** Only fixed server diagnostics. A call with a new message needs review. */
const messages = [
  "Gmail webhook tenant resolution failed",
  "corsair webhook unmatched",
  "corsair webhook processing failed",
  "fireflies: no summary produced",
  "sync: skipping non-feed integration webhook",
  "mem0.search error",
  "mem0.search failed",
  "mem0.add error",
  "mem0.add failed",
  "pagerduty enqueue rejected",
  "pagerduty enqueue failed",
] as const;
type Message = (typeof messages)[number];
export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFields = { status?: number };

function writer(level: LogLevel) {
  return (msg: Message, fields?: LogFields): void => {
    if (!messages.includes(msg)) return;
    try {
      const code = fields?.status;
      const statusClass =
        typeof code === "number" &&
        Number.isInteger(code) &&
        code >= 100 &&
        code < 600
          ? Math.floor(code / 100) + "xx"
          : undefined;
      const line = JSON.stringify({
        level,
        msg,
        statusClass,
        ts: new Date().toISOString(),
      });
      if (level === "error") console.error(line);
      else console.log(line);
    } catch {
      // A broken output stream must not interrupt a job or webhook.
    }
  };
}

export const logger = {
  debug: writer("debug"),
  info: writer("info"),
  warn: writer("warn"),
  error: writer("error"),
};
