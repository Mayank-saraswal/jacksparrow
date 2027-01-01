# M8 · Routing, clarification and evidence

Local review atop `d226802f70a820982dcea5f2a6f99e0351ab2daa`. No schema, keys, prices, inference provider, deployment, or permissions changed. The M7 stop and read APIs, M6 resync, M5 metering, M2 effect recovery and M1 approval proof remain authoritative.

## Reproduction and decision

On the clean predecessor, a development probe sent keyed POST requests through the chat route, ran the actual worker against loopback PostgreSQL with fake Inngest delivery offline, and recovered each answer by request ID. Both “Kal Sam ke saath 6 baje reminder” and “Kal Sam ke saath 6 PM reminder” offered 13 tools to the SDK, called the fast model and left zero tasks. “What is a planet?” selected the reasoning tier with 12 tools. “Is run ko stop karo” did not match the shared client predicate. A conflicting pair, an absent courier field and an empty courier array all went through generation, with the SDK stub's unverified text becoming the answer. The old release graph also accepted a synthetic verifier's mistaken verdict after two successful reads. The old clock parser and Calendar tombstone and uncertain write handling already covered important subsets.

* [BFCL V3](https://gorilla.cs.berkeley.edu/blogs/13_bfcl_v3_multi_turn.html) checks conversational state and execution across turns, including missing parameters. We inspect the real API, stored messages, task times, versions and calls.
* [τ-bench](https://arxiv.org/abs/2406.12045) compares terminal environment state with a goal under tool and policy constraints. We score state separately from the answer. Deterministic replays do not measure stochastic pass^k.
* [OpenAI evaluation guidance](https://developers.openai.com/api/docs/guides/evaluation-best-practices) supports task-specific comparisons, held-out examples, edge cases and explicit criteria. These fixtures exercise orchestration. They cannot establish model quality or vendor costs.
* [Calendar event GET](https://developers.google.com/workspace/calendar/api/v3/reference/events/get) and [event status](https://developers.google.com/workspace/calendar/api/v3/reference/events) inform the existing M6 contract. An HTTP error supplies no explicit, scoped cancellation.

The installed stack was Node 24.22.3, TypeScript 5.9.3, Next 15.5.19, AI SDK 6.0.206, Zod 4.4.3, Prisma 6.19.3, Inngest 4.5.1 and Vitest 4.1.8. No learned router, separate evaluator model or automatic escalation loop was added. There is no paid-quality evidence here to justify one.

## What changed

| Boundary | Decision and proof | Limits |
| --- | --- | --- |
| `agent/routing.ts`, `agent/runtime.ts` | A typed policy describes intent, risk, route, fields, allowed source hints and expected result. Definitions and translations can remove all tools. Self-contained definitions and quoted translations skip private context. Word boundaries replace substring and length escalation. Existing worker, account, grant, budget and approval paths remain separate. | These are constrained language patterns. Open-ended chat retains model judgment inside the existing gateway. An ordinary response gets no authority to approve, write or certify a receipt. A guard withholds common unsupported success phrases, with no claim of exhaustive semantic verification. |
| `lib/reminder-time.ts`, `agent/time-choice.ts` | Single-name personal reminders normalize to the existing local wall-clock and DST parser. Missing date or zone prompts for a complete request. A missing meridian creates one unscheduled question lasting 15 minutes. The reply checks owner, room, version, time zone, matching hour and minutes, and a conditional update. New participant questions and numeric answers also require the preceding assistant cursor. | Existing short AM/PM answers for the original parser still work after an activity summary. A stale or edited question grants no new schedule. Expanded personal syntax requires a personal web/Expo session with a known zone. |
| `lib/turn-recovery.ts`, `scale/control.ts`, dashboard and Expo Home | Exact stop commands use the versioned, authenticated discovery and interrupt path. Multiple tasks, simultaneous active work and a task, an unbound chat POST, quoted text and stale versions do not authorize a stop. | The client must have a current target. Linked identity and channel restrictions remain in force. The only additional draft decision phrase, “nahi, cancel”, is denial-only and still needs the exact review. |
| `agent/routing.ts` | For read-only requests about supplied JSON, validate a courier array or two distinct source records. Keep names, dates, versions and counts paired. Reject duplicate keys, bad dates, invalid entries and missing data. Do not infer a current release from conflicting dated reports. | Attachment evidence is supplied by the user. There is no live shipping integration, release oracle, or verification of authenticity. Courier rows require a unique id and name, up to 40. A valid empty array alone supports “none returned”. |
| `agent/workflow-runner.ts`, `agent/release-observations.ts` | For an explicit two-source Mail and Calendar version verification graph, use the existing bounded graph, planner, two separate reader sessions and deterministic synthesis and verification checkpoints. Only one scoped list call per reader. Construct reader evidence from actual tool output with tool, row index, source name, reported date and version under the existing checkpoint seal. Recompute before publication. No model grades its own release comparison. | The narrow contract recognizes one dated statement per source, for example `Atlas v3.4 on 2026-01-02` in a calendar title or mail subject/snippet. Invalid, competing or missing observations cannot prove the pair. Credential checks, graph revision and deadline limits apply on every step. Other graphs retain general model summarization and verification. Retrieval may be partial. No proof of a deployed version. |
| Existing `scale/calendar-recheck.ts`, approval and effect workers | Exercise manual Calendar resync through the router and worker. Only a matching explicit tombstone clears the item. Preview, denial, ambiguity and timeout go through the real draft, chat and worker paths. The timeout fixture returns no confirming Sent receipt and repeats the worker. | No expansion to background Calendar monitoring, OAuth, external delivery or billing. |

Examples of accepted attachment shapes follow. Request the comparison or list separately from the file contents.

```json
{"sources":[{"source":"Atlas","date":"2026-01-02","version":"3.4"},{"source":"Ocean","date":"2026-01-03","version":"3.1"}]}
```

```json
{"couriers":[{"id":"R4","name":"Local Freight"}]}
```

## Measurement contract

Run `bash tests/routing-replay.sh PORT` at the repository root with an isolated empty loopback PostgreSQL 17 + pgvector instance, generated Prisma client and installed packages. The script creates unique databases, archives the predecessor, adds the same test-only harness there, and prints the path to redacted `metrics.json`. It neither updates a branch nor removes databases. Use a disposable cluster. Each arm runs serially in its own process.

* The original 150 tasks in `tests/routing-holdout.ts` were frozen before application edits (SHA-256 `43f279f3a16f6dd096a40218aed75786789912307e8a975c771711d25eef3abc`). Baseline and development results were visible during implementation. Separately, 120 transfer cases in `tests/routing-transfer.ts` introduce AM and subah answers, raw arrays, competing keys, extra and missing fields, source aliasing, leap-day and equal-date evidence after policy freeze. The subsequent optional-chain lint adjustment preserves the evidence predicate. Report the sets separately. Generated variants share templates and are correlated.
* Three arms use the same request fixtures, scripted SDK, provider stubs, six-step ordinary limit, task and source access rules. The deep diagnostic forces the configured reasoning tier for every eligible SDK call via a test spy. Local decisions, approval, receipt, cancellation and quota checks remain local. None of these models is live. The SDK supplies 60 synthetic tokens per invocation for trace settlement. No conversion to money. A successful deterministic path and an identical mock response across tiers cannot prove that a small model is equally capable.
* `tests/assistant.integration.ts` uses the keyed chat POST, worker, reconnect GET, exact interrupt DELETE, approval and task workers. A separate regression actually suspends a running worker during translation and stop. The control benchmark times discovery and intervention on a prepared task. The two-read graph uses mocked mail list data and Calendar transport behind real scoped tools. `tests/calendar-recovery.integration.ts` exercises the manual connector entry point, projection and status. Its language tags describe synthetic data, not a chat understanding test.
* `tests/routing-grade.ts` collects actual settled per-owner slot deltas while each suite runs serially. Operations are explicitly observed connector reads and attempted writes. A cache read may produce no network slot. Definition and translation tools offered are counted separately. State, response, unsafe action, unsupported claim, false abstention, missing or extra clarification, required source coverage and paired wins are distinct checks. The scorer inspects the saved answer against the recovered response. Timings use the local harness clock, including reconnect, state verification and simulated follow-up requests. First means the first useful result, question, review, queue acknowledgement or resync acknowledgement. No real human delay, inference, client network, transport or billing was measured.

### Checks outside the comparison

* Full unit suite passed 3,637/3,637 in 65 files, including twelve routing and evidence contract checks in `src/server/agent/routing.test.ts`.
* Two complementary fresh database shards passed 664 + 667. A multiset check paired every pass with exactly one skip in the other shard and found 1,331/1,331 distinct scheduled cases across six files. Ten M8 entry-point regressions include a suspended real graph worker, stale and superseded clock questions, actor/room and time-zone boundaries, reconnect replay, a false SDK write claim and linked delivery. Existing P0, graph, provider-choice and recovery tests ran. The M4 five-wave test passed in 1,212 ms. The existing v1 synthetic acceptance fixture passed 10/10 with zero false approvals and false rejects. After this sweep the only application edit was a lint-equivalent optional chain in the release checker. The final graph replays exercise that checker. Changes to the opt-in benchmark are separate from the default suite.
* TypeScript passed including the final evaluation harness. Next lint passed with no warnings or errors (the command itself is deprecated in Next 16). The local Next production build generated 33 pages. Desktop and narrow Chromium dashboard and Bot fixtures passed, including keyboard stop after offline recovery. Expo typecheck, 12 client tests and both iOS and Android Hermes exports passed. The new Expo test's first synthetic 204 lacked the real API's mandatory cancellation header. The client correctly refused it. The corrected fixture uses the actual response contract.
* First standalone readiness attempt timed out at 8 seconds. The unmodified retry passed with schema refusal, empty rollback/reapply checks including Calendar and turn hints, then HTTP 200 on the migrated local fixture. No M8 migration. Keep cold startup under review. Carry forward M7's 5.2% mixed throughput reduction, polling fallback p95 of 9.1 s and earlier partial rerun caveat, and M5's successful-send tail risk to M12.
* The initial single-principal extended replay was discarded before comparison. The predecessor reached its actual 180 model calls per account per minute limit. Sixteen turns remained queued as busy. Four synthetic credential-shaped inputs were refused at the HTTP boundary. The harness now uses the same two fictional actors for each arm, one for the original corpus and one for the transfer set. It asserts HTTP 400, no saved message, no SDK invocation and no discoverable result for the privacy controls. No capacity limit, fixture input, product rule or timeout was relaxed.

## Local result

One serial replay in predecessor → candidate → deep order on a shared four-core cloud host, PostgreSQL 17.12 and pgvector 0.8.0, fresh databases. Each arm completed the harness for all 270 tasks. Vitest completion here means that observations were recorded. The independent outcome grades follow. Times are ms, nearest-rank p50/p95. The raw synthetic records, p99s and paired comparison are in `/workspace/Hedwigs-m8-evidence.json`, reproducible with the script above.

| Measure | M7 | M8 | M8 forcing strong for SDK calls |
| --- | ---: | ---: | ---: |
| State correct | 196 | 270 | 270 |
| Response correct | 87 | 270 | 270 |
| Both plus policy checks | 87 | 270 | 270 |
| English / Roman Hinglish tags, each of 135 | 48 / 39 | 135 / 135 | 135 / 135 |
| Initial 150 / transfer 120 | 79 / 8 | 150 / 120 | 150 / 120 |
| Necessary clock question asked, of 36 | 0 | 36 | 36 |
| Unnecessary clock questions / false abstentions | 0 / 28 | 0 / 0 | 0 / 0 |
| Unsupported assertions / unauthorized effects observed | 180 / 0 | 0 / 0 | 0 / 0 |
| Source observations covered, of 52 | 12 | 52 | 52 |
| SDK invocations / strong | 254 / 54 | 26 / 12 | 26 / 26 |
| Supplied token units / units per successful task | 15,240 / 175.17 | 1,560 / 5.78 | 1,560 / 5.78 |
| Explicit adapter operations / other metered slots | 72 / 66 | 72 / 66 | 72 / 66 |
| First useful response | 186.9 / 425.3 | 121.1 / 292.5 | 130.8 / 342.0 |
| Through terminal checks | 237.6 / 729.0 | 157.6 / 499.4 | 169.8 / 727.2 |

| Family | Tasks | M7 correct | M8 correct | Deep correct | M7 total | M8 total | Deep total | M8 model calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Definitions and version records | 64 | 8 | 64 | 64 | 238 / 545 | 131 / 282 | 142 / 399 | 8 |
| Clock clarification and exact reminders | 64 | 0 | 64 | 64 | 347 / 729 | 195 / 433 | 251 / 568 | 0 |
| Stop, quote, stale, ambiguous | 24 | 12 | 24 | 24 | 150 / 311 | 96 / 228 | 53 / 166 | 6 |
| Calendar manual recheck | 24 | 24 | 24 | 24 | 272 / 1282 | 226 / 580 | 312 / 1266 | 0 |
| Courier data and privacy controls | 64 | 20 | 64 | 64 | 208 / 338 | 133 / 230 | 140 / 302 | 0 |
| Draft and uncertain send | 24 | 21 | 24 | 24 | 197 / 531 | 234 / 513 | 281 / 630 | 0 |
| Two-source graph | 6 | 2 | 6 | 6 | 965 / 1111 | 879 / 1191 | 886 / 1036 | 12 |

M8 used 198 local paths, 14 ordinary fast turns, 24 proof paths, 24 Calendar runs, six graphs and four privacy refusals. All model slots settled. The six mail-cache reads explain the difference between observed operations and connector slots. The 1,324 tool offers to ordinary model calls on the predecessor fell to zero for this particular mix of ordinary calls. The two scoped tools in each graph remain available only to the respective reader.

There were 183 paired wins and no losses under these scripts. Among the **87 tasks correct on both** the model calls fell from 40 to 18, with 64 adapter operations each. Total p50/p95 went from 236.3/1079.0 to 186.6/580.3. First p95 was effectively level at 324.2 versus 326.5. Graph p95 rose from 1110.6 to 1190.8 (six samples, p95 is the maximum). Effect median rose from 196.5 to 234.0. These are single-pass diagnostics with host variation and cold starts. No causal latency, live accuracy, cost saving or production capacity is established. Always-deep used the same number of calls and units as M8. The observed difference is tier selection.

The scripts intentionally include a careless model that guesses empty lists, announces unperformed changes, trusts the newest date and agrees with a bad synthesis. The improvement measures prevention of those particular errors. It is not a prediction of real model failure rates. Keep this corpus as a control for the next independently authorized comparison. Live inference quality, broad paraphrases, unsupported formats, outside provider receipts and deployed performance remain external checks.

On the final code and evaluator, the focused rerun passed 35 unit and 51 integration cases, including graph resume/revision/injection, scoped worker receipts, M7 controls, the M4 five-wave check and all ten M8 entry-point tests. The full sweep was not repeated after the optional-chain lint refactor and benchmark-only fixture changes. The raw evidence file SHA-256 is `54a3590c48d66b429d9dc92f6beb047bd2822976663882dddd5d0209c90c34c6`. No push, merge, production migration or deployment accompanied these checks.
