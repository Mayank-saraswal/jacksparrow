import "server-only";
import { db } from "@/server/db";
import type { AssistantMemory } from "../../../generated/prisma";

export const rememberCommand =
  /^(?:remember (?:that )?|(?:mujhe )?yaad (?:rakhna|rakho) (?:ki )?)(.{1,500})$/i;
export const omitMemory =
  /\b(?:without|skip|ignore|avoid|no|do not use|don['’]?t use) (?:my |saved |my saved )?(?:memories|memory|personalization|personal context)\b|\b(?:memory|yaadein) (?:mat (?:use karo|istemal karo|karna)|skip karo)\b/i;

export const stopWords = new Set(
  "the this that are for when where give show please find will against those and into now any has does whom use get also just want need what which about from how can could tell have should your you with remember hai hain kya mera meri mujhe aur batao".split(
    " ",
  ),
);

// Rank inside the user's own set. Keep at most eight distinct terms, avoid
// wildcard matching and return only the twelve records we can afford to send.
export async function personalRecall(userId: string, query: string) {
  const terms = [
    ...new Set(
      query
        .normalize("NFC")
        .toLowerCase()
        .match(/[\p{L}\p{M}\p{N}]{3,48}/gu),
    ),
  ]
    .filter((word) => !stopWords.has(word))
    .slice(0, 8);
  const overview =
    /\b(?:what (?:do you (?:know|remember) about me|have you (?:saved|remembered))|my (?:saved )?memories|mere baare mein kya yaad)\b/i.test(
      query,
    );
  const writing = /\b(?:draft|write|rewrite|compose|format|likho)\b/i.test(
    query,
  );
  return db.$queryRaw<
    Pick<AssistantMemory, "kind" | "text" | "source" | "updatedAt">[]
  >`
    WITH candidates AS (
      SELECT kind, text, source, "updatedAt", id,
        (SELECT count(*) FROM unnest(${terms}::text[]) AS words(term)
          WHERE strpos(lower(m.text), term) > 0
             OR term = m.kind OR term = m.kind || 's') AS score
      FROM assistant_memories AS m
      WHERE user_id = ${userId} AND scope = 'personal'
    )
    SELECT kind, text, source, "updatedAt" FROM candidates
    WHERE score > 0 OR ${overview} OR (${writing} AND kind = 'preference'
      AND lower(text) ~ '(tone|writing|style|concise|brief|language|format|reply|response)')
    ORDER BY score DESC, (kind = 'preference') DESC, "updatedAt" DESC, id DESC
    LIMIT 12`;
}

// Chat transcripts retain the original message. Do not re-inject a previous
// "remember" command after the underlying fact has been edited or removed.
export function isContextMessage(message: { role: string; content: string }) {
  return (
    message.role !== "user" ||
    !/^(?:remember\b|(?:mujhe )?yaad (?:rakhna|rakho)\b)/i.test(message.content)
  );
}
