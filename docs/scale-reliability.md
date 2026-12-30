# Stage 2 • Scale and core reliability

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
