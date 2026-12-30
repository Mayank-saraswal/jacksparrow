# Core milestone continuation

Starting point `review/chat-permission` at `493b188`, clean. Keep the earlier patch and production hold. No new scheduler, permissions, provider connections or database schema.

## Implementation checklist

- [x] Add a durable read-only graph to the existing chat → enqueue → runDue → settle path. Keep deterministic single commands and existing fixed reports. Validate typed output again on the server, including topology and frozen source grants. [AI SDK structured output](https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data) constrains shape only.
- [x] Persist parent revision, worker provenance and validated dependency receipts. Fence recovery, pause, cancellation and replan with database versions and leases. [Inngest idempotency](https://www.inngest.com/docs/guides/handling-idempotency) is time limited. Use [Postgres row locking](https://www.postgresql.org/docs/current/explicit-locking.html) and compare-and-set for durable claims.
- [ ] Bind a private Telegram reply to the returned [sendMessage receipt](https://core.telegram.org/bots/api#sendmessage) and unchanged [reply_to_message](https://core.telegram.org/bots/api#message). Reject unverified transports and preserve the same provider execution gate.
- [ ] Exercise the chat endpoint, webhook, worker, Activity and synthetic browser with isolated fixtures. Reconcile the previous phase checklist, measured results and remaining external checks.

Advanced memory, scale, user-facing bot management and India plugins stay out of scope.

## Bounded planning

Try “Plan and execute a comparison of my calendar deadlines, then verify” or “Plan banao aur compare karo calendar deadlines, phir verify karo”. The server also routes sequential deep/background research to this path. No attachment, unrestricted browsing, hidden memory context, generic write execution or recursive workers. Other reports retain their original fixed plan.

A planner receives the request, selected provider, explicit source names and a fixed reason code. It proposes 3–8 unordered nodes. The server checks acyclicity, uniqueness, source coverage, depth ≤6, fan-in/out ≤4 and one connected synthesis followed by a tool-free review. Sources enter through independent root readers. Only a reader can make up to four gated read calls in its first round. The next round has no tools. Analysis and synthesis get only named dependency evidence. The reviewer sees all observations and may veto the proposed answer. The parent publishes the exact synthesis once and appends verified source names. The reviewer cannot substitute text. This checks provenance, not factual infallibility.

One database claim at a time. A worker has 45 seconds, 1,800 output tokens per generation and up to two generations for a reader or one for other roles. A one-hour task has 20 total claims across at most two revisions, including retries and lease recovery. No hidden generation retries. Server receipts chain the task ID, input scope, account fingerprints, plan, revision, attempt, tools and observation. Integrity checks assume trusted database writers. Model-reported tool results alone cannot satisfy a read. A revision drops prior observations. Terminal settlement, expiration and cancellation remove private checkpoints. A stale lease cannot publish or checkpoint. In-flight remote reads may finish or repeat after lease loss. Already running generations receive a cancellation signal on a 2.5-second liveness check. Client disconnect leaves durable work intact.

Focused verification used a fresh local database and mocked model/provider. Six chat integration scenarios and fourteen pure graph cases passed, including a real gated calendar tool wrapper, contradictory review, cross-tenant replay, injected scope, forged tool results, late completion after cancellation, crash recovery, pause and reconnect.
