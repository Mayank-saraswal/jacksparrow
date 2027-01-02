# Stage 2 • Scale and core reliability

> **Current channel policy.** The linked assistant turns and approvals documented below are historical. Telegram and WhatsApp now support [pairing and notifications only](../CHANNELS.md). Use Hedwigs chat for commands and approvals.

## Pre-change audit and implementation plan

The clean starting point is `8c8a60a335f85dbeeee7d964977982601ed0f820` on `review/chat-permission`. The full and incremental patches reproduced tree `40f511e92e4bd72c376fdf668cf50d11de584c28` in independent indexes. Original test evidence was 3,602 unit and 1,065 integration passes. The [approved specification](https://app.notion.com/p/446468bcc1728157b0b7fcd42ea78522) defers roster, advanced memory and plugins.

| Area | Already present | Remaining work or limit |
| --- | --- | --- |
| Web and Expo | Clerk identity, one-turn preview cursor and immutable approvals | POST lacks a stable idempotency key. Persist and serialize intent, atomically include the outbox and support authorized status/cancel. |
| Workers | `workflow.ts` validates typed read-only plans, dependencies, bounded replan and evidence. `assistant.ts` uses versioned leases. | Isolate slow interactive turns, checkpoint and fence results, bound retries and admission. Keep simple commands fast. |
| Provider effects | `approval.ts`, Gmail Sent and Calendar creation claims and read-back | Verify more receipts, never replay an unknown write. Recheck revocation at execution. |
| Events | Corsair account-bound cache recovery, opt-in watches and quiet-hour outbox | Recover dispatch gaps. Page through missed Gmail messages for active watches with a durable account-specific cursor. |
| Fairness | One-minute sweeper takes 200 oldest due tasks. Inngest limits active steps per user. | Stop one sender monopolizing admission, add resource budgets, provider throttling and degraded mode. |
| Reconnect | SSE topic hints plus authenticated reload | Add versioned, durable status/result lookup and client reconciliation. Keep message text out of telemetry. |
| Verification | Mock providers, disposable PG, offline web and Expo fixtures | Measure contention, retry, recovery and isolation. No credentials, paid requests, real messages, live deployments or migrations. |

## Findings before implementation

Installed Node 24.22.3, TypeScript 5.9.3, Next 15.5.19, Expo 58.1.5, Clerk Next 7.5.9, Prisma 6.19.3, pg 8.21.0, Inngest 4.5.1, Corsair 0.1.120, AI SDK 6.0.206. The installed Gmail integration exposes messages.list/get. A history.list endpoint is absent. Use bounded metadata reconciliation rather than an invented history client. See [Gmail history](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.history/list) and [messages.list](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list).

Read [Inngest steps](https://www.inngest.com/docs/durable-execution/primitives), [retry behavior](https://www.inngest.com/docs/durable-execution/guides-and-advanced/error-handling), [concurrency](https://www.inngest.com/docs/durable-execution/flow-control/concurrency) and [Temporal activity idempotency](https://docs.temporal.io/activity-definition). Separate replayable work from externally visible effects. Keep durable limits in PostgreSQL. [AWS outbox guidance](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html) requires idempotent consumers. [OWASP agentic threats](https://genai.owasp.org/top-10-for-agentic-applications-2026/) motivate isolated worker inputs, explicit scopes, injection and stale authorization tests. [Neon transaction pooling](https://neon.com/docs/connect/connection-pooling) rules out session lock assumptions. Keep LISTEN on the direct connection.

The pre-change route benchmark used 48 reminder POSTs in 8 bursts of 6 with 32 unique IDs. All returned 2xx, creating 48 tasks including **16 duplicates**. Local p50/p95/p99 were 45/169/174 ms at 96 HTTP requests/s. 687 ms CPU, 213 MiB process RSS, 7 DB connections, 357 commits and 498 changed rows across the fixture including setup of 241 competing tasks. The 16 ms sweep returned 200 rows, all for the noisy user. No model or provider calls. This measures correctness and relative overhead on one disposable local cluster.

## Review map and acceptance gates

Compare `8c8a60a..HEAD` on `review/chat-permission`. The initial plan is in `cb60a1a`, the database and runtime in `4dfaff0`, clients in `21706ea`, and fault and load tests in `bea78e3`. Tests named below are in `tests/assistant.integration.ts` unless a file is given. Local verification uses synthetic identities, messages and provider responses. **Release remains on hold.**

| Gate | Status and implementation | Verification and limits |
| --- | --- | --- |
| Request identity, double tap and lost response | Implemented. `src/app/api/chat/route.ts`, `src/server/scale/intent.ts` and `20261230010000_scale/migration.sql` accept exactly one keyed message. The unique UUID, validated payload digest, conversation, actor, workspace, channel, current connection stamp and sequenced outbox row commit in one transaction. | `scale front door`, `scale Expo loses the POST response`, `scale keyed chat`. A repeat reads the existing result. A conflicting identity or digest fails. Unkeyed clients retain the legacy synchronous path and lack request-level replay protection. Replay retention is 30 days. Two different keys are two requests. |
| Ordering and worker isolation | Implemented. `scale/worker.ts`, `inngest/jobs/assistant.ts`, `api/inngest/route.ts`. One active head per conversation in database acceptance order. Only tightly matched reminders and deterministic permission replies run inline. Other keyed messages wake a separate Inngest function. A one-minute sweep can recover a missing hint. | `scale lost wake`, `scale drain`, `scale worker resumes`. Same service deployment, separate executions. Independent chats may overlap. No guarantee of chronological ordering for a provider event that has not arrived. |
| General-turn durability | Implemented with a conservative recovery boundary. `agent/runtime.ts`, `agent/context.ts`, `scale/intent.ts` use stable in/out message IDs. Leases last 75 s, execution deadline 60 s, 3 attempts, expiry 15 min. Assertions on version, lease, actor grants and membership fence the result transaction. | `scale cancellation wins`, `scale caps tool calls`, `scale refuses changed adapter grants`. Resume generation with the original user row, rechecking authorization and preserving tool count. A read or inference may repeat. Interrupted deterministic execution, proposal tools and channel delivery require review. No automatic replay of a possible effect. |
| Planning, delegated work and scope | Already solved in `agent/workflow.ts`, `workflow-runner.ts` and `assistant.ts`. Typed dependency graph, revalidation of sources, child sessions, evidence seals, synthesis and verification. Maximum 8 nodes, depth 6, fan-out 4, 2 revisions and 20 attempts. A worker cannot delegate or inherit write tools. Added model capacity across interactive and report work. | `core graph` includes invalid evidence, loss of a checkpoint, pause, cancellation, expired lease, source changes and actual SDK tool round. A single graph advances one fenced child at a time. Independent tasks and independent account reads may overlap. The parallel read experiment does not measure a multi-model speedup. |
| Tool and model limits | Existing `agent/policy.ts`, `agent/runtime.ts`, `server/models.ts` bound schemas, step count, read-only / draft selection and access. The new worker fences each registered tool, 10 total starts across retries. Defaults remain 6 interactive steps, 26 s SDK deadline, 1,800 output tokens per interactive generation step, 3,600 for read-only report generation. | `scale selects existing model classes` exercises fast and reasoning selection and an injected attachment. `core graph` exercises tool isolation. No model name or pricing assumption changed. No new prefix cache. Live quality, token charges, provider-specific cancellation and supported model catalog require authorized live validation. |
| Approval and execution safety | Existing `agent/permission.ts`, `approval.ts`, `gmail-receipt.ts`, `calendar-receipt.ts` and `scheduled-receipt.ts` preserve one claim, exact draft revision, identity, membership, link, deadline and provider checks. New `pending.ts` verifies Calendar RSVP by read-back after update or failure and requires structured Slack channel/timestamp and Notion page/block acknowledgements. | `scale verifies an RSVP timeout`, `scale Slack and Notion`, `scale keyed chat`, `core Telegram` and v1 evaluation. A single RSVP lookup must identify one event and one self attendee. No blind retry. Acknowledgement is weaker than downstream delivery. Legacy adapters without a reliable independent receipt still need manual reconciliation after unknown writes. |
| Event intake, replay, dead letters | Implemented. `api/webhooks/corsair/route.ts`, `scale/outbox.ts`, `inngest/jobs/sync.ts`. Load at most 20 account-matched references. Dedupe by entity revision and account generation. Dispatch with a stable event ID and 90 s claim, 6 attempts, jitter, stale version checks and terminal dead state. Reload the entity on invocation. No email payload in step history for loading. | `scale durable sync outbox`, `filters webhook ownership`, webhook and replay cases. The SDK writes its cache in a separate transaction. A crash between that commit and enqueue can still depend on redelivery. Delivered means accepted by Inngest. Its own job retries and exhausted-retry alert cover later failures. |
| Missed Gmail events | Implemented behind default-off `HEDWIGS_GMAIL_RECONCILE=1` in the existing recovery job. `scale/mail-page.ts` uses the existing Corsair token and a fixed Google metadata endpoint with field masks. Fresh binding and active watch checks before reads. Up to 4 accounts, 100 watched threads per account, 10 IDs per page and 11 requests per account per tick. | `scale paginates missed Gmail metadata`. Initial 24-hour lookback, pinned time window across pages, 2-minute overlap, 45 s total deadline, cursor version fence, stop after 6 failures. Reuse `onReply` for strict sender/thread, labels, timestamps and idempotent settlement. No model polling. Metadata-only recovery skips ambiguous multipart alternatives. Search indexing, mailbox churn and page throughput bound coverage. No universal event history guarantee. Other providers retain their existing redelivery and watch behavior. |
| Fairness, quotas, recovery | Implemented. `scale/capacity.ts`, `scale/intent.ts`, `inngest/jobs/assistant.ts`, `delivery.ts`. User and workspace admission limits 16/80, active limits 3/8. Fair task ranking by tenant, then user, with bounded priority for approvals and reminders. Eligible notices rotate by owner after quiet-hour checks. | `scale provider caps`, `scale drain`, `scale load`, release retry, opening, quiet summary and stale receipt suites. Capacity-backed operations cap provider/tenant/user at 12/4/2. Slots expire in 90 s. HTTP quota or 3 consecutive classified server/timeout failures cool down that tenant, then one probe. Adapter-specific backoffs stay scoped to their operation. Scopes apply to model turns, reports, GitHub release checks and Gmail reconciliation. Other adapters use their existing per-tool and job limits. |
| Clients, receipts and offline delivery | Implemented. `src/lib/turn-client.ts`, `dashboard-chat.tsx`, `chat-panel.tsx`, `mobile/src/{Home.tsx,client.ts}` send a stable UUID and read through 202/304. GET /api/chat?requestId=…&after=… returns the current version and final answer. GET /api/live?requestId=… uses Last-Event-ID for a content-free hint. Existing chat history and SSE invalidation remain authoritative after refresh. | `tests/browser.mjs`, `mobile/test/client.test.mjs`, `scale Expo loses`, authenticated SSE tests. Stop waiting ends the local wait. DELETE /api/chat?requestId=… cancels a queued or safely interruptible generation. It cannot recall a sent action. In-memory retry keys do not survive process death. After a reload, open the existing thread. No speculative native push permissions or new external delivery channel. |
| Linked channels | Implemented for authenticated linked messages with a stable provider ID in `scale/linked.ts` and channel ingress routes. Separate per-link conversations. Dispatch only a pointer. Unlinked codes stay outside event history. Predecessor Telegram approval proof stays mandatory. | `core Telegram`, linked recap and quiet delivery tests. WhatsApp lacks a verified preview revision in this integration. It cannot authorize a write. Linked delivery with an uncertain outcome is not retried. A valid Telegram admission must still be fresh when consumed. |
| Trace privacy and health | Implemented. `scale/metrics.ts`, `agent/task-trace.ts`, `api/health/route.ts`. Authenticated GET /api/chat?metrics=1 is scoped to one user and active workspace. Reports bounded counts and percentiles, queue lag to latest start, end-to-end duration, starts, retry and failure counts, expired slots and completed-in-window counts. No message content, provider bodies or hidden reasoning. | `scale enforces membership`, `scale provider caps`, task trace and v1 evaluation tests. Last 24 hours, latest 1,000 turns and 1,000 slots. Provider operations can include multiple underlying requests. Token data is recorded when reported. No inferred cost. Public readiness checks migration presence. Upstream health requires separate checks. |
| Later phases | Deferred by request. Keep the existing actor, workspace, link and session boundary. | No multi-Bot roster, advanced memory implementation, India integrations or schedule changes. No provider permissions expanded. |

## Deployment and recovery notes

1. Keep the release hold. Back up the target and review the additive SQL migration plus index lock duration on a disposable restored copy first. The operational tables and partial indexes are SQL-owned. Use the migration chain. A Prisma schema push can remove them. Legacy copy accepts only the reviewed extra empty tables and destination identity sequence.
2. Apply the migration before deploying readers. Test readiness, delivery, revocation and worker receipts with synthetic credentials. Register the worker in the same Inngest app. Keep one set of cron functions. No enterprise scheduling features are required. The Gmail reconciliation flag stays off until scope and quota review.
3. For drain, stop routing ingress to the retiring instances, set `HEDWIGS_DRAIN=1` there, and leave a healthy consumer on the same database. This stops new assistant claims and sweeps on those instances. Allow existing leases to settle. Unrelated scheduled sends retain their existing controls. A full stop requires routing ingress away and separately pausing dispatch at the service boundary.
4. A retryable read can recover through the normal sweep. Inspect failed or review rows by opaque ID and owner, recheck the matching task and provider receipt. Reconcile a dead sync row only against the same account and current entity revision. Reset a failed mail cursor only after reviewing scope and the last good window. Never turn a review state into permission to send. Retain tombstones and verified action records.
5. For rollback, disable metadata polling and restore compatible clients first. Drain queued and leased work or keep the matching consumer running until reconciled. Restore the previous app while retaining the additive tables, indexes and replay history. Do not drop a pending outbox or reset leases. A destructive schema rollback requires an independent review.
6. Separate worker hosting becomes useful if deployment CPU, execution deadlines, measured queue age or pool utilization affect web latency. Keep one codebase and separate Inngest execution for now. The local benchmark cannot size a Neon pool. Reserve a direct connection for LISTEN, use transaction pooling for application work, and budget connections across all replicas before increasing concurrency. No provider network wait holds an admission or capacity transaction open.


## Reproducing the measurements

All numbers are from local fixtures. Use the locked dependencies and generated Prisma client. For each database command set `TEST_DATABASE_URL` to a **different, empty** local database matching `postgresql://postgres@127.0.0.1:<port>/hedwigs_test<suffix>`. The local harness creates the database. Never point these checks at an existing environment.

```sh
# Full regression with isolated Postgres
node scripts/test-database.mjs
node_modules/.bin/vitest run --config vitest.integration.ts --reporter=verbose --testTimeout=30000 --hookTimeout=30000 --no-file-parallelism

# A fresh test database for the synthetic load fixture
node scripts/test-database.mjs
HEDWIGS_SCALE_FIXTURE=loopback node_modules/.bin/vitest run --config vitest.integration.ts tests/assistant.integration.ts -t 'scale load' --reporter=verbose

# Another fresh test database for query plans
node scripts/test-database.mjs
node scripts/scale-plans.mjs
```

The original baseline used the same fixture with the previous route, Prisma setup and sweep. To reproduce in a disposable checkout of `8c8a60a`, append only the first `HEDWIGS_SCALE_FIXTURE` block from this change to `tests/assistant.integration.ts`. Remove the two lines calling `dueIntents` and `runIntent`, use `queued: 0`, and remove the three assertions specific to the new task count and fairness. The original path returned synchronously. Keep the opt-in test separate from all other cases to exclude earlier tasks, mock call counts and stalled turns.

The test harness posts through the actual Next route function and real Prisma transactions with Clerk, Inngest transport and provider mocks. It measures wall duration through response consumption. The slow-turn comparison injects a 120 ms SDK stream delay in both paths. The worker is invoked by the fixture twice concurrently to test contention. Real Inngest transport delay and mobile network latency are unknown. The second workload is a comparison against the retained unkeyed compatibility route. The small samples make p99, and sometimes p95, the largest observation.

### Before and after

For the subsequent matched replay and unique-operation measurements, see [the deterministic reminder follow-up](reminder-performance.md). The original Stage 2 observations below remain as recorded at `14c571a`.

The baseline preceded the changes. The final comparison ran alone after build and regression processes had exited. Each column is one small run. Durability and fairness increased the work per simple request. This is a correctness improvement with a measured latency and throughput cost.

| Synthetic reminder burst | Predecessor | Final isolated | Final with other local jobs |
| --- | ---: | ---: | ---: |
| HTTP requests / unique keys | 48 / 32 | 48 / 32 | 48 / 32 |
| Accepted / final reminder tasks | 48 / 48 | 48 / 32 | 48 / 32 |
| Duplicate reminders | 16 | 0 | 0 |
| HTTP ms p50 / p95 / p99 | 45 / 169 / 174 | 99 / 333 / 362 | 127 / 534 / 598 |
| HTTP requests per second | 96 | 36 | 27 |
| Worker sweep needed at end | n/a | 1 | 1 |
| Total through drain, ms | n/a | 1,372 | 1,828 |
| CPU ms / process RSS MiB | 687 / 213 | 1,640 / 240 | 1,781 / 239 |
| Database commits / changed rows | 357 / 498 | 459 / 546 | 460 / 546 |
| Database connections sampled | 7 | 6 | 6 |
| 200-row sweep duration, ms | 16 | 39 | 24 |
| Quiet user's position among 240 competing tasks | missed | 2nd | 2nd |
| Provider sends / model calls | 0 / 0 | 0 / 0 | 0 / 0 |

The sweep was invoked immediately by the fixture. With a lost dispatch hint, a deployed consumer may have to wait for the next minute tick plus scheduling delay. An extra run under local contention overlapped the full integration suite, lint and standalone checks. Its slow-turn acknowledgement p50/p95/p99 was 30/713/713 ms and final delivery was 280/2,306/2,306 ms. These tails merit admission and pool monitoring before any rollout.

| Final isolated synthetic work | Samples | p50 ms | p95 ms | p99 ms |
| --- | ---: | ---: | ---: | ---: |
| Compatibility route through final answer | 16 | 158 | 225 | 225 |
| Durable route to acceptance | 16 | 17 | 55 | 55 |
| Durable route through worker and final GET | 16 | 221 | 305 | 305 |
| Queue lag across all keyed turns | 48 | 10.9 | 36.6 | 690.4 |
| Acceptance to durable terminal state | 48 | 61.8 | 222.6 | 722.2 |
| Mock model slot elapsed | 16 | 137.7 | 173.7 | 173.7 |
| Four independent 45 ms mock reads, serial | 8 batches | 215 | 220 | 220 |
| Same workload at width two | 8 batches | 111 | 123 | 123 |

All 48 unique keyed turns completed. Zero retries, pending rows, expired leases or unresolved effects remained at measurement. The 16 slow turns used 16 mock model operations despite competing worker calls. The synthetic SDK reported 672 tokens, or 42 per completed model turn. No real price or dollar estimate is available. The parallel comparison used 32 independent reads at each width with peak overlap two. This supports limited concurrency for independent I/O. It does not establish the speed of a remote model, an entire research graph, or a production cluster.

### SQL plan sample

PostgreSQL 19.0, x86-64 Linux, Node 24.22.3. The container limit was 4 CPUs and 16 GiB RAM. The local database had `max_connections=100`. The real PostgreSQL fixture substituted `real[]` for unavailable pgvector. Separate PGlite vector and copy checks used pgvector. `scripts/scale-plans.mjs` loads 100 synthetic owners and 5,000 rows per workload table inside a transaction and rolls it back. It explains the exact fair selector and representative hot-path queries. Single warm local observations follow.

| Query | Rows | Execution ms | Shared block hits | Selected index |
| --- | ---: | ---: | ---: | --- |
| Due work | 49 | 0.403 | 51 | `assistant_fair_due` and `assistant_lost_lease` |
| Owner history | 20 | 0.088 | 22 | Existing `assistant_tasks_user_id_updatedAt_idx` |
| Eligible notification candidates | 49 | 0.485 | 48 | `assistant_pending_notice` |
| Runs by task | 1 | 0.030 | 3 | Existing `assistant_runs_taskId_attempt_key` |
| Recent messages | 12 | 0.078 | 11 | `chat_recent_order` |
| Conversation head | 1 | 0.029 | 2 | `intents_lane` |
| Request lookup | 1 | 0.031 | 3 | `assistant_intents_pkey` |

A proposed additional owner/workspace history index was unused, so it was dropped from the migration. The fair selector ranks eligible rows before limiting output. Large due backlogs can increase sort costs. Revisit partitioning or a materialized ready queue only with production-like evidence. Cleanup batches cap expiry work at 200 per operation, slot deletion at 500, and completed outbox deletion at 200. Raw request inputs are cleared at terminal state. Slot retention is 7 days and completed dispatch references are retained for 30 days. Dead letters need review.

### Regression record

Final application code is `69c2fd8`. The last change prevents a queued WhatsApp or Telegram message from being used as a fresh link code when its original link is revoked between claim and resolution. The test `scale a revoked linked turn` proves the other user's code remains unused. The previous checkpoint `8c8a60a`, its ancestors and the three earlier patches remain intact.

| Check | Result |
| --- | --- |
| TypeScript and lint | `tsc --noEmit` passed, Next production lint and type checks passed, explicit ESLint on all touched web/server TS and the integration suite passed. |
| Unit | 3,602 passed across 59 files via `vitest run --maxWorkers=2`. |
| PostgreSQL integration | 1,087 passed across 3 files in 340.55 s. Includes 22 new scale cases, the shared chat and Expo client, Telegram webhook, synthetic OAuth and encrypted key isolation. 53 focused scale and linked-channel checks also passed independently. |
| Fault injection | Covered lost POST reply, duplicate IDs, malformed envelopes, unknown effects, canceled and expired work, stale leases and event revisions, quota, server failure, circuit probe, membership and connector revocation, changed payload and adversarial text. The first regression run exposed shared GitHub cooldown interference and a queue-cap test affected by leftover linked turns. Adapter-local retry delays now stay operation-specific. The cap test starts with a fresh owner. |
| Existing v1 evaluation | 10/10 synthetic scenarios successful and faithful. Zero false accepts and zero false rejects. Two recoveries, notification precision 1 on this fixture. Mock approval preview p50/p95 57/76 ms, decision 104/195 ms. Two decision sends, two receipt reads and one reconciliation send in the mock. No billed model cost measured. |
| Next and standalone | Production build generated 32 pages. `tests/standalone.mjs` refused incomplete schemas including missing scale tables and returned 200 with the complete local schema. |
| Database tools | `tests/bootstrap.mjs` applied 31 migrations and refused a second bootstrap. `tests/vector.mjs` passed. `tests/verified-copy.mjs` verified 39 legacy tables and 136 synthetic rows, rejected drift and a populated target, and proved mismatch rollback. |
| Web and Expo | `tests/browser.mjs` passed at desktop and mobile widths with mocked HTTP. `mobile` TypeScript and all 8 Node tests passed. Offline Expo web, iOS and Android exports succeeded. `tests/expo-preview.mjs` passed in Chromium. `tests/catalog.mjs` passed 7 isolated synthetic site controls. |
| External validation | No live Clerk login, paid inference, remote Inngest delivery, real provider action, native device, OS push, physical computer control, Neon load or production migration. The browser adapter remains limited to the synthetic catalog. Production release and any integration remain separate decisions. |
