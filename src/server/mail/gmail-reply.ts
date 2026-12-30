import "server-only";
import { z } from "zod";
import type { GmailPayload } from "@/server/gmail";
import { Prisma } from "../../../generated/prisma";

const address = z.email().max(254);

export function isIncomingGmail(sender: string, at: Date, labels: string[]) {
  return (
    address.safeParse(sender).success &&
    Number.isFinite(at.getTime()) &&
    at.getTime() <= Date.now() + 60_000 &&
    Array.isArray(labels) &&
    labels.includes("INBOX") &&
    !["SENT", "DRAFT", "SPAM", "TRASH"].some((label) => labels.includes(label))
  );
}

// RFC 3834 §5. Missing Auto-Submitted is normal. Only the "no" keyword
// (possibly with parameters) permits a match when the field is present.
// An absent field does not establish human authorship.
const manualKeyword = "^[ \\t]*no[ \\t]*(;|$)";
const manual = new RegExp(manualKeyword, "i");

// RFC 6047 §2.4 and RFC 5546 §3.2.3. Match the actual MIME parameter,
// skipping quoted values that might themselves contain ";method=".
// Keep these expressions compatible with PostgreSQL and JavaScript.
const parameter = String.raw`;\s*[^;="\s]+\s*=\s*(?:"(?:[^"\\]|\\.)*"|[^;"\s]+)\s*`;
const calendarReply = new RegExp(
  String.raw`^\s*text/calendar\s*(?:${parameter})*;\s*method\s*=\s*(?:"reply"|reply)\s*(?:;|$)`,
  "i",
);
const alternative = /^\s*multipart\/alternative\s*(?:;|$)/i;

// RFC 6522. A report can come from the expected sender without an
// Auto-Submitted header. A forwarded report inside a reply is independent.
const mailReport = /^\s*multipart\/report\s*(?:;|$)/i;

export function possibleReplyHeaders(
  headers: readonly { name: string; value: string }[],
  payload?: GmailPayload,
) {
  const mimeType =
    typeof payload?.mimeType === "string" ? payload.mimeType : "";
  if (mailReport.test(mimeType)) return false;
  let alternatives = alternative.test(mimeType);
  let from = 0,
    submitted = 0;
  for (const { name, value } of headers) {
    const field = name.toLowerCase();
    if (field === "from") from++;
    if (field === "content-type") {
      if (mailReport.test(value) || calendarReply.test(value)) return false;
      alternatives ||= alternative.test(value);
    }
    if (field === "auto-submitted") {
      submitted++;
      if (submitted > 1 || !manual.test(value)) return false;
    }
  }
  if (from !== 1) return false;
  // Alternatives represent the same message. Mixed parts can be independent
  // attachments, so an attached calendar file alone must not hide a reply.
  if (!alternatives || !Array.isArray(payload?.parts)) return true;
  return !payload.parts.some(
    (part) =>
      Array.isArray(part?.headers) &&
      part.headers.some(
        (h) =>
          typeof h?.name === "string" &&
          h.name.toLowerCase() === "content-type" &&
          typeof h.value === "string" &&
          calendarReply.test(h.value),
      ),
  );
}

// Apply the same check to a cached Gmail entity (alias e) BEFORE choosing
// the oldest reply per watch or the newest incoming mail per guest.
export const cachedReplyHeader = Prisma.sql`
 CROSS JOIN LATERAL (
   SELECT min(h->>'value') FILTER (WHERE lower(h->>'name')='from') AS value
   FROM jsonb_array_elements(
     CASE WHEN jsonb_typeof(e.data#>'{payload,headers}')='array'
       THEN e.data#>'{payload,headers}' ELSE '[]'::jsonb END
   ) h
   WHERE lower(h->>'name') IN ('from','auto-submitted','content-type')
   HAVING count(*) FILTER (WHERE lower(h->>'name')='from')=1
     AND count(*) FILTER (WHERE lower(h->>'name')='auto-submitted')<=1
     AND coalesce(e.data#>>'{payload,mimeType}', '') !~* ${mailReport.source}
     AND bool_and(CASE lower(h->>'name')
       WHEN 'auto-submitted' THEN coalesce(h->>'value','') ~* ${manualKeyword}
       WHEN 'content-type' THEN coalesce(h->>'value','') !~* ${mailReport.source}
         AND coalesce(h->>'value','') !~* ${calendarReply.source}
       ELSE true END)
     AND CASE WHEN e.data#>>'{payload,mimeType}' ~* ${alternative.source}
         OR bool_or(lower(h->>'name')='content-type' AND h->>'value' ~* ${alternative.source})
       THEN NOT EXISTS (
         SELECT 1 FROM jsonb_path_query(e.data, '$.payload.parts[*].headers[*]') child
         WHERE lower(child->>'name')='content-type' AND child->>'value' ~* ${calendarReply.source}
       ) ELSE true END
 ) header`;
