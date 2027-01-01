import "server-only";
import { inboxInsights } from "@/inngest/jobs/insight";
import { accountKey } from "./binding";
export const mailPrefix = "Priority email · ";
export const priorityRequest =
  /^(?:summarize my priority emails|show my important emails|meri important emails dikhao)[.!]?$/i;
// Render short inert excerpts. Only the server builds links.
function excerpt(value: string) {
  return value
    .replace(/[\p{C}]/gu, " ")
    .replace(/https?:/gi, "")
    .replace(/[^\p{L}\p{M}\p{N} ,!?@-]/gu, " ")
    .replace(/ +/g, " ")
    .trim()
    .slice(0, 140);
}
export async function priorityMail(userId: string) {
  try {
    const before = await accountKey(userId, "gmail");
    const rows = await inboxInsights(userId, { limit: 3 });
    if ((await accountKey(userId, "gmail")) !== before) throw Error("Changed");
    if (!rows.length)
      return (
        mailPrefix +
        "No matching synced unread priorities in the last 14 days. Check Gmail for newer messages."
      );
    return (
      mailPrefix +
      "synced unread · last 14 days\n\n" +
      rows
        .map((r) =>
          [
            r.label +
              " · " +
              excerpt(r.sender) +
              " — " +
              (excerpt(r.title) || "Untitled"),
            r.reason ? "Priority reason · " + excerpt(r.reason) : "",
            "[Open Gmail](https://mail.google.com/mail/#inbox/" +
              encodeURIComponent(r.threadId).replaceAll(")", "%29") +
              ")",
          ]
            .filter(Boolean)
            .join("\n\n"),
        )
        .join("\n\n")
    );
  } catch {
    return (
      mailPrefix +
      "I couldn’t verify Gmail access. Check Connectors and try again."
    );
  }
}
