# Memory V2 · review guide

This is an isolated review branch. The production release hold remains in effect. No provider migration, key change, new schedule or remote write is part of the work. See [ADR 004](memory-adr.md) for the admission gate, baseline and alternatives.

## Implementation and verification map

| Area | Status and behavior | Code and evidence |
| --- | --- | --- |
| Durable work | Reused. Existing intents, Bot rooms, fences, pause/cancel, bounded delegation, task checkpoints and receipts keep their authority. Read-only research workers receive no personal memory. | src/server/scale/intent.ts, src/server/bots/work.ts, src/server/agent/runtime.ts, tests/assistant.integration.ts, tests/bot-scenarios.ts |
| Working session | Implemented. A selected turn stores at most 12 ID/version pairs with the owner, workspace, room, audience revision, channel and link binding. Sessions live ten minutes. The root request is the checkpoint key when durable. Generation, work handoff and result commits validate the selection. No prompt copy or new credentials. | memory_sessions, src/server/memory/recall.ts, src/server/agent/context.ts, tests/memory-scenarios.ts |
| Episodic and semantic | Implemented. Save an episode, decision, project, preference, interest or fact. A confirmed note represents what the user reported at a specific time. Candidates need explicit confirmation. Simple subject/value conflicts abstain until edited or forgotten. A correction replaces the local value, increments the revision and records the superseded version without retaining the old text in a second store. | src/server/memory/records.ts, tests/memory-scenarios.ts |
| Procedures | Implemented as user-authored, revisable guidance with inputs, steps and a required check. The stored procedure never executes directly. | src/lib/memory-contract.ts, src/server/memory/recall.ts, procedure scenario |
| Prospective | Reused the task ledger and existing personal reminder and agenda handlers. Added exact “Task status ID” and “Task ka status ID” reads. Context takes at most eight active, unpaused commitments in scope and excludes private Bot threads. Approval state is never inferred from these rows. | src/server/agent/runtime.ts, src/server/agent/context.ts, prospective and existing reminder cases |
| Deferred work | Implemented. Only an explicit save can enter the index. Immediate lexical recall works while term extraction and optional vector generation are pending. The existing Inngest assistant clock leases at most eight jobs with two simultaneous enrichments. Source and workspace/link/room checks precede provider access and guard commit. | src/inngest/jobs/assistant.ts, src/server/memory/enrich.ts, lease and quota scenarios |
| Scoped search | Implemented. Exact cosine on 1,536-dimensional pgvector and simple-language Postgres full-text ranking over the eligible set. At most eight query terms, 24 candidates per path and reciprocal ranks with offset 60. Semantic similarity below 0.68 contributes nothing. Source authority, preference and date break ties. Deduplicate normalized values. No reranker or model judge. | src/server/memory/recall.ts, tests/memory-eval.integration.ts |
| Corrections, consent and erasure | Implemented on the actual assistant router, web settings and mobile Profile. The new clients supply versions. A stale version cannot overwrite or delete a correction. Legacy personal callers retain the previous ID-only API. Calendar preferences stay on their specialized path. | src/server/api/routers/assistant.ts, both MemoryPane.tsx components, mobile/src/client.ts, tests/bot-ui.mjs, tests/memory-scenarios.ts |
| Optional Mem0 | Existing search only, personal web/app turns with opt-in, bounded as unverified suggestions, excluded on skip, workspace, workers and linked turns. Local note deletion does not remove original messages, already delivered answers, task records or provider copies. | src/server/memory/mem0.ts and remote inference fixture |
| Live boundaries | External validation pending. No hosted embeddings, remote retention tests, Clerk accounts, real provider writes, Inngest delivery, physical phones or production database changes. Existing linked-channel restrictions and the browser sandbox stay in force. | [Bot validation](bots-verification.md), [core continuation](core-continuation.md) |

## How to review

- In a personal chat say “Yaad rakhna ki Cedar review is Tuesday”. Ask “Cedar review kab hai?” in a new chat. Compare with “Skip memory for Cedar review” or “Cedar review memory mat use karo”.
- “Remember in this chat: Project Kite is amber” is confined to that thread. A plain “Remember that …” in a direct Bot chat belongs to that private room. In a group it belongs to the current room revision. Addressed messages never grant another Bot access to private history. Use Settings or Profile to add a shared note deliberately. A personal shared note is visible to private Bots and authorized linked primary chats, never groups.
- Open **What Hedwigs remembers**. Edit an existing record without changing its audience. Leave it tentative to exclude it from search, or confirm it. Set a seven or thirty day lifetime or retain until forgotten. Semantic indexing is off by default. Enabling it consents to sending this note and eligible future queries to the configured embedding service. A workspace note is personal to its author in that active workspace. Project notes can be scoped to the project chat. There is no new organization-wide shared knowledge store.
- For a reusable report choose **procedure** and enter “Weekly figures | Group by project | Verify totals”. Instructions about transferring money, granting approval and sending messages are unsuitable memory. The approval gateway still requires the exact current proposal.
- Forget removes the note and index via cascade. A hashed source key remains to prevent stale extraction from recreating it. The original chat is separately managed. New memory-derived answers are marked by message ID to keep them out of future model history and rolling summaries. Neither an old transcript nor pre-existing summaries can be guaranteed to have forgotten information the user previously typed.

## Data and safety limits

- The storage mapping is additive. New rows use scope v2 with a companion memory_index row. The memory_authorized view rechecks the original user-message digest, owner, channel link and external binding, actual workspace membership ID, and Bot room state. Account replacement, expiry, source disappearance and audience revision changes invalidate old selections. An unavailable row can still be removed by the owner without showing its content. Room revisions include renames and grant changes, so an edit may conservatively retire otherwise useful notes.
- Enrichment claims expire after 45 seconds. A duplicate ticket cannot start twice. Jobs stop after three attempts. The sweeper removes up to 200 expired sessions and 100 expired notes per invocation. Expired content is excluded before cleanup. Existing billing counters reserve the embedding metric before provider access. Failed attempts can consume quota. Neither external billing nor exactly-once inference is guaranteed after a process crash. Embeddings use the configured text-embedding-3-small adapter with no SDK retries, 750 ms query and 1.8 s indexing abort signals. Provider or quota failure falls back to lexical search.
- The per-owner new-note cap is 500. Over-limit legacy sets abstain instead of silently truncating conflict checks. Settings list at most 512 entries. Local facts are capped at approximately 3,600 serialized bytes in Hedwigs and 2,200 in a Bot room. These conservative bounds count bytes. Token usage is unknown. The existing Bot prompt ceiling and root execution budget still apply. Memory-bearing responses are buffered for validation, so they may appear later than ordinary streaming text.
- Only explicit user notes are indexed. There is no automated fact promotion from mail, tool output, other agents or a prior assistant message. The content filter catches common injection and secret patterns. It is heuristic and cannot certify arbitrary multilingual text safe. Typed source and authorization checks remain necessary. Subject matching handles simple declarative patterns and cannot resolve all paraphrases, relative dates, negation or disguised conflicts. Use explicit corrections and expiry for changing facts. Unknown remote facts remain fallible. No similarity score establishes truth.
- Existing task and Bot execution budgets and cancellation apply alongside session validation. In-flight calls cannot be unsent. A revoked selection blocks new result commits, and an already delivered response remains a transcript record. Group support is still owner plus Bots. There is no new shared-team membership or specialist linked channel.

## Rollout and rollback

1. Keep the old release held. On a disposable copy, check pgvector and run the additive Prisma migration 20261230030000_memory after the Bot migration. Existing settings and calendar rows are unchanged. No automatic vector backfill is run. Only an explicit edit can enroll an older note.
2. Validate startup readiness, legacy history, role boundaries, revocations and replay tests. Deploy compatible readers and workers together only after separate review. Older settings readers are unaware of V2 audiences. Do not allow a mixed rollout serving V2 data from those readers.
3. Before admission and with writers stopped, prisma/rollback-memory.sql can remove an empty installation. It refuses saved notes, working state, replay guards or message provenance. After admission preserve the schema and data, stop new work and forward-fix with scope-aware readers. An old binary over populated V2 data is unsafe. Test a restored copy before any separately authorized production decision.


## Reproducing this review

Use a private disposable PostgreSQL server with pgvector installed, the existing lockfiles, generated Prisma client and a shell with the repository's node_modules/.bin on PATH. The test bootstrap now requires pgvector. The earlier real-array substitution cannot execute the cosine operator. Use an unused loopback test database name for every bootstrap. The Next build uses the documented non-routable public fixture from bots-verification.md. Run in a checkout without real credentials or .env files.

~~~bash
export W=$(mktemp -d)
export TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55463/hedwigs_testmemoryreview
export NEXT_TELEMETRY_DISABLED=1
node scripts/test-database.mjs
vitest run --maxWorkers=1
vitest run --config vitest.integration.ts --reporter=verbose --testTimeout=60000 --hookTimeout=60000 --no-file-parallelism
node tests/vector.mjs
node tests/verified-copy.mjs
node tests/bootstrap.mjs
tsc --noEmit
SKIP_ENV_VALIDATION=1 next lint
(
  export SKIP_ENV_VALIDATION=1 DATABASE_URL="$TEST_DATABASE_URL" DIRECT_URL="$TEST_DATABASE_URL"
  export NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk
  next build
  node tests/standalone.mjs
)
SCREEN_DIR="$W/screens" node tests/browser.mjs
SCREEN_DIR="$W/screens" node tests/bot-ui.mjs
(
  cd mobile
  export CI=1 EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1
  npm run typecheck
  npm test
  node_modules/.bin/expo export --platform web --max-workers 1 --output-dir "$W/expo"
  npm run export -- --output-dir "$W/native"
)
EXPO_WEB_DIR="$W/expo" SCREEN_DIR="$W/preview" node tests/expo-preview.mjs
~~~

For a short loop on a new fixture use the integration command with `-t 'memory V2'`. The mobile service test authenticates synthetic requests through the real tRPC memory router. The UI harness mounts the production components with local callbacks, React Native Web and synthetic navigation. The seven-turn test drives the chat handler, database and completion callback with a deterministic responder that only echoes selected evidence. These checks do not establish live model quality.

The evidence archive includes the paired load scripts under experiments. From the repository root with both revisions available, copy those scripts into a fresh private W directory, export W and TEST_DATABASE_URL as above, then run `bash "$W/verify-load.sh"` without competing builds. It creates unique suffixed databases, exports both Git trees with shared dependencies, and inserts only synchronization barriers outside measured rounds. The profile itself, SQL counter and reducer must match both trees. The second pair reverses which version runs first. The final quality run uses the same frozen question list as the archived predecessor. For an isolated predecessor repeat, copy experiments/baseline/tests/memory-base.integration.ts and experiments/fixtures.ts as tests/memory-base.integration.ts and tests/memory-fixtures.ts in an af8a63b export, bootstrap a new fixture and run that integration file only.

## Checkpoint and regression evidence

The measured code checkpoint is 81f096bb723d67c17ba6d7a15c4179ee2cd00d1c. Its changes follow 8e42fd9 for admission and frozen labels, ee5e458 for runtime, 84e16a4 for UI and 8867cd9 for scenario coverage. The packaging commit changes documentation only.

| Gate | Observed result |
| --- | --- |
| Root checks | TypeScript exit 0, Next lint exit 0 with no violations, optimized build with 33 static pages, standalone health 503 on missing memory schema and 200 after applying it |
| Unit | 3,603 passed across 60 files |
| Integration | 1,127 passed across four files in 661.53 seconds, including 18 Memory V2 cases and the existing approval, recovery, connector, linked-channel and Bot checks |
| Data | All 33 migration ledger entries completed on the local bootstrap. Repeat startup refused a populated schema. Verified copy of 136 synthetic rows in 39 legacy tables, vector isolation, populated rollback refusal, empty rollback and reapply passed. |
| Web | Chromium desktop and phone layouts passed the original browser suite and the Bot plus memory scenarios with reduced motion and overflow checks. |
| Expo | Typecheck, eight client tests, offline web and iOS/Android exports, Chromium Expo preview and actual mobile memory component checks passed. |
| Task sequence | Seven persisted replies matched the expected evidence or abstention after cross-session recall, skip, edit, irrelevant query, conflict, resolution and forget. A separate mobile integration round trip verifies both versioned edits and stale deletion rejection. |

An early run revealed that generic “remember” handling intercepted the existing calendar grammar. Structured hours requests now keep their stricter original path. Missing workspace membership returns no notes and cannot delete personal preferences. The privacy test now inspects nested SQL template strings as well as the outer query, retaining both the required memory lookup and the prohibited receipt lookup checks. An initial heavily loaded Chromium run hit a request-ID mismatch during the slow request fixture. The unchanged original suite passed on rerun. Metro needed the shared library in its watch folders for production exports. The full integration gate above was run after the fixes.

## Evidence selection results

Fresh loopback PostgreSQL 17.12 and pgvector 0.8.0, JIT disabled, Node 24.22.3, a shared four-vCPU quota and 16 GiB memory limit. The primary fixture uses the same 30 English, Hinglish and Devanagari questions, 24 relevant evidence references, eight no-answer cases, 25 topical records, 250 unrelated records and a foreign owner. One measurement per question and variant, nearest-rank percentiles. The separate af8a63b archive reproduced the legacy quality numbers before development.

| Selector | Exact sets | Micro recall@3 | Micro precision@3 | Irrelevant hits | Correct abstention | p50 / p95 ms | Top-three text JSON bytes | Query embedding calls |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Disabled | 8/30 | 0% | undefined | 0 | 8/8 | under 0.01 / 0.04 | 60 | 0 |
| Legacy keyword | 20/30 | 83.3% | 74.1% | 7 | 4/8 | 2.11 / 7.25 | 826 | 0 |
| Scoped lexical | 26/30 | 83.3% | 100% | 0 | 8/8 | 6.43 / 12.18 | 590 | 0 |
| Scoped fusion | 30/30 | 100% | 100% | 0 | 8/8 | 26.69 / 42.14 | 688 | 28 mock |

The disabled control is a no-op. These are selection timings including local DB calls and the mock adapter, excluding any real model, network and response rendering. Text bytes are totals across questions including empty arrays. With provenance the full returned projections were 4,300 lexical bytes and 5,138 hybrid bytes. These and call counts are cost proxies. Actual tokens, cache hits and model charges are unknown. Enrichment made 22 separate mock document embeddings. No provider operation was performed.

The comparison against legacy includes provenance controls. The fixture supplies the expiry and tentative status unavailable in the legacy schema, keeps a hostile legacy row and presents the same unresolved city conflict. Lexical and hybrid use identical scoped records. The four added hits use a small synthetic dictionary that maps related expressions to known topics. This demonstrates the vector contract and the tradeoff on these labels. It cannot predict recall for natural embeddings or arbitrary paraphrases. The temporal case scores whether both dates reach context, without judging an LLM's ordering of them. Lexical remains the default. There is no evidence here for a paid reranker or automatic indexing.

Early profiling of the 275-note fixture exposed a nested loop with 6,576 discarded join pairs and 22,024 shared buffer hits. Separate authorized indexed and legacy branches with UNION ALL avoided repeated source validation of unrelated legacy rows. A separate diagnostic saw 107 shared hits and the packaged final query plan saw 166 on the fresh quality database. Buffer counts depend on statistics and cache state. The benchmark uses the actual parameterized retrieval path. The plan script substitutes one synthetic owner and query for diagnosis only.

## Matched reminder controls

Same host, isolated databases, af8a63b versus 81f096b. Both revisions handled the same eight waves at concurrency six per round. Replayed requests share an idempotency key in pairs. The harness checks the returned answer, durable task count, identity and time. No real inference, notifications or model calls ran. Two passes each included a forward and reverse-order pair. The table pools every uninstrumented main round across those passes. Rates count completed logical reminders per elapsed second including drain. Triples are HTTP p50 / p95 / p99 in milliseconds. Each first-use round is measured in an imported process.

| Mode | Requests / distinct tasks per build | Before → after tasks/s | Before ms | After ms | Queue p95 ms before → after |
| --- | --- | --- | --- | --- | --- |
| First replay | 192 / 128 | 33.44 → 37.72 | 61 / 223 / 352 | 62 / 195 / 270 | 98 → 58 |
| Warm replay | 576 / 384 | 30.15 → 29.48 | 87 / 191 / 249 | 93 / 193 / 263 | 86 → 76 |
| Warm unique keyed | 576 / 576 | 40.53 → 31.16 | 98 / 237 / 397 | 126 / 387 / 492 | 98 → 135 |
| Legacy unkeyed | 576 / 576 | 23.57 → 40.53 | 103 / 971 / 3301 | 106 / 270 / 1422 | direct |

All 384/384 warm replay outcomes persisted once per revision. Warm replay throughput moved in opposite directions in the two passes, 27.31 → 31.84 and 33.64 → 27.45. The same-host comparison is more useful than comparing with earlier-stage absolute rates on another Postgres version. The distinct-key path was slower in both main passes, 36.40 → 30.28 and 45.72 → 32.09. This is an observed performance concern even though the main replay case remained close. No latency or cost SLA is established.

Separate SQL-instrumented pairs reported identical statement categories and counts for 96 unique keyed requests, 1,254 statements on each build including fixture checks. For 96 replay requests the totals were 1,036 and 1,031 with only the uncategorized SELECT bucket different. There were no memory queries on the measured reminder path. The largest accumulated query times on the distinct-key path were advisory locks 513 and 514. Lock 514 accumulated 2,238 → 3,287 ms across concurrent requests, lock 513 accumulated 3,044 → 3,068 ms. These times overlap. The chat route, morning admission, claim, morning completion, worker, reminder preparation, profile, counter and reducer files are unchanged. The memory compiler is bypassed for this path. No authorization, persistence or locking checks were removed to improve a benchmark.

Two additional timing controls are kept separate from the main samples. In a position swap with V2 in process A, predecessor in B, warm distinct-key rates reversed to 58.93 → 80.17 tasks/s, and replay was 75.62 → 74.53. A same-code control ran V2 against itself. Distinct-key rates were 69.16 versus 62.37 and replay was 43.59 versus 33.19. Each arm had 144 distinct-key tasks and 96 warm replay tasks. Both controls passed the same correctness assertions. These data show substantial machine and run variation. They cannot rule out a smaller regression or support a causal speedup claim. Use a stable dedicated runner for a release decision.

The paired scripts in the archive use A for af8a63b and B for 81f096b except in the explicitly labeled swapped and identical-code controls. Run verify-load.sh first, then repeat.sh, aggregate.sh and control.sh under the same shell environment with a fresh W directory and isolated loopback database prefix. The repeat script separates SQL profiling from the two main timing passes. Run plan.py from the repository root and pipe its output to psql connected to the disposable quality database for the read-only diagnostic. The archive also includes each raw round and per-variant score. No surprise data copying or live provider work is needed to reproduce these checks.

## Final acceptance · same-turn spoken corrections

Baseline f71dece6cb8bbbefa6f6401719678dfa7794253e was clean. Both new direct Bot scenarios initially failed. The saved note still contained “glitter”, a topic-free question returned no evidence and naming the kit brought the retracted word back into the model prompt. Other correction tests edited a previously saved record in a separate operation.

- In tests/bot-scenarios.ts the two **voice transcript** cases submit fictional English and Hinglish text to POST /api/chat with real request IDs and a Bot audience. They run the durable worker, retrieve the result via GET and compare the persisted assistant message. The model stub echoes every selected evidence value. It receives no expected answer. “Remember that Solstice kit is glitter, no, scratch that, only ribbons and paper stars” now yields “Solstice kit is only ribbons and paper stars” for “What did we settle on?”. “Yaad rakhna ki Solstice kit mein glitter, nahi, woh hatao, sirf ribbons aur paper stars” yields “Solstice kit mein sirf ribbons aur paper stars” for “Toh kya decide hua tha?”. Both also check named recall, a different Bot, a different workspace including a denied room request and wrong-workspace deletion, and both questions after owner forget. The original transcript remains intact. No withdrawn word reaches the worker prompt and no send is requested.
- In tests/memory-scenarios.ts two primary chat cases inspect the real context passed to the streaming stub. They cover a thread-only correction, a matching decoy in another scope, a new chat, intervening user input, skip, forget, expiry, repeated or uncertain changes, and raw input containing a secret or send request. Only the synthetic transcripts were supplied. No speech recognition, live model interpretation or provider behavior was tested.
- src/server/memory/records.ts accepts a narrow explicit correction in an existing save command. A simple subject with “is”, “are” or “mein” can be followed by one “scratch that” or “woh hatao” reset and an exclusive “only” or “sirf” replacement. Both original and projected text must pass the safety filter. A recognized reset without a clear replacement asks for a restatement. Other phrasing still follows the ordinary explicit-note path. There is no passive extraction or retroactive rewriting.
- src/server/memory/recall.ts resolves a small set of topic-free decision questions only against the preceding user turn in the same conversation within ten minutes. The current server message ID, original digest, parsed correction, account, room and existing authorized, unexpired, non-conflicting evidence must agree. Missing or ambiguous matches abstain from local selection. The primary context also skips remote suggestions for those questions. Normal named queries retain scoped retrieval. Forget removes local memory and the index while retaining the separate transcript. No schema, UI or permission change.

Reproduce with the fresh local database instructions above, using the following filter for the bounded integration pass. Substitute the filter 'voice transcript' to run only the four new cases.

~~~bash
vitest run --config vitest.integration.ts --testTimeout=60000 --hookTimeout=60000 --no-file-parallelism --reporter=verbose -t 'memory V2|persistent Bots|saved (memories|memory)|recalls an older|personal memory|remember that|without memory|forget|approval|permission|working hours require'
~~~

On a fresh PostgreSQL 17.12 database with pgvector 0.8.0, all 53 selected integration tests passed in 86.60 seconds, including all 22 labeled Memory V2 cases and the four new cases. The filter skipped 1,078 unrelated tests. All 3,603 unit tests passed in 74.02 seconds. TypeScript and Next lint exited zero. The earlier full integration, build, browser, device exports and reminder performance figures above belong to the predecessor. This bounded pass changed server-side note handling and tests, and did not rerun those broader gates.
