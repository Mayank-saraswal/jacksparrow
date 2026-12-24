import "server-only";
import { z } from "zod";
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

export function possibleReplyHeaders(
  headers: readonly { name: string; value: string }[],
) {
  let from = 0,
    submitted = 0;
  for (const { name, value } of headers) {
    const field = name.toLowerCase();
    if (field === "from") from++;
    if (field === "auto-submitted") {
      submitted++;
      if (submitted > 1 || !manual.test(value)) return false;
    }
  }
  return from === 1;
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
   WHERE lower(h->>'name') IN ('from','auto-submitted')
   HAVING count(*) FILTER (WHERE lower(h->>'name')='from')=1
     AND count(*) FILTER (WHERE lower(h->>'name')='auto-submitted')<=1
     AND bool_and(lower(h->>'name')='from' OR coalesce(h->>'value','') ~* ${manualKeyword})
 ) header`;
