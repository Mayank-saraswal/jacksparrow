import { styleGrant } from "@/server/privacy/derived";
import { sensitive } from "@/server/privacy/content";
import { streamText } from "ai";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";

import { getTenant } from "@/server/corsair";
import { threadDetail } from "@/server/gmail";
import { parseAddress } from "@/lib/email";
import { extractDomain } from "@/lib/split-rules";
import { aiAvailable, generationOptions, DRAFT_MODEL } from "@/server/models";
import { db } from "@/server/db";
import {
  assertWithinLimit,
  incrementUsage,
  ownerForContext,
} from "@/server/billing/entitlements";
import {
  retrieveStyleSamples,
  buildDraftSystemPrompt,
  buildDraftUserPrompt,
  type StyleProfileSummary,
} from "@/server/style";

export const maxDuration = 30;

const bodySchema = z.object({
  threadId: z.string().min(1),
  instruction: z.string().max(500).optional(),
  mode: z.enum(["reply", "followup"]).default("reply"),
});

/**
 * Streams a voice-matched draft. Thread fetch and style retrieval run in
 * parallel so first tokens arrive quickly, then a single LLM call streams back.
 */
export async function POST(req: Request) {
  const { userId, orgId } = await auth();
  if (!userId) return new Response("Unauthorized", { status: 401 });
  const current = () => styleGrant(userId, undefined, true, orgId ?? null);
  const grant = await current();
  if (!grant) return new Response(null, { status: 403 });
  if (!aiAvailable) {
    return new Response("AI is not configured.", {
      status: 503,
    });
  }

  // Enforce the monthly AI-action budget before doing any work.
  const owner = ownerForContext(userId, orgId ?? null);
  try {
    await assertWithinLimit(owner, userId, "ai_action");
  } catch {
    return new Response("limit_exceeded", { status: 403 });
  }

  const parsed = bodySchema.safeParse(await req.json());
  if (!parsed.success) {
    return new Response("Invalid request", { status: 400 });
  }
  const { threadId, instruction, mode } = parsed.data;

  const tenant = getTenant(userId);
  // Fetch the thread (this also verifies tenant ownership).
  const raw = await tenant.gmail.api.threads.get({
    id: threadId,
    format: "full",
  });
  if ((await current()) !== grant) return new Response(null, { status: 403 });
  const detail = threadDetail(raw);

  const last = detail.messages[detail.messages.length - 1];
  const counterpart =
    mode === "followup" ? (last?.to ?? "") : (last?.fromEmail ?? "");
  const toDomain = extractDomain(parseAddress(counterpart).email);

  const threadText = detail.messages
    .map((m) => `${m.fromName} <${m.fromEmail}>:\n${m.bodyText ?? m.snippet}`)
    .join("\n\n");

  // Retrieval (vector + per-domain) in parallel with the profile load.
  const [profileRow, samples] = await Promise.all([
    db.styleProfile.findUnique({ where: { userId } }),
    retrieveStyleSamples(userId, `${detail.subject}\n${threadText}`, toDomain),
  ]);

  const profile =
    (profileRow?.summary as StyleProfileSummary | undefined) ?? null;

  const system = buildDraftSystemPrompt(profile, samples, mode);
  const prompt = buildDraftUserPrompt(threadText, instruction, mode);
  if (sensitive(system + prompt) || (await current()) !== grant)
    return new Response(null, { status: 403 });
  const controller = new AbortController();
  const result = streamText({
    ...generationOptions(DRAFT_MODEL),
    system,
    prompt,
    abortSignal: AbortSignal.any([req.signal, controller.signal]),
  });

  // Count the AI action against the monthly budget (best-effort).
  void incrementUsage(owner, userId, "ai_action");

  const source = result.toTextStreamResponse();
  const stream = source.body!.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      async transform(chunk, sink) {
        try {
          if ((await current()) !== grant) throw Error();
          sink.enqueue(chunk);
        } catch {
          controller.abort();
          sink.error(Error("Access changed"));
        }
      },
    }),
  );
  return new Response(stream, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "private, no-store",
    },
  });
}
