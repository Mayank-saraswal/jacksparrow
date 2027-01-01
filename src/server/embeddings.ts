import { currentScope } from "@/server/scale/scope";
import { sensitive } from "@/server/privacy/content";
import "server-only";

import { embed, embedMany } from "ai";

import {
  aiAvailable,
  usingGateway,
  llm,
  EMBED_MODEL,
  EMBED_DIMENSIONS,
} from "@/server/models";

export const EMBEDDING_MODEL = EMBED_MODEL;
export const EMBEDDING_DIMENSIONS = EMBED_DIMENSIONS;

/**
 * Embeds text with OpenAI via the Vercel AI SDK. Returns null when no
 * model key is configured so callers can degrade gracefully.
 */
export async function embedText(
  text: string,
  abortSignal?: AbortSignal,
): Promise<number[] | null> {
  if (!aiAvailable) return null;
  const value = text.trim();
  if (!value || sensitive(value)) return null;

  const request = (abortSignal?: AbortSignal) =>
    embed({
      model: llm.textEmbeddingModel(EMBED_MODEL),
      maxRetries: 0,
      abortSignal,
      value,
    });
  const scope = currentScope();
  if (!scope) return (await request(abortSignal)).embedding;
  const { boundedRead } = await import("@/server/scale/capacity");
  const result = await boundedRead(scope, "embedding", scope.root, request, {
    signal: abortSignal,
    model: EMBED_MODEL,
    route: usingGateway ? "gateway" : "direct",
    tier: "embedding",
    op: "embed",
    usage: (r) => ({
      inputTokens: r.usage?.tokens,
      totalTokens: r.usage?.tokens,
    }),
  });
  return result.embedding;
}

/**
 * Embeds a batch of texts in a single API call (up to ~100 per call upstream).
 * Returns null when unconfigured. Empty strings are replaced with a single
 * space so index alignment with the input array is preserved.
 */
export async function embedBatch(texts: string[]): Promise<number[][] | null> {
  if (!aiAvailable) return null;
  if (texts.some(sensitive)) return null;
  if (texts.length === 0) return [];
  const values = texts.map((t) => (t.trim().length > 0 ? t : " "));

  const request = (abortSignal?: AbortSignal) =>
    embedMany({
      abortSignal,
      model: llm.textEmbeddingModel(EMBED_MODEL),
      maxRetries: 0,
      values,
    });
  const scope = currentScope();
  if (!scope) return (await request()).embeddings;
  if (values.length > 100) throw Error("Embedding batch too large");
  const { boundedRead } = await import("@/server/scale/capacity");
  const result = await boundedRead(scope, "embedding", scope.root, request, {
    envelope: values.reduce((n, v) => n + Buffer.byteLength(v) + 8, 0),
    model: EMBED_MODEL,
    route: usingGateway ? "gateway" : "direct",
    tier: "embedding",
    op: "embed",
    usage: (r) => ({
      inputTokens: r.usage?.tokens,
      totalTokens: r.usage?.tokens,
    }),
  });
  return result.embeddings;
}

/** pgvector text literal, e.g. [0.1,0.2,0.3]. */
export function toVectorLiteral(embedding: number[]): string {
  return `[${embedding.join(",")}]`;
}
