import "server-only";
import { currentScope } from "./scale/scope";
import { contextMode, checkEnvelope } from "./agent/compact";
import { createOpenAI } from "@ai-sdk/openai";
import { env } from "@/env";
import { approvedGateway } from "../../scripts/approved-gateway.mjs";

// Keep the virtual key on the one documented Corsair origin. A failed
// request cannot fall through to a second provider or a different budget.
export const usingGateway = Boolean(env.LITELLM_API_KEY);
export const hosted =
  process.env.NODE_ENV === "production" ||
  process.env.VERCEL === "1" ||
  Boolean(process.env.VERCEL_ENV) ||
  ["active", "verify"].includes(process.env.HEDWIGS_BUILD_STAGE ?? "");
export const aiAvailable = hosted
  ? Boolean(
      usingGateway &&
      process.env.HEDWIGS_BUILD_STAGE === "active" &&
      approvedGateway(process.env.HEDWIGS_GATEWAY_CONTRACT),
    )
  : usingGateway || Boolean(env.OPENAI_API_KEY);
const paid: typeof fetch = async (url, init) => {
  checkEnvelope(init?.body, url);
  const { guardedFetch } = await import("./scale/monthly");
  return guardedFetch(url, init);
};
export type RoutePin = {
  model: string;
  effort: "low" | "medium" | "high";
  inspect(url: RequestInfo | URL, init?: RequestInit): void;
};

function gateway(pin?: RoutePin) {
  return createOpenAI({
    apiKey: env.LITELLM_API_KEY ?? "disabled",
    baseURL: "https://llm.corsair.dev/v1",
    fetch: hosted
      ? async (url, init) => {
          pin?.inspect(url, init);
          return paid(url, init);
        }
      : async (url, init) => {
          checkEnvelope(init?.body, url);
          if (contextMode() === "compact") await currentScope()?.check?.();
          return fetch(url, {
            ...init,
            redirect: "error",
            cache: "no-store",
          });
        },
  });
}
export const llm =
  usingGateway || hosted
    ? gateway()
    : createOpenAI({
        apiKey: env.OPENAI_API_KEY,
        fetch: async (url, init) => {
          checkEnvelope(init?.body, url);
          if (contextMode() === "compact") await currentScope()?.check?.();
          return fetch(url, init);
        },
      });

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

export function generationOptions(model: string, pin?: RoutePin) {
  if (pin && (!hosted || model !== pin.model))
    throw Error("Model route unavailable");
  return {
    // The default factory uses Responses. Corsair documents Chat Completions.
    model: pin
      ? gateway(pin).chat(model)
      : usingGateway || hosted
        ? llm.chat(model)
        : llm(model),
    providerOptions: {
      openai: { store: false, ...(pin && { reasoningEffort: pin.effort }) },
    },
    maxRetries: 0,
  };
}
