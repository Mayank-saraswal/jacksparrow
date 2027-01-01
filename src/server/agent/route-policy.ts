import "server-only";
import { z } from "zod";
import { env } from "@/env";
import { currentScope } from "@/server/scale/scope";
import {
  quoteRequest,
  reviewContract,
  validPeriod,
} from "@/server/scale/monthly-policy";
import type { ModelNeed } from "./model-plan";
import type { RoutePin } from "@/server/models";

type Profile = {
  model: string;
  effort: RoutePin["effort"];
  context: number;
  output: number;
  stream: boolean;
  // Includes strict function calls and parallel tool calls.
  tools: boolean;
  schema: boolean;
};
export type Matrix = {
  policy: 1;
  contractId: string;
  tariff: string;
  endpoint: "https://llm.corsair.dev/v1/chat/completions";
  // A separate maximum per SDK generation, including tool continuations.
  maximumNano: number;
  allowDefinitionPromotion: boolean;
  fast: Profile;
  reasoning: Profile;
};

// Exact capability evidence is a separate code review from tariff approval.
// No deployment switch, user hint or prompt can enroll a model.
export const enrolled: readonly Matrix[] = Object.freeze([]);

const wire = z.object({
  reasoning_effort: z.enum(["low", "medium", "high"]),
  tools: z
    .array(z.object({ function: z.object({ name: z.string() }) }))
    .optional(),
  tool_choice: z
    .union([
      z.enum(["auto", "none", "required"]),
      z.object({ function: z.object({ name: z.string() }) }),
    ])
    .optional(),
  messages: z.array(
    z.object({
      role: z.string(),
      tool_calls: z
        .array(z.object({ function: z.object({ name: z.string() }) }))
        .optional(),
    }),
  ),
  response_format: z
    .object({
      type: z.literal("json_schema"),
      json_schema: z.object({ strict: z.literal(true), schema: z.object({}) }),
    })
    .optional(),
});

export function review(
  need: ModelNeed,
  scope: ReturnType<typeof currentScope>,
  configured: Record<ModelNeed["floor"], string>,
  profiles: readonly Matrix[],
): RoutePin | undefined {
  if (
    need.blocked ||
    scope?.kind !== (need.mode === "schema" ? "work" : "turn") ||
    scope.signal?.aborted ||
    !scope.version ||
    (scope.kind === "turn" && !scope.check) ||
    (need.baseline === "reasoning" && need.floor !== "reasoning")
  )
    return;
  const raw = process.env.HEDWIGS_GATEWAY_CONTRACT;
  const p = reviewContract(raw ?? "", env.LITELLM_API_KEY ?? "", Date.now());
  if (!p) return;
  const matches = profiles.filter((r) => r.contractId === p.id);
  const m = matches[0];
  if (
    matches.length !== 1 ||
    m?.policy !== 1 ||
    m.tariff !== p.tariff ||
    m.endpoint !== "https://llm.corsair.dev/v1/chat/completions" ||
    !Number.isSafeInteger(m.maximumNano) ||
    m.maximumNano <= 0 ||
    m.fast.effort !== "low" ||
    !["medium", "high"].includes(m.reasoning.effort)
  )
    return;

  const names = new Set(need.tools);
  const calls = names.size ? 6 : 1;
  const ceiling = Math.min(p.limitNano, m.maximumNano);
  const priced = (tier: ModelNeed["floor"]) => {
    const profile = m[tier];
    if (
      profile.model !== configured[tier] ||
      !Number.isSafeInteger(profile.output) ||
      profile.output < 1 ||
      !Number.isSafeInteger(profile.context) ||
      profile.context < 1
    )
      return;
    const rate = p.rates.find(
      (r) => r.kind === "chat" && r.model === profile.model,
    );
    if (!rate) return;
    const reserve =
      rate.fixedNano +
      rate.maxInput * rate.inputNano +
      need.output * rate.outputNano;
    if (!Number.isSafeInteger(reserve * calls) || reserve * calls > ceiling)
      return;
    return { profile, reserve, rate };
  };

  const initial = priced(need.floor);
  if (!initial) return;
  const capable = (r: Profile) =>
    r.output >= need.output &&
    r.context > need.output + 4096 &&
    (need.mode !== "stream" || r.stream) &&
    (need.mode !== "schema" || r.schema) &&
    (!names.size || r.tools);
  let selected = initial;
  const promote = !capable(initial.profile);
  if (promote) {
    // Single pre-dispatch choice only. No retry after an error, tool, draft,
    // resumed generation or published answer. Missing price is never a signal.
    if (
      !m.allowDefinitionPromotion ||
      !need.publicDefinition ||
      need.floor !== "fast" ||
      need.mode !== "stream" ||
      names.size ||
      // A direct intent starts at v1 and its first claim increments it.
      // Later leases, including recovery after a lost response, cannot promote.
      scope.version !== 2 ||
      scope.mutated
    )
      return;
    const alternative = priced("reasoning");
    if (!alternative || !capable(alternative.profile)) return;
    selected = alternative;
  }
  const { profile, reserve, rate } = selected;
  const { version, root, userId, workspace, run, step } = scope;
  let remaining = calls;
  return {
    model: profile.model,
    effort: profile.effort,
    inspect(url, init) {
      // Validate the actual SDK serialization, including schema/tool expansion
      // on subsequent steps. Never substitute these checks for ledger admission.
      const body = init?.body;
      try {
        if (
          scope !== currentScope() ||
          scope.version !== version ||
          scope.root !== root ||
          scope.userId !== userId ||
          scope.workspace !== workspace ||
          scope.run !== run ||
          scope.step !== step ||
          scope.signal?.aborted ||
          (promote && scope.mutated) ||
          process.env.HEDWIGS_GATEWAY_CONTRACT !== raw ||
          !validPeriod(p, Date.now()) ||
          init?.method !== "POST" ||
          (url instanceof URL ? url.href : url) !== m.endpoint ||
          typeof body !== "string" ||
          remaining <= 0
        )
          throw Error();
        remaining--;
        const q = quoteRequest(p, m.endpoint, body);
        const w = wire.parse(JSON.parse(body) as unknown);
        const input = Buffer.byteLength(body) + 4096;
        if (
          q.model !== profile.model ||
          w.reasoning_effort !== profile.effort ||
          q.cap > need.output ||
          q.reserve > reserve ||
          input > rate.maxInput ||
          input + q.cap > profile.context ||
          (q.kind === "stream") !== (need.mode === "stream") ||
          !!w.response_format !== (need.mode === "schema") ||
          w.tools?.some((t) => !names.has(t.function.name)) ||
          (typeof w.tool_choice === "object" &&
            !names.has(w.tool_choice.function.name)) ||
          w.messages.some(
            (message) =>
              (message.role === "tool" && !names.size) ||
              message.tool_calls?.some(
                (call) => !names.has(call.function.name),
              ),
          )
        )
          throw Error();
      } catch {
        remaining = 0;
        throw Error("Model route unavailable");
      }
    },
  };
}
