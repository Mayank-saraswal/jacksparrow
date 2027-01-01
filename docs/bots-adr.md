# ADR 003 • Persistent Bots on the existing mailbox

Accepted for isolated implementation on review/chat-permission after 4b2af0f. Production stays on hold.

## Evidence and alternatives

The installed packages are Next 15.5.19, Expo 58.1.5, React 19.2.7, Clerk Next 7.5.9, TypeScript 5.9.3, Prisma 6.19.3, Inngest 4.5.1, AI SDK 6.0.206, OpenAI adapter 3.0.71 and Corsair 0.1.120. The runtime packages use MIT or Apache-2.0. No new runtime dependency or service is proposed.

* [Bots](https://docs.grok.com/grok-bot/bots), [collaboration](https://docs.grok.com/grok-bot/chat-and-collaboration) and [security](https://docs.grok.com/grok-bot/security) inform the pinned coordinator and explicit specialists. [OpenClaw routing](https://docs.openclaw.ai/concepts/multi-agent) illustrates separate contexts. These public behaviors establish no private vendor implementation details.
* [Orleans](https://learn.microsoft.com/en-us/dotnet/orleans/overview) and [Durable Objects](https://developers.cloudflare.com/durable-objects/) illustrate addressable, demand-driven coordination. A .NET runtime or additional managed state and billing boundary would complicate recovery. [LangGraph persistence](https://docs.langchain.com/oss/javascript/langgraph/persistence) distinguishes thread checkpoints from cross-thread stores. A second checkpointer would duplicate Postgres authority. Reconsider if measured mailbox contention or replay complexity warrants the operational and licensing review.
* [Inngest workflows](https://www.inngest.com/docs/durable-execution/durable-workflows) and [concurrency](https://www.inngest.com/docs/guides/concurrency) support the current wake step. [Temporal activities](https://docs.temporal.io/activity-definition) and [AWS outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html) motivate durable IDs and replay checks. Plan quotas remain unknown. Correctness relies on database locks, versions and recovery sweeps, independent of optional vendor concurrency features.
* [Anthropic](https://www.anthropic.com/engineering/multi-agent-research-system) warns of high token overhead. [Latency](https://developers.openai.com/api/docs/guides/latency-optimization) and [caching](https://developers.openai.com/api/docs/guides/prompt-caching) motivate minimal routing and stable instructions. No cache savings assumed. The existing model configuration, local entitlement checks and [AI SDK](https://ai-sdk.dev/docs/reference/ai-sdk-core/generate-text) suffice. No credentials or live pricing were inspected.
* [OWASP](https://genai.owasp.org/top-10-for-agentic-applications-2026/) motivates controlling identity, tool access and untrusted output in code. [Postgres locking](https://www.postgresql.org/docs/current/explicit-locking.html) supports short transaction-scoped locks. A loopback prototype racing ten conditional reservations admitted two of two permitted calls and refused a stale revision.

## Sequence and boundaries

~~~mermaid
sequenceDiagram
  participant C as Web or Expo
  participant A as Next / Clerk
  participant D as PostgreSQL
  participant W as Shared worker
  C->>A: room, audience version, message, request ID
  A->>D: lock, verify membership, append request + user message + outbox
  A-->>C: 202 and cursor
  A-->>W: wake hint (sweep recovers loss)
  W->>D: claim head and fence, reserve limited work
  W->>W: scoped tasks outside transactions
  W->>D: recheck scope and lease, checkpoint children
  W->>D: commit one answer plus receipt
  C->>A: authorized cursor or history read
  A->>D: check live audience
  A-->>C: scoped result or unavailable
~~~

A roster belongs to a Clerk user and one personal or verified organization scope. Groups initially contain that human and explicitly selected owned Bots. Other humans cannot read them. Legacy threads and linked channels resolve to a deterministic primary identity without copying messages or changing approval cursors. Dedicated rooms have a reserved namespace. Only the primary private experience retains the original broad connector and conversational approval flows. Specialists default to text only. An explicit private grant can allow a bounded local reminder or synced Gmail priorities for the pinned account. Group collaboration uses deliberately shared text only. Children never receive personal memory, connectors, approval handles, attachments, model tools, or a delegation primitive.

| Threat | Required control and test |
| --- | --- |
| Forged room, stale selection, old generic chat client | Server resolves audience and current workspace. Reject aliases, stale versions, wrong owners, generic history and approval replay. |
| Privilege escalation and prompt injection | User-selected handles only. Typed one-level requests with at most two recipients. Inert evidence, bounded context and plain text rendering. No child tool calls. |
| Reordered messages and duplicate side effects | Reuse keyed intent acceptance, FIFO and authenticated read-back. Compare digest and atomic receipts across devices. |
| Crash, revoke, cancellation, late answer | Recheck at each handoff, checkpoint and read. Charge attempted work even if the caller vanished. Rehydrate only matching successful children. |
| Costs and idle load | No persistent process per Bot. Compare mock direct and delegated calls, deterministic reminders, idle rosters at 100, 1,000 and 10,000 rows, warm and first-use timing. |

## Baseline and delivery plan

The preserved Stage 2 evidence has 3,603 unit tests, 1,094 integration tests and 8 Expo tests. The new loopback baseline replay sample on the same commit completed 96/96 unique operations across 144 POSTs, 72.6 completions/s with HTTP p50/p95 31/100 ms. The earlier two-process result was 88.5/s. Treat shared CPU variance explicitly.

1. Extend the SQL-owned operational tables and readiness gate. Verify staged primary mapping and isolation from existing chat APIs.
2. Integrate roster management, scoped ingress, budgeted work, terminal receipts and cancellation with the existing worker. Test revoke, replay and restart on Postgres.
3. Exercise web and Expo flows, activity, reconnect and controls. Run the original baseline, adversarial cases and full local regression.
4. Package measured results and rollback notes. Defer Memory V2, additional providers, deployments and live calls.
