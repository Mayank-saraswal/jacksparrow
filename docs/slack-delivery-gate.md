# Slack delivery and recovery checks

This is an offline gate. The signed-events feature requires an explicit opt-in in a non-hosted test process. Real requests in a hosted build stay disabled. The code neither subscribes to Slack nor sends messages, requests account information, notifies a user or starts a model. The only outcome is an owner-scoped activity watermark.

## Request boundary

Verify the timestamp and signature over the exact request. Limit JSON to 64 KiB, bound body collection to 1.5 seconds, reject repeated object keys, and bind the team, app, bot and channel in the signed envelope. An untrusted request cannot choose a tenant. The route checks signature freshness again before dispatch. Slack's [signature guide](https://docs.slack.dev/authentication/verifying-requests-from-slack/) and [Events API](https://docs.slack.dev/apis/events-api/) describe the wire contract and short acknowledgement window.

A process keeps at most 128 outstanding tickets. A route normally has one active group of up to six and at most twelve waiting. If the first admission is still outstanding after a distinct group waits 150 ms, one second group can submit. It cannot resubmit the earlier tickets. Both share the same grant lock. The 300 ms pre-submission limit also uses a monotonic check after a delayed timer. This is local backpressure. The database controls concurrent processes. A busy response can mean the transaction outcome is unknown. No in-process retry or optimistic acknowledgement is allowed. A transport may redeliver with fresh signature and unchanged event identity.

## Authority and ordering

One short SQL statement processes only one route. It locks that subscription and its authority rows, obtains a fresh authorization snapshot, validates each revision and rechecks the same grant after all writes. An intervening authority mismatch rolls back every provisional success. Sequential requests retain their prior receipts. Within one batch unique-index claims use ascending delivery digest, with input order breaking ties. This defines last-slot arbitration, independent of response order. Each outcome returns to its original ticket.

Exact repeats reuse the transport receipt. A fresh delivery of an existing revision takes one new transport receipt but does not create a second operation. A conflicting ID or revision returns 409 even at capacity. A new key beyond the per-grant limit of 4,096 returns 503. Cap exhaustion requires grant review. Receipt and counter changes are atomic. Slack operation identity, terminal timestamps and delivery links cannot be updated after commit. Existing authorized deletion and retirement still cascade.

## Worker and failure boundary

The worker rotates accounts by last service, giving removals and signals aged at least five minutes priority. It tries another eligible subscription if one channel is locked. It claims at most 128 subscriptions, expands at most 128 rows per priority group per subscription and locks at most 128 eligible operation keys in service order. The lateral lookup avoids a quadratic cold-plan join. Both projection and the separate final authorization check probe only the distinct claimed subscription IDs via a correlated lookup. This avoids walking other owners’ grants for each of up to 128 operations. The subscription lock precedes the operation lock. Non-key updates remain compatible with foreign-key reference checks. Concurrent workers skip contested rows. If both skip a new receipt it remains eligible for the next sweep.

The existing 5,000 ms interactive transaction and 450 ms admission lock limits remain. A recovery wave starts at most eight transactions and checks elapsed time between them. No provider I/O occurs in a transaction. A lost worker before commit leaves pending work. After commit the applied timestamp is the receipt. Role, membership, current account, grant, expiry and deletion are checked again on projection and activity reads. The SQL planner may still inspect all candidate subscriptions. These are bounded claim and expansion counts, with no guarantee of a global response time.

## Reproduce without a real provider

Use a fresh loopback PostgreSQL test database with pgvector, a distinct name ending in _load and the repository test database builder. Never use hosted settings or a shared application database. Run the normal integration suite on another fresh database. For the optional load run set HEDWIGS_EVENT_LOAD, HEDWIGS_EVENT_HTTP and HEDWIGS_EVENT_WAVES to 1. Run tests/connector-load.integration.ts with the existing Vitest integration config. Set HEDWIGS_EVENT_CHAOS to 1 on a different empty fixture for 160 accounts, locked owner, interrupted projection, pool reconnect, concurrent workers and replays. Ordinary load uses 100 accounts. Both submit 10,000 distinct events including 3,000 for the noisy account. The HTTP harness uses a loopback socket and the application POST handler. It excludes a hosted proxy, real Slack transport and managed database latency. Failed statuses stay visible.

Apply the additive 20270102020000_slack_receipts migration only in disposable rehearsal databases for now. Verify the batch function, index and both guards with the readiness tests. To undo the rehearsal, stop consumers and use prisma/rollback-slack-receipts.sql on an empty Slack ledger before earlier connector rollbacks. A populated ledger must refuse rollback. Preserve its evidence and hold ingress until reviewed. No automatic release or enrollment follows from these checks.

## Diagnosing a refusal

An idle lane coalesces admissions at the next microtask. It no longer waits for an entire poll cycle. The original absolute deadline is checked before submission even for the first ticket. The lock, queue and worker limits remain unchanged.

The internal signalPressure snapshot is a fixed set of process counters. It carries no payloads, route labels, exceptions or principal identifiers. Counters separate global and route queue saturation, authorized grant exhaustion, invalidated admission, deadline expiry of an idle head or a queued follower, the database function's explicit lock refusal, and an indeterminate submission. A follower does not prove lock contention. The counters exclude unsigned requests and disabled enrollment. A response lost after commit can produce a 503 with a durable receipt. Only the ledger can resolve this. Never infer acceptance from a counter or use a new operation to retry.

The optional loopback HTTP harness records per-phase differences plus sampled event-loop delay and observed GC maxima. Timing correlations do not identify individual slow requests. Initial admissions precede all worker fault injection. In the chaos cohort the six racing calls overlap the locked owner and two sweeps. The terminal duplicate probes occur after drain. Keep these populations separate, report each refusal, and check the ledger after explicit authenticated redelivery.
