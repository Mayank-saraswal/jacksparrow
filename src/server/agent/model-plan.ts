import "server-only";
import type { Assignment } from "@/server/bots/lead";
import {
  aiAvailable,
  FAST_MODEL,
  generationOptions,
  hosted,
  REASONING_MODEL,
} from "@/server/models";
import { currentScope } from "@/server/scale/scope";
import type { routeRequest } from "./routing";

type Tier = "fast" | "reasoning";
export type ModelNeed = {
  baseline: Tier;
  floor: Tier;
  mode: "stream" | "schema" | "text";
  tools: readonly string[];
  output: number;
  // Only the public, no-context definition path may qualify. No free-form
  // user wording, worker output or attachment can request an upgrade.
  publicDefinition: boolean;
  blocked: boolean;
};

export function primaryNeed(
  p: ReturnType<typeof routeRequest>,
  worker: boolean,
  tools: string[],
  draft: boolean,
  fresh: boolean,
): ModelNeed {
  const baseline =
    p.route === "strong" || p.route === "graph" ? "reasoning" : "fast";
  return {
    baseline,
    floor:
      worker || draft || p.risk === "review" || p.sources.length > 1
        ? "reasoning"
        : baseline,
    mode: worker ? "schema" : "stream",
    tools,
    output: worker ? 3600 : 1800,
    publicDefinition:
      fresh &&
      !worker &&
      !tools.length &&
      !draft &&
      p.risk === "none" &&
      p.intent === "definition" &&
      !p.sources.length,
    blocked:
      p.route === "local" ||
      p.route === "clarify" ||
      !!p.missing.length ||
      (p.risk === "none" && tools.length > 0) ||
      (worker && draft),
  };
}

export function roomNeed(a: Assignment): ModelNeed {
  // Keep the M9 tier as a floor. A narrow evidence-key choice retains its
  // 64-token limit and cannot ask for another model or another specialist.
  const baseline =
    !a.note &&
    (a.request.length > 600 ||
      /\b(analyze|compare|strategy|tulna)\b/i.test(a.request))
      ? "reasoning"
      : "fast";
  return {
    baseline,
    floor:
      a.purpose === "considerations" || a.purpose === "proposal"
        ? "reasoning"
        : baseline,
    mode: "text",
    tools: [],
    output: a.note ? 64 : 640,
    publicDefinition: false,
    blocked: (a.purpose === "extract") !== Boolean(a.note),
  };
}

export const plannedTier = (need: ModelNeed) =>
  hosted ? need.floor : need.baseline;

export async function plannedGeneration(need: ModelNeed) {
  // Local developer adapters keep their explicit configuration. No adaptive
  // pricing, provider change, new retry or inferred effort in that path.
  if (!hosted)
    return generationOptions(
      need.baseline === "fast" ? FAST_MODEL : REASONING_MODEL,
    );
  const { review, enrolled } = await import("./route-policy");
  const route =
    aiAvailable &&
    review(
      need,
      currentScope(),
      {
        fast: FAST_MODEL,
        reasoning: REASONING_MODEL,
      },
      enrolled,
    );
  if (!route) {
    const { AdmissionDenied } = await import("@/server/scale/capacity");
    throw new AdmissionDenied("budget");
  }
  return generationOptions(route.model, route);
}
