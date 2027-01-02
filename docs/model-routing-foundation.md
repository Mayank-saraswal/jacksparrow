# Assistant model routing policy v1

The assistant needs two independent approvals before production inference. See [the monthly budget contract](production-gateway-budget.md). The capability table in [route-policy.ts](../src/server/agent/route-policy.ts) is empty. Production inference remains disabled. No model, provider tariff, credentials, spend or feature activation is supplied by this change.

## Selection and limits

1. M8 still handles deterministic answers, clarifications, approval proofs and requests that need an authorized source. M9 still decides whether to use a single Bot or separate assignments. The new selector runs only on the generation path. It receives intent, risk, scope and the tool names remaining after the existing authorization filters. It cannot add a tool, prompt, source or recipient.
2. [model-plan.ts](../src/server/agent/model-plan.ts) keeps the previous tier as a floor. Hosted report workers, proposed actions, available draft tools, multiple named sources and complementary consideration/proposal assignments require the reasoning tier. An ordinary unknown request keeps its prior tier. A blocked route, missing evidence field, scope mismatch or unresolved local clarification cannot become a paid generation through this policy. Only M8/M9 agent generation is in scope. Local developer model selection is unchanged. Standalone triage, drafts, summaries and embeddings retain their existing monthly transport gates.
3. Enrollment requires a separate review of the exact Corsair endpoint, both model identifiers, supported effort levels, context, output, strict structured responses, streams, tool and parallel-call behavior, provider-enforced limits and the actual rate contract. Bind one policy to the reviewed contract digest and tariff version. Low effort is reserved for the fast tier. Medium or high are allowed for the reasoning tier. Never infer capabilities from model names. Keep the table empty when these checks cannot be made.
4. The pessimistic ceiling is the full contracted input maximum, requested output cap and fixed charge for each of up to six steps with tools or one without tools. This is an additional refusal threshold. The existing global monthly ledger independently checks and reserves each actual request. Neither local token estimates nor unverified discounts authorize spend. Every continuation must keep the selected model and effort, permitted tool names, output and capacity envelope. The guard checks the actual serialized SDK request, using UTF-8 bytes plus a 4,096-unit margin as a conservative local context check. This is not a tokenizer. The provider contract must independently bound all hidden input.
5. Only when the fast model has a verified price but lacks a required capability, an expressly enabled profile may select the reviewed reasoning model once before the first dispatch of a fresh public definition. The original direct intent starts at version one. Its first claim is version two. There are no tools, attachments, memory injection, prior mutations, retries or extra model calls on this promotion path. An unavailable price, missing profile, ambiguous input, user demand for a different model or HTTP failure cannot trigger promotion. No retry of an external effect is added. A resumed turn cannot promote. A failed Bot child must keep its recorded tier. Renewing a contract or changing a policy requires draining in-flight work first. Cross-release reconstruction of a historic model configuration is outside this gate.
6. The checks run inside the existing per-call admission and receipt path. A generation ceiling never grants credentials, tool permissions or approval. The SDK still has zero automatic retries. M8/M9 retain their execution leases, cancellation signals, verification and publication checks. No message body, tool arguments, model output or private identifier is added to telemetry.

## Offline evaluation

Run from a dependency-installed checkout with no external configuration.

```sh
env -i PATH="$PATH" HOME=/tmp CI=1 node node_modules/.bin/vitest run --no-file-parallelism \
  src/server/agent/model-plan.test.ts src/server/models.test.ts \
  src/server/agent/routing.test.ts src/server/bots/lead.test.ts
```

[The paired test](../src/server/agent/model-plan.test.ts) uses 21 synthetic English, Roman Hindi and Devanagari inputs and assignments. Nine call for the fast tier, eight call for reasoning and four stay local. Scores test an explicit engineering policy. A below-floor proposed action costs five penalty points, a missed multi-source or complementary role costs two, and other misses cost one. A needless upgrade costs one point. The always-reasoning control still honors local decisions.

| Policy | Matches | Below-floor decisions / points | Needless upgrades | Planned reasoning / total model paths |
| --- | ---: | ---: | ---: | ---: |
| Previous M8/M9 | 15/21 | 6 / 21 | 0 | 2 / 17 |
| Reviewed candidate with fictional tariff | 21/21 | 0 / 0 | 0 | 8 / 17 |
| Always reasoning | 12/21 | 0 / 0 | 9 | 17 / 17 |

The candidate selects six more reasoning paths than the previous policy. The fixtures do not establish that stronger models answer better or that this mix saves money. No provider is invoked in the paired test. Negative and wire tests separately exercise missing, expired, duplicate, underpriced or unapproved profiles, unsupported features, access scope changes, aborts, malformed or widened requests, and a scripted 429. The SDK serializes a stream, a structured worker request with a synthetic tool, and a bounded room evidence choice. The final monthly transport is mocked and every unguarded network operation fails the fixture. Real model compatibility, invoice rates, application latency, quality, and authorization of a production contract remain unverified.

### Final authority

The worker scope retains a live lease check. The graph or staged report supplies the current membership and account checks before a metered dispatch. Tool names must already respect the particular stage, comparison or redirect when the generation is pinned. The SDK may omit tools and cannot add new ones. Local corrected answers bypass route selection and the AI action increment. The usage counter still represents admission, not proof of billing. Gateway settlement remains independent.
