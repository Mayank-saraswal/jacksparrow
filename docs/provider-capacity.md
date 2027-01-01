# M5 · Provider capacity and usage

> Initial implementation and historical measurements at `acd0783`. The [M5 acceptance follow-up](provider-gateway-acceptance.md) supersedes the adapter inventory, connector bucket selection and write-only performance check below.

Local review based on `cfc3f47628696319bb9797f6c001734af30e643e`. Keep the release hold. No production connection, inference, account, billing or queue change is part of this exercise.

## Decision and baseline

The existing scale limiter held a generation or report as one model operation. The SDK can make multiple generation calls and tools can make more than one read. Successful streams stored a total on a turn, so earlier attempts, partial cache details and abandoned reservations disappeared from that measure. The initial two M5 integration tests reproduced two gaps on M4. The keyed chat made one mock call on a concurrent replay and exposed no accounting breakdown. A native Headers HTTP date 95 seconds out produced only about 30 seconds of cooldown.

Keep Postgres as the shared admission point. The existing task, intent and effect state machines remain the retry and authorization authorities. No extra inference, model selection, independent retry queue, per-Bot process or connection pool. Sources include the installed `ai@6.0.206` and `@ai-sdk/openai@3.0.71` contracts, the SDK [step lifecycle](https://ai-sdk.dev/docs/reference/ai-sdk-core/generate-text) and [stream callbacks](https://ai-sdk.dev/docs/reference/ai-sdk-core/stream-text), [Retry-After](https://www.rfc-editor.org/rfc/rfc9110#section-10.2.3), [Postgres transaction locks](https://www.postgresql.org/docs/17/explicit-locking.html#ADVISORY-LOCKS) and [safe retry semantics](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/). Operator limits below are local guardrails. No commercial quota, price or cache hit rate was inferred.

## Execution contract

* `src/server/scale/scope.ts` propagates the authenticated actor, workspace, root, run, step and cancellation through asynchronous calls. Nested maintenance calls cannot swap the owner. In `worker.ts` one accepted turn keeps the same root across retries, reconnects and all of its Bot children. Graph runs share their work task. Approval dispatch and later receipt checks share the approval task. A newly authorized task has its own budget. External capability, account and proof checks still run in the application.
* `prisma/migrations/20270101020000_capacity/migration.sql` extends existing slots, capacity and intents. One `admit_attempt` call takes transaction advisory locks in provider then root order. No network I/O under either lock. Admission checks account lifecycle, workspace membership and for durable work the current state, revision, validity and lease where applicable. The turn additionally checks grant snapshot, room and linked identity. Deferred indexing checks the current authorized memory version and job attempt. No admission during a cooldown, after expiry or revocation, or over budget. Only one probe can reserve after a cooldown. A reserve by itself grants no permission.
* `src/server/scale/capacity.ts` settles the slot and circuit in one conditional statement. Only a live unclosed slot may settle once. Older successes cannot close a newer circuit. A concurrent longer quota response can extend the block. The breaker remains per tenant and provider. Quota trips immediately, three consecutive server or timeout failures trip after a 30-second minimum, and one probe owns a generation for up to 90 seconds. Provider delays accept integer seconds, RFC dates, native Headers and SDK responseHeaders. Shared retry suggestions are capped at a day, with up to 499 ms of jitter. Adapter-specific GitHub reset and job-board retry windows remain attached to their own watches. No automatic retry of writes. Busy turns have a short status via GET /api/chat. Web and Expo use fixed text for this state. A pending receipt takes precedence over a capacity notice. Retry policies stop exhausted or out-of-window work.
* A refused operation never calls its adapter. A failed preflight settles as skipped with no token hold. Every admitted invocation spends an attempt. Abort is passed where supported and checked before dispatch and again before returning data. A stopped or timed-out invocation can still be running remotely. Capacity stays held through the original 90-second deadline. `trimSlots` closes up to 500 abandoned slots with unknown dispatch and retains the original hold. Bounded cleanup removes seven-day-old slots. Reservations ending after the fence cannot replace the outcome. Only the M2 receipt mechanism can declare external success. No slot is a permission or write receipt.
* Counts are application-level adapter or SDK step attempts. They include unsuccessful invocations. They cannot identify transport retries inside an opaque provider, prove bytes reached the vendor, guarantee hard upstream termination or represent an invoice. In particular, SDK validation can fail before network I/O. A provider callback may include tool time. Unavailable telemetry stays unknown. Earlier plan entitlements still govern logical actions separately. The Bot monthly reservation follows capacity admission and precedes generation. A cooldown does not charge another Bot plan action.

| Scope | Active per provider | Starts in 60 s per provider |
| --- | ---: | ---: |
| Global | 12 | 1,200 |
| Workspace or personal tenant | 4 | 400 |
| User | 2 | 240 |
| Bound account or owner fallback | 2 | 180 |

An account binding is hashed, including its grant revision where supplied. Without an account binding the user is the conservative local bucket. Different users of a single service credential share the global bucket. Independent tenants can proceed during one tenant's cooldown. Caps limit noisy actors. M4 provides queue ordering and progress. Capacity refusal does not guarantee a reserved share or a strict FIFO service time.

| Root | All reservations | Model steps | Embeddings | Other operations | Token units |
| --- | ---: | ---: | ---: | ---: | ---: |
| Default | 48 | 18 | 6 | 36 | 1,048,576 |
| Work task | 96 | 40 | 6 | 64 | 2,621,440 |

Limits apply over retained slots and include retries and children. The first limit reached wins. Before dispatch the application holds 131,072 units per generation or at least 16,384 for an embedding. Batch embedding raises the hold for a larger input. Complete observations replace that hold, even when larger. Missing usage keeps the full reservation. This bounds admissions under an explicit planning allowance. It cannot promise an upper bound on vendor charges or tokenization for an arbitrary model override. Existing output, tool, depth, lease and retry limits still apply. No provider fallback is introduced.

## Coverage and limits

| Covered application path | Evidence and boundary |
| --- | --- |
| Chat, linked turns, reports, graph and Bot workers | `agent/runtime.ts`, `agent/workflow-runner.ts`, `bots/work.ts`, `scale/model-attempt.ts`. Charge each SDK step, consume its own usage once, use total usage only for a single step lacking a step report. No SDK retries. Deterministic requests do not reserve inference. |
| Mail and Calendar | `mail/provider.ts` network lookups, `scale/mail-page.ts` page and detail, `agent/tools.ts`, `agent/brief-sources.ts`, Calendar availability and conflict checks, `agent/pending.ts`, `agent/execute.ts`, `calendar/google-event.ts` and both receipt readers. Gmail hydration uses windows of two. Local search and checkpoint hits consume no provider slot. Calendar evidence requires bounded distinct event IDs and dates. A verified write may have several distinct receipt reads. Missing admission before a send blocks dispatch. A failure after the call leaves receipt verification in control. |
| Other generation and indexing | `app/api/draft`, `server/{summary,style,triage,embeddings}.ts`, `memory/enrich.ts`, search and corresponding Inngest job callers. The summary validation retry is separately metered. Triage relies on durable job retry. Memory defaults, consent, freshness, deletion and final write gates remain in force. |
| Scheduled public checks | `inngest/jobs/assistant.ts` and `agent/releases.ts`. Each public release and fallback visibility fetch, and the job-board read, gets its own admission. An adapter-specific backoff remains local to the watch. |
| Outside this ledger | Standalone non-assistant mailbox operations, linked message transport, OAuth/token refresh, backend sync/backfill transport, third-party internal calls and other adapters such as enterprise helpdesk, cloud inventory, Docs and CI readers remain on their own existing controls. Do not interpret this sample as every connector call or spend for the entire product. Unkeyed ancillary requests do not acquire chat idempotency. Real retries, streaming interruptions, host quota and pricing still require separately authorized validation. |

## Reading the numbers

`GET /api/chat?metrics=1` returns owner and workspace scoped aggregates from `scale/metrics.ts`. Inputs are bounded to 1,000 recent rows per source. Usage and turn samples cover 24 hours. The first claim is retained alongside up to three claim times. A legacy turn can only expose its earliest known start. Provider operation and outcome buckets use bounded names and include latency and lock wait percentiles with counts. Attempts with unknown dispatch are separate. Tool starts are logical and can include cache hits. Do not add logical starts, the preexisting turn token counter and provider usage together. `agent/task-trace.ts` exposes bounded task attempt detail to the internal owner-authorized trace only.

`scale/usage.ts` takes only nonnegative token counters. A total is reported or derived from complete input and output. Reasoning is contained in output. Cache read, cache write and uncached counts are input detail. Absent counts are omitted. Contradictory totals are discarded. No provider response body, prompt, email content, credentials, exception text or reasoning text is copied to the ledger. Model, account, run and step keys use opaque digests. Identifiers are excluded from aggregate metric dimensions.

Optional `HEDWIGS_ATTEMPT_RATES` accepts a strict JSON object with positive integer `version` and up to 64 `rates`. Supply a new version for any change. Each row needs `provider` and `route` (direct, gateway or connector). Generation and embedding require an exact `model`. Token rates `input`, `output`, `read`, `write` are integer USD micros per million tokens. `perAttempt` is USD micros per adapter invocation. A flat input rate applies to all input unless explicit separate cache rates require a complete partition. Missing, ambiguous or incompatible rates yield null. Numbers are rounded up to a whole micro per invocation. Use only verified deployment-specific rates. No rates were configured outside synthetic fixtures.

`estimatedMicrosPerSuccess` divides the sample's estimated spend, including failed and retried attempts, by distinct successful roots with provider attempts. It stays null on unknown pricing, incomplete or unmatched roots, a full sample window or no success. It deliberately omits free deterministic roots from the denominator. Job, compute and billed costs are independently unknown. The synthetic price test checks a measured failed attempt followed by success and then an unreported failure. No cost estimate is shown as a user charge.

## Migration and rollback

1. Keep rollout paused. Measure locks, table sizes, query plans, configured prices and real provider quotas separately. Index creation on an active table can block writers. Schedule a bounded maintenance window and test against an authorized copy before any migration.
2. Drain workers and quiesce ingress. Apply the additive migration before switching application versions. Avoid mixed writers during cutover. The health route requires the new admission function. Old rows keep nullable metering fields.
3. Prefer keeping the additive fields if reverting application code. If a database rollback is required, stop traffic and wait for active and uncertain operations to drain. `prisma/rollback-capacity.sql` refuses live reservations. It drops M5 metering fields and the trigger, retains legacy slot outcomes and leaves M2 effect receipts intact. Export any required aggregate evidence first. A database rollback cannot undo a provider action.

## Verification map

* `tests/assistant.integration.ts` contains eleven focused cases prefixed `M5`. The first reproduces a lost response through duplicate POST, two simultaneous workers, replay and authenticated metrics. The SDK step test checks tool usage, cache counters, a private canary and aggregate deduplication. The retry cohort checks reported failure costs, success and abstention on unknown usage.
* The concurrent reservation tests cover separate owners, a shared workspace and account, active and rolling limits, simultaneous child providers, duplicate settlement, transaction rollback and orphan expiry. Two database contenders share Postgres. They simulate replicas without a live cloud deployment.
* The delayed response, cancellation, backoff and circuit tests cover a late success after quota, overlapping cooldowns, native and SDK headers, three 503s, a single probe, revoked membership, preflight rejection and an aborted result. The durable worker checks delayed re-entry and its deadline. The effect test distinguishes no dispatch from one mock Gmail write and two receipt reads. Existing M1 to M4 proof, unknown outcome, cancellation, revocation and recovery tests remain separate.
* `tests/bot-scenarios.ts` checks the last monthly action and per-user quota isolation. `src/server/scale/usage.test.ts` checks malformed usage and price tables. `tests/browser.mjs` and `mobile/test/client.test.mjs` check busy copy without private error text. `tests/vector.mjs` checks active-slot rollback refusal, preserved outcomes and reapplication.
* Two earlier test failures exposed fixture coupling. Calendar tests reused a single synthetic account beyond the new 60-second limit. Successful fixture slots are now isolated after each such case. The concurrent rolling-limit test still fills the bucket. Separately, four July calendar approvals were already expired against the January database clock. `bookingWeek` advances by whole weeks preserving the intended local weekday, interval and consent window. No live clock or approval checks changed for these tests.

## Reproduction and controls

Fresh local Postgres 17 with pgvector, no external providers or inference. Use a different empty `hedwigs_test*` database per run and the repository's synthetic fixture setup. The browser and standalone checks use their local test servers. The full integration run used the following complementary groups to keep earlier shared fixtures out of each other's quota windows.

```sh
# One fresh TEST_DATABASE_URL for each pattern. Run setup once per database.
node scripts/test-database.mjs
p='[Cc]loud|[Cc]alendar|[Hh]old|[Ss]lot|[Hh]our|[Oo]pening|[Ss]ummary|[Cc]hat'
pattern="^.*($p)"   # second fresh database uses pattern="^(?!.*($p))"
vitest run --config vitest.integration.ts --reporter verbose --no-file-parallelism \
  --testTimeout=180000 --hookTimeout=60000 -t "$pattern"
# Independent focused run on a third fresh database, including optional idle load
HEDWIGS_BOT_PROFILE=loopback vitest run --config vitest.integration.ts \
  tests/assistant.integration.ts --no-file-parallelism --testTimeout=180000 --hookTimeout=60000 \
  -t 'M5 |scale provider caps|roster atomically|roster respects quota|bot load and idle registry|evaluates v1 synthetic|selected hold checks only|rechecked hold keeps|single opening survives|replacement hold survives|M4 brief read probe'
```

The two partitions passed 622 and 621 tests respectively. Each pass list exactly matched the other's skip list by test name including multiplicity. All 1,243 ran, including all eleven M5 cases. The optional focused run passed 21/21. Roster initialization at 100, 1,000 and 10,000 unrelated idle identities and 73 deterministic status requests made zero model calls. Eight fast and eight strong single responses made eight mock calls each. Eight two-Bot responses used sixteen. This exercise overlaps other test suites and is a correctness check only.

Other checks passed 3,610 unit cases, nine Expo client tests, both TypeScript checks, lint with synthetic environment validation settings, the production build, Chromium desktop and mobile-width, Bot UI including Expo web and privacy UI. The database checks exercised 38 migrations with second bootstrap refusal, pgvector, rollback and a verified copy of 136 synthetic rows across 39 tables. Physical devices, vendor invoices, provider-specific cache behavior, hosted Inngest and remote database latency are outside this evidence.

### Matched local measurements

`Hedwigs-m5-benchmark.zip` and `Hedwigs-m5-evidence.json` accompany this local commit. Identical synthetic M4 inputs, four pairs of fresh databases, alternating first mover by pair and by round, seeded shuffled scenarios and 4 vCPU quota. Each process ran seven rounds of ten conversations. Percentiles below are nearest ranks in milliseconds. First batch means ten decisions per process, only four individual first decisions per side. No HTTP network or real model latency is represented. The chat route, authorization, actual durable worker, mock provider, receipt state, owner trace and denial to an unrelated user are included.

| Observation per revision | M4 p50 / p95 / p99 | M5 p50 / p95 / p99 |
| --- | ---: | ---: |
| Approval preview, 280 | 84 / 207 / 480 | 86 / 189 / 410 |
| Complete decision, 280 | 216 / 546 / 889 | 232 / 589 / 846 |
| First batch, 40 | 281 / 588 / 703 | 327 / 650 / 846 |
| Subsequent decisions, 240 | 207 / 521 / 889 | 217 / 506 / 809 |
| Executed subset, 56 | 294 / 546 / 1,119 | 333 / 809 / 926 |
| Keyed model POST, 96 | 42 / 164 / 752 | 43 / 171 / 842 |
| Model result including replay, 96 | 257 / 1,111 / 1,405 | 213 / 621 / 1,254 |

* Both revisions matched 280/280 expected states and full previews with zero false accepts or false rejects. Each made 56 simulated sends and 56 conversational SDK calls. A pending answer cannot authorize an effect. SQL statement count fell from 16,209 to 15,983. Runner CPU rose from 56.51 to 59.44 seconds. Serial throughput fell from 3.90 to 3.71 decisions/s. The median paired difference was +15.73 ms, 125 of 280 cases faster. First-mover p95 rose from 514 to 669 ms while second-mover p95 fell from 560 to 477 ms. The per-pair p95 moved in each direction twice. These observations leave a cold tail risk. The previous M4 run's absolute timings are not an interchangeable control.
* Both revisions returned all 96 distinct model results under two competing workers per key and replay. There were 96 SDK calls and 4,032 fixture-reported total tokens per revision. M5 matched all 96 attempts and all reported totals in its new ledger. No breakdown or price was supplied. Estimated and billed cost remain null. Throughput at concurrency two rose from 5.68 to 6.85 results/s, query count fell from 5,575 to 5,001 and runner CPU fell from 18.46 to 15.62 seconds. Queue p95 ranged from 43 to 201 ms across M4 processes and 43 to 72 ms across M5 processes.
* M5 replaced a multi-query, interactive provider reservation with a single guarded statement. The matched samples removed 152 explicit transaction pairs and 152 client-side lock calls. They also added separate admission and settlement for each of the 56 writes. In the database profile, including both workloads and setup, 208 provider admissions consumed 1,171 ms total and settlements 89 ms. Per-pair write lock p95 ranged from 0.30 to 2.88 ms. These waits cannot explain the entire tail. Do not add nested lock times to SQL totals.
* Two independent process runs per revision, ordered M4, M5, M5, M4, checked the real shared limiter. Every one of twenty waves of eighteen distinct owners admitted exactly twelve and refused six on each revision. All 240 granted slots per side settled. First-wave admission p50/p95/p99 was 211/769/800 for M4 and 208/341/358 for M5 (24 per side). Subsequent admission was 95/239/307 and 40/110/177 (216 per side). Subsequent refusal was 185/565/621 and 79/218/250 (108 per side). Measured M5 lock acquisition on grants remained material under saturation at 105/228/253 ms initially and 26/80/121 ms subsequently. Three separate cold mixed bursts exercised the stricter 12 global, 4 tenant and 2 account caps, plus rolling refusal and a healthy account. The 60 granted slots had 18/151/174 ms lock time. Refusal latency includes waiting for the guard. The lock measurement includes acquisition overhead on grants only. Keep the global guard until evidence supports a partition that preserves exact aggregate limits.
* The standalone first request hit its eight-second timeout twice with other heavy tests running. An isolated run of the unchanged check passed, refusing the missing capacity schema with 503 and serving 200 with all migrations. Cold readiness under contention remains a rollout risk.

### Follow-up on slower successful writes

Two additional order-swapped pairs isolated 48 explicit English and Hinglish approvals per side. All 48 per side matched the expected preview and result, each with one mock send, zero SDK calls and no retries. Complete p50/p95/p99 moved from 367/660/956 to 378/843/912 ms. The worker alone moved from 118/196/273 to 129/268/382 ms. Mean end-to-end increase of 44.7 ms comprised 21.5 ms before the worker, 19.3 ms in it and 3.9 ms in trace checks. The two new queries were the only increase in SQL counts, from 4,229 to 4,325. The Prisma query observer recorded 378 ms across 48 admissions and 162 ms across 48 settlements, an average of 11.25 ms combined per send. Per-process p95 lock acquisition was below 0.6 ms here. Other time varied across shared task, transcript and audit queries. Server statistics can evict entries, so the counts above come from the client and slot assertions.

The write regression is a real observation. Part reflects the mandatory fresh capacity check before dispatch and independent settlement after it. There is no repeated grant lookup introduced in the measured query counts. The global guard never spans these two statements or the remote operation. Combining them would hold the lock across a provider call. Removing either would lose the dispatch limit or outcome evidence. No further safe material optimization was established from these samples. Shared-host variance and small upper-tail samples limit attribution. Recheck on an authorized representative deployment before setting a latency target. No production performance or price promise follows from these results.
