import "server-only";
import { createOpenAI } from "@ai-sdk/openai";
import { env } from "@/env";

// Keep the virtual key on the one documented Corsair origin. A failed
// request cannot fall through to a second provider or a different budget.
export const usingGateway = Boolean(env.LITELLM_API_KEY);
export const aiAvailable = usingGateway || Boolean(env.OPENAI_API_KEY);
export const llm = usingGateway
  ? createOpenAI({
      apiKey: env.LITELLM_API_KEY,
      baseURL: "https://llm.corsair.dev/v1",
      fetch: (url, init) =>
        fetch(url, { ...init, redirect: "error", cache: "no-store" }),
    })
  : createOpenAI({ apiKey: env.OPENAI_API_KEY });

function modelOverride(value?: string) {
  const name = value?.trim();
  if (name === "") return undefined;
  return name;
}
const fast =
  modelOverride(process.env.HEDWIGS_FAST_MODEL) ??
  (usingGateway
    ? (modelOverride(process.env.LITELLM_MODEL) ?? "gpt-5.4-mini")
    : undefined);
export const FAST_MODEL = fast ?? "gpt-4.1-mini";
export const TRIAGE_MODEL = fast ?? "gpt-4o-mini";
export const SUMMARY_MODEL = TRIAGE_MODEL;
export const REASONING_MODEL =
  modelOverride(process.env.HEDWIGS_REASONING_MODEL) ??
  (usingGateway ? "gpt-5.6-terra" : "gpt-4.1");
export const DRAFT_MODEL = usingGateway ? REASONING_MODEL : "gpt-4o";
export const EMBED_MODEL = "text-embedding-3-small";
export const EMBED_DIMENSIONS = 1536;

export function generationOptions(model: string) {
  return {
    // The default factory uses Responses. Corsair documents Chat Completions.
    model: usingGateway ? llm.chat(model) : llm(model),
    providerOptions: { openai: { store: false } },
    maxRetries: 0,
  };
}
