# M4 · Independent recovery and queue pressure

Local review only. The comparison starts at `76d51a9f400d8befcf0f6a8061876ae24be8130e`. No production migration, schedule activation, real provider operation or changes to release policy. M3 export scope, authorship window and redaction limits still apply.

## What failed and what changed

On the predecessor, two consecutive inspections of 10,000 due conversation heads selected the same 100 heads. A failure in the sync step could stop the only clock before a due reminder was reached. The two regression tests beginning “M4 offline recovery” and “M4 deadline clock” reproduced these failures before the change. The earlier selector had no durable record of an offer. An execution lease alone cannot record a lost dispatch.

The existing intent and task rows now also serve as outbox records. There is no new queue service. A successful send acknowledges transport only. Neither a send nor a wake lease means that a task succeeded.

| Boundary | Implementation and limits |
| --- | --- |
| Authenticated request | `api/chat/route.ts`, `scale/intent.ts`. Same key and payload return the current authorized result. A changed key binding, erased owner or stale scope cannot create a new action. Existing 16 outstanding per user, 80 per workspace, three active turns per user and eight per workspace remain. New work gets 429 with Retry-After 10 at the existing caps or when 3,000 unexpired queued turns have been due for over four minutes. The retry hint communicates pressure without promising a finish time. There is no global admission mutex. |
| Durable selection | `scale/recovery.ts` ranks only each conversation's first nonterminal input. Unready or locked heads cannot be bypassed by a successor. It ranks by actor inside a tenant, then by tenant share, using separate keys for personal and organization work. Two-minute age bands prevent a constant stream of fresh arrivals from always jumping older work. A near expiry advances priority by at most one minute. Each statement locks at most a page of eligible queue rows with `SKIP LOCKED`, rechecks the revision and reserves up to 100 distinct pointers. |
| Lost dispatcher | A UUID, current version, attempt count and next eligibility time advance the durable cursor on each row. Repeated sweeps skip held rows without relying on OFFSET through a changing queue. Reservation windows are 45, 90, 180 and 180 seconds, sampled on minute ticks. Editing a task invalidates the old version. Cancellation is terminal. A duplicate hint or late token cannot re-claim completed work. |
| Execution | The initial dispatch key identifies ingress. Completion of a FIFO predecessor issues a distinct stable hint because the ingress event may already have been consumed while blocked. A recovery event key identifies a specific offer. A consumer must still win the execution claim. Turns keep their 75-second lease, three execution attempts and existing phase, grant, membership, privacy and commit fences. Task recovery rechecks current owner, version, state and pause. Reminder and background recovery have separate per-user and workspace bounds of two and eight. Approval preparation and read-back also check the token under the existing locks. Proof consumption, operation fingerprint, dispatch barrier and uncertain-outcome policy remain authoritative. |
| Overload or crashes | Four expired offers for one revision end an untouched turn as failed or route possible effects to review. Task recovery pauses and writes an in-app review event once. Each cleanup processes up to 200 per class. No automatic resubmission of an uncertain operation. The authenticated metrics response adds sampled queue age, unclaimed age, redrives, missed deadlines and exhausted offers by lane. It uses up to 1,000 recent owner turns in 24 hours and 1,000 latest updated visible tasks. It excludes other owners. |

### Independent wake paths

`src/app/api/inngest/route.ts` registers separate Inngest functions. `src/inngest/jobs/recovery.ts` gives turns up to 30 pages per tick, reminders and approval/receipt work ten each, and background tasks six. Each clock allows two active steps, one framework retry and at most 27 durable steps per full page including local execution. Separate consumers bound parallel event work at 32 turns, 16 background and 12 each for deadline and receipt recovery, with per-actor caps. Actual hosted capacity may be lower than these limits.

For fresh offers the publisher sends one batch per page. It stops trying for the rest of that tick after a rejection or a 1.5-second timeout. Unconfirmed pages and later generations use the same consumers in durable steps, two groups of four at a time, serial for each actor within a group. A late transport response races the identical claim. A failed pointer leaves a durable retry, independent of the rest of the page. Checkpoints contain pointers and counts, never the inputs, answers or credentials. A claimed worker can outlive a dispatch reservation. The execution fence controls that case.

Sync, maintenance, notifications, scheduled mail, scheduled receipt checks, private exports and memory enrichment have independent clocks in `src/inngest/jobs/assistant.ts`. Scheduled mail gets per-owner rotation. Notification and scheduled-mail transport keep their own event delivery and reconciliation contracts. Their external delivery still needs a working transport. No fallback bypasses authorization or forces an external delivery. If Inngest itself cannot invoke clocks or persist steps, rows wait for recovery or expire. No local test simulates a hosted account-wide outage or guarantees hosted concurrency, duration limits or billing.

## Matched performance and safety

The M2 and M3 reports saw replay p95 rise from 71 to 84 ms and then from 86 to 100 ms, with M3 throughput down from 72.1 to 59.2 unique/s. M2 also saw approval p95 rise from 531 to 721 ms. Those measurements came from other runs. All comparisons below use a new paired control in the same environment.

On PostgreSQL 17.12 with pgvector, JIT disabled, 192 MB shared buffers and a four-CPU quota, the baseline spent 39.4 and 39.7 aggregate database seconds per reminder process on explicit advisory lock statements, including waiting. These times overlap. A new VOLATILE PostgreSQL admission function keeps request then owner lock order and fresh READ COMMITTED snapshots. It resolves legitimate replays before taking the owner lock. The first private web claim can also complete in one call. The general claim still handles all redrive and revoked, workspace, linked and Bot paths. No transaction spans inference or an external call.

The ten-case approval route also paid for repeated BEGIN, COMMIT and transcript round trips. In the first experiment admission and claim batching alone lowered client statements from 940 to 728, but four independent starts per revision yielded unstable conversation p95 of 751 vs 864 ms. We retained that negative result. The final change also commits the existing execution fence and transcript insert together for fresh personal reviews. It keeps preview rendering, live authorization, proof verification, receipt checks, Activity and the final authorized status query. Other contexts keep the general writer. The final repeated comparison below uses interleaved rounds to reduce process-order bias.

### Reminder route

Two fresh databases and processes per revision, reversed first mover in the second pair, alternating serial measurement windows. Each window uses eight batches of six parallel requests. Each process has one cold 48-request replay round, then 16 unique and 16 replay rounds. Each replay round has 32 distinct operations and 16 duplicate requests. No other test suite was deliberately run during the comparison. Percentiles are nearest rank p50 / p95 / p99 in milliseconds. POST includes response consumption. Queue and completion use database timestamps from creation. Throughput divides unique completions by elapsed time including the drain.

| Revision and workload | Requests / durable outcomes | Unique/s | POST | Queue | Completion | Node CPU s |
| --- | ---: | ---: | --- | --- | --- | ---: |
| M3 cold replay | 96 / 64 | 32.13 | 85 / 185 / 224 | 28 / 78 / 101 | 48 / 116 / 125 | 1.73 |
| M4 cold replay | 96 / 64 | 44.62 | 58 / 137 / 167 | 16 / 28 / 37 | 30 / 51 / 62 | 1.03 |
| M3 unique | 1,536 / 1,536 | 46.04 | 90 / 200 / 273 | 28 / 83 / 138 | 44 / 111 / 174 | 30.48 |
| M4 unique | 1,536 / 1,536 | 65.45 | 64 / 133 / 172 | 11 / 35 / 64 | 24 / 58 / 87 | 18.56 |
| M3 replay | 1,536 / 1,024 | 40.48 | 66 / 148 / 246 | 24 / 60 / 98 | 38 / 87 / 155 | 23.00 |
| M4 replay | 1,536 / 1,024 | 49.30 | 50 / 117 / 180 | 12 / 34 / 56 | 25 / 60 / 98 | 16.28 |

Both revisions completed 2,624 unique operations from 3,168 requests with zero duplicate reminders, model calls or sends. The fixture checks exact local time, follow-up cursor, one task, one persisted answer and a single execution attempt. Replay throughput improved in both process orders, 41.3 to 55.2 and 39.7 to 44.6 unique/s. This comparison supports a relative improvement only. It does not establish a return to any absolute rate on a different host.

Separate client instrumentation counted 628 vs 259 statements for a representative 48 unique requests and 516 vs 201 for 48 replay requests. Top-level PostgreSQL statement statistics over the paired test databases, including fixture queries, fell from 38,102 to 15,534 calls. Aggregate execution time including waits fell from about 114 to 85.5 seconds. Shared hits went from 2.16 to 2.20 million. WAL increased from 15.86 to 16.91 MB. A database function reduces client round trips without eliminating nested database work.

### Approval conversations

The final experiment interleaved rounds of all ten English/Hinglish scenarios. Each starts with a fresh conversation and proposed draft, checks the exact preview, posts the reply, runs the task, verifies its authorized trace and rejects a foreign trace. The first pair of process orders gave opposite signals for warm and pooled p95. We repeated the same pair once on fresh databases, retaining both sets. Four processes per revision ran seven rounds each. A first round contains ten scenarios after process startup. Only its first scenario is the first request in that process.

| Version / phase | Cases | To preview ms | After preview ms | Whole conversation ms | Node CPU s |
| --- | ---: | --- | --- | --- | ---: |
| M3 first rounds | 40 | 107 / 240 / 383 | 141 / 400 / 768 | 251 / 618 / 1,151 | 9.46 |
| M4 first rounds | 40 | 88 / 246 / 349 | 117 / 505 / 521 | 250 / 690 / 855 | 8.25 |
| M3 warm | 240 | 75 / 157 / 283 | 97 / 210 / 275 | 174 / 358 / 476 | 35.27 |
| M4 warm | 240 | 61 / 128 / 211 | 85 / 222 / 409 | 146 / 343 / 553 | 29.97 |
| M3 pooled | 280 | 79 / 190 / 305 | 102 / 264 / 560 | 183 / 419 / 751 | 44.73 |
| M4 pooled | 280 | 63 / 157 / 258 | 86 / 292 / 521 | 151 / 405 / 855 | 38.23 |

Both revisions had 280 faithful previews and correct outcomes, 56 authorized mock sends, zero false accepts and zero false rejects. Separate profiling counted 940 to 578 client statements per ten cases and 106 to 30 explicit transaction pairs. Pooled median improved. Whole-conversation p95 went from 364 to 428 in the first 140 cases and from 430 to 377 in the second 140. Warm median improved in all four process pairs. Warm p95 improved in two pairs and worsened in two. First-round p95 and pooled p99 remain higher, as does p95 measured only after preview. The sample supports fewer round trips and lower aggregate Node CPU. It does not establish a consistent improvement in the slowest approvals, a specific cause for those tails or a production latency target. Keep cold planning, lock waits and the receipt path in the next capacity investigation. No proof or read-back check was removed.

### Lost dispatch

The original read-only temporary-table probe used 20 EXPLAIN samples per size. At 100, 1,000 and 10,000 due heads, the selector returned 100 and overlapped the next selection by 100 every time. Its p50/p95 times were 0.40/1.32, 2.37/3.14 and 23.85/32.26 ms. Last local buffer hits were 4, 36 and 362 with no spills.

The new test uses real indexed queue rows, an organization with eight actors and 80 pending heads and otherwise separate personal tenants. Every publish rejects. A synthetic immediate worker checks the actor, token, version and state with one batch completion per page. The clock advances one simulated minute between ticks. First wake includes elapsed time within that tick. The new SQL includes a lock and reservation write. Its cost is not comparable to a read-only LIMIT.

| Heads / tenants | Offers per tick | First wake ms p50 / p95 / p99 | Page SQL ms p50 / p95 / p99, 20 samples | Last shared hits / dirtied / spill | SQL calls incl. batch completions | Node CPU ms |
| --- | --- | --- | --- | --- | ---: | ---: |
| 100 / 21 | 100 | 17 / 18 / 18 | 10 / 29 / 29 | 2,986 / 5 / 0 | 3 | 15 |
| 1,000 / 921 | 1,000 | 148 / 361 / 362 | 22 / 39 / 46 | 3,464 / 4 / 0 | 21 | 100 |
| 10,000 / 9,921 | 3,000 + 3,000 + 3,000 + 1,000 | 63,312 / 180,474 / 180,651 | 164 / 281 / 282 | 8,089 / 4 / 0 | 201 | 1,700 |

Every eligible tenant progressed, with the noisy workspace present on page one. Each head received one offer. Four publisher calls failed at 10k. No duplicate or foreign completions. Measured tick wall times were 5.19, 4.40, 2.35 and 0.71 seconds. SQL still ranks eligible heads with window sorts per page, approximately O(N log N) per page and bounded by the page budget per invocation. This database cost grows with the backlog. Reserved rows also generate WAL. The 10k test measures scheduler capacity only.

The separate real handler test drives keyed POST → durable worker → GET across three arrival waves, 12 personal tenants and 102 distinct turns. The noisy actor submits 12 per wave, each peer two. All 102 initial hints and three publisher attempts fail. All 102 complete once through local fallback with correct ownership and one reminder per turn. Zero duplicate effects, provider sends or model calls. POST latency was 36 / 348 / 476 ms, queue 483 / 1,848 / 1,873 ms, completion 591 / 1,887 / 1,905 ms. Throughput was 22.48 unique/s, 4.53 Node CPU seconds. Measured wave drains were 1,284, 646 and 487 ms. The test intentionally fills each wave before the next recovery invocation. It excludes real network transit, real event service overhead and the wait for a minute tick.

Five independently gated groups of four real sync-outbox publishers were held alongside a slow background task. A fresh due reminder was processed on each urgent tick with one in-app result each, taking 120–368 ms from the tick in a focused run. The test controls the waits at the publisher boundary. The invalid first reminder fixture omitted the required goal scope and correctly retried. The corrected fixture verifies terminal state and exactly one event. On the final full run the five measurements were 63, 54, 89, 61 and 89 ms. The same PostgreSQL counter filter including setup and verification queries counted 3,517 client calls for the outage fixture and 301 for the scheduler fixture across all three sizes. The latter includes the probe setup and excludes statements issued through EXPLAIN.

## Verification map

| Requirement | Evidence |
| --- | --- |
| Duplicate ingress, origin, expiry, revocation, replay, cancellation, ambiguous proof | Existing `scale`, `P0`, `M2`, `M3`, Bot and privacy integration cases plus the v1 conversation fixture run through `api/chat`. A timed-out mock write still needs a verified receipt. The reconciliation scenario asserts one write attempt and two read-backs. |
| Atomic selection, multi-device races and FIFO | `M4 races two dispatchers` exercises POST, live claims, a second wave, DELETE, subsequent GET, competing wake consumers and a killed dispatcher. A repeated ingress carries the same key and the newly eligible successor gets a distinct key. `M4 fences rescheduled` checks a changed version, a wrong owner and a canceled task. |
| Missed dispatch or worker | `M4 redrives acknowledged` drops a successful publish, replays the local consumer and checks one actual task. `M4 bounds repeated` kills dispatchers for four generations and loses three separate worker leases. It verifies stale checkpoint refusal, manual review, per-lane metrics and bounded execution. |
| Contention and scheduling | `M4 isolates five` uses the actual sync and deadline handlers, 20 seeded sync rows and gated async sends. `M4 recovery load profile` in `tests/recovery-profile.ts` measures 100, 1k and 10k, including 429 with a retry hint and replay under pressure. `M4 real chat outage profile` exercises the real reminder path with the network and event transports mocked. |
| Migration and rollback | `tests/vector.mjs`, `tests/standalone.mjs`, `tests/bootstrap.mjs`, `tests/verified-copy.mjs` and the separate PostgreSQL rollback fixture in the reproduction archive. Active turn and task reservations independently reject rollback. After the leases expire, down/up preserves both original queued rows. |

### Regression results

The final five-file integration run passed 1,232/1,232 on a new loopback database. A separate 108-case regression included M1–M4, scale, synthetic evaluation and personal export. Two earlier runs reported financial and watch read-probe failures when the old spy classified the new admission call as a product query. The spy now matches the exact parameterized admission and claim signatures separately from product reads. The new positive control checks their database function definitions and observes two real product queries. Both previously failing cases and that control pass in the final suite.

The full-run v1 evaluation was 10/10 faithful previews and expected decisions with zero false accepts or rejects. It measured p50/p95 70/125 ms to preview and 187/259 ms to full outcome. Use the paired results above for performance comparison. Unit checks passed 3,607/3,607. TypeScript, Next lint, a production-mode local Next build and standalone readiness passed. Readiness returned 503 without the new schema, then 200. The bootstrap fixture completed 37 migrations and refused a second bootstrap. Verified-copy compared 39 tables with 136 fictional records and rejected drift, pre-existing destination data and a forced mismatch.

Chromium fixtures reported 16 web, six Bot and two privacy checks. Expo typecheck and eight mobile tests passed. No UI or native capability changed. These cover synthetic clients and local handlers. There was no new device build or physical-device verification.

### Reproduction

Use installed project dependencies, a generated Prisma engine and a dedicated disposable loopback Postgres with pgvector. Set `TEST_DATABASE_URL` to a different empty database name before every invocation. Run the opt-in load tests **separately** so other test rows do not contaminate the queue or measurement. The regular integration suite excludes them.

```sh
export NEXT_TELEMETRY_DISABLED=1 SKIP_ENV_VALIDATION=1
export PATH="$PWD/node_modules/.bin:$PATH"
run_fixture() {
  export TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:55475/hedwigs_testm4review$1"
  shift
  node scripts/test-database.mjs && vitest run --config vitest.integration.ts --reporter verbose --testTimeout=180000 --hookTimeout=60000 --no-file-parallelism "$@"
}
run_fixture suite
HEDWIGS_RECOVERY_PROFILE=loopback run_fixture load tests/assistant.integration.ts -t 'M4 recovery load profile'
HEDWIGS_RECOVERY_PROFILE=loopback run_fixture outage tests/assistant.integration.ts -t 'M4 real chat outage'
npm run typecheck
next lint
vitest run --maxWorkers=1
node tests/vector.mjs
node tests/bootstrap.mjs
node tests/verified-copy.mjs
```

The accompanying benchmark archive contains an isolated two-revision runner. Run `bash /path/to/reproduce.sh` from the project root with both commits available locally. The script creates fresh loopback databases only. Enable `pg_stat_statements` in the disposable cluster for database counters. The normal app does not depend on that extension. Timing instrumentation records operation categories and counts only. Costs, cache savings, hosted latency and physical-device behavior are unknown.

## Deployment hold and rollback

1. Keep the hold in place. Measure the extra dispatch writes, per-page sort cost, hosted function and step quotas, scheduler delay, usable concurrency and job cost in an authorized staging environment before rollout. Eleven independent minute functions replace one combined clock. A fully local 30-page recovery can schedule 810 steps. A hosted scheduler may queue these, time out or reach a plan limit. No per-account reservation is assumed.
2. Before a separately approved rollout, use a bounded DDL lock timeout and a maintenance window for `20270101010000_recovery`. The nullable fields need no backfill. The two partial indexes use ordinary index creation, which can block writers on a busy installation. Verify the columns and helper functions before starting new consumers. Drain old clock runs and their step histories before changing registrations. Upgrade consumers before publishing new tokenized events. Readiness rejects a missing schema.
3. To stop, quiesce ingress and disable the clocks at the deployment boundary. Also set `HEDWIGS_DRAIN=1` on workers. This flag alone does not prevent durable acceptance. Wait out or settle in-flight execution, external receipts and active reservations. Reconcile unresolved effects before downgrading. Remove outstanding versioned events from the delivery path before enabling legacy consumers, which do not understand the tokens.
4. Restore the earlier code and registry with traffic still stopped. Prefer leaving additive columns in place. If required, apply `prisma/rollback-recovery.sql` after draining. It refuses active reservations and removes only M4 scheduling metadata, functions and indexes. It cannot undo a provider operation. Downgrade restores the prior recovery limitations.

The next gated work is provider-specific budgets and service protection. This change does not calibrate provider quotas or model pricing. No new third-party services, credential handling, memory behavior or user-facing tool logs are required.
