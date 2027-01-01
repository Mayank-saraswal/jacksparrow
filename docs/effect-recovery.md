# Milestone 2 · Keyed turns and effect recovery

Local continuation of `36088ec26a5ff1c70c3d55ae3a50547459191483`. Production remains on hold. Review the migration and drain instructions before any integration. No new service, credential, provider permission or running schedule is required.

## What changed

| Boundary | Evidence on the predecessor | Current contract and implementation |
| --- | --- | --- |
| HTTP acceptance | Unkeyed reminder POST returned 200. The existing keyed web and Expo clients already supplied a UUID. | `src/app/api/chat/route.ts` requires a single user message and a client-generated UUID for turns. An unkeyed exact task status query can read only the current owner's non-Bot task state. All other well-formed unkeyed chat submissions get 428 before the runtime. |
| Replay | After 30-day cleanup GET returned 404 and the admission key disappeared. | `src/server/scale/intent.ts` serializes admission and binds owner, workspace, channel, link, audience, conversation and content including attachment, time zone and draft reference. Same key and digest return the existing turn. A conflict gives 409, inaccessible GET gives 404. The same replay check is part of the fast reminder SQL. |
| Recovery | Accepted and generation retries already existed, including lost-wake recovery, version fences and durable tool counts. Other interrupted phases defaulted to review. | `scale/worker.ts`, `scale/intent.ts` and `agent/runtime.ts` retain the 75 s lease, 60 s worker deadline, three starts, 15 min expiry, 10 tool calls and bounded backoff with jitter and provider delays. Only recognized read and prepared delivery checkpoints are newly restartable. A write or delivery in doubt remains closed. |
| Scoped observation | A restarted model could repeat every read. | `scale/steps.ts` and `agent/policy.ts` reuse only an empty primary Calendar list on generation recovery within 90 s for the same private turn, owner, account and exact interval. Policy, budgets, account, evidence and lease checks still run. Nonempty results, errors and other reads are never cached here. This observation cannot authorize a booking. |
| Linked turn | Linked delivery and execution shared a failure boundary. Historical raw events could enter the handler. | `scale/linked.ts`, `agent/context.ts`, `inngest/jobs/channels.ts` use durable turn pointers. Unlinked pairing remains separate. The signed webhook resolves the link, Telegram message or WhatsApp message ID determines the key, and the worker checks the current link and conversation. It commits the answer and a bounded pointer together, then claims delivery. Restart before that claim reloads the exact answer, hash, evidence and pending IDs. Lost transport acknowledgment means review, with no second message or automatic fallback send. |
| External effects | Existing P0 approval proofs, action revision trigger, Gmail and Calendar receipts and scheduled mail claims. An interruption could lose a Slack or Notion acknowledgment before Activity updated. | `agent/effects.ts`, `agent/approval.ts` and `inngest/jobs/assistant.ts` add a recoverable preparation claim, a single dispatch barrier, a persisted outcome and an independent Activity projection. A worker can consume a stored acknowledgment without contacting the provider again. |

Paths in the table after the first two rows are relative to `src/server` or `src`. `src/lib/turn-client.ts` and `mobile/src/Home.tsx` reuse the same request ID on reconnect. New clients must preserve it until a terminal answer. An intentional second operation gets a new ID, even if the text is identical. Keep IDs unique forever. Do not turn 409, 410, a network failure or an unverified response into an automatic new request.

## Retention and ordering

The existing inbox remains the outbox. A wake carries identifiers only. The worker reads the authoritative row and serializes the conversation. One later personal message may supersede an in-flight cloud or Calendar replacement read. A stale worker cannot publish into the chat or run new tools. Resume reuses the original incoming message and re-enters the exact read handler, never general intent selection. Generation can still restart a model and incur another charge. No raw model or provider response is retained in the checkpoint.

An active turn expires after 15 minutes. Completed, canceled, failed and review rows retain their status for 30 days after termination, subject to owner or conversation deletion. A sweep compacts up to 200 old rows in one statement into request and actor hashes, an existing digest and a deletion deadline. During the additional 60 days a matching replay or owner lookup returns 410. A changed digest or a different actor cannot reclaim the key. Another bounded sweep deletes expired hashes. After day 90 there is no admission guarantee for an ancient client key. A deleted conversation or original account can make a result inaccessible earlier. Progress is limited to 64 KiB and erased at termination. The application stores transcripts under the existing history rules.

## Effect protocol

1. A user approves exactly the displayed revision through the existing conversational proof. The action ID names the logical operation. `agent/revision.ts` hashes its actor, task, conversation, channel, workspace, binding, payload, expiry and operation path. The short preparation claim includes a digest of the versioned approval. A concurrent claimant skips a busy row. After 75 s an unchanged, unpaused queued action can be prepared again, at most three times.
2. A short transaction checks the current proof, account, exact audience and task version, then commits the run and dispatch together. A unique partial index permits at most one dispatch per action. The ledger stores the dispatch audience digest and, where needed, the link ID. Cancellation, changed scope or expiration before the claim prevents a write. A delayed preparation cannot cross the dispatch barrier. No transaction waits on a provider.
3. The adapter checks authority before execution. The 25 s timeout cannot undo an in-flight provider request. A proven pre-send denial is blocked. An unknown result is uncertain or requires intervention. A crashed worker without a positive receipt is recovered by the existing sweep and receipt policies. No generic write retry exists. The UI directs the user to the provider or Activity.
4. Positive adapter responses commit separately from the final projection. A duplicate wake checks the dispatch and current action before using the saved receipt. The current membership lifetime or linked chat must match. The task version and attempt protect the projection. Only one positive receipt is stored. Updates and direct deletion of history are refused while the parent action exists. Deleting the parent cascades. Database administrators remain trusted.
5. For an uncertain Gmail or primary Calendar effect, the account and original audience are checked again for read-back. A different membership issued to the same user cannot continue an in-flight search. Historical records without a dispatch row retain the earlier read-only checks. They never acquire a new write claim.

## Adapter matrix

| Operation | Identifier and positive evidence | Loss or mismatch |
| --- | --- | --- |
| Gmail send | Existing action-based Message-ID. Nonempty send ID is acknowledged. Sent search and exact metadata comparison can verify a match. The ledger keeps a digest of the response identifier. | Existing bounded lookup, then at most one explicit further Sent check where eligible. Check membership before each lookup and exact account, labels, participants, subject and Message-ID. Never resend. |
| Primary Google Calendar create | Existing deterministic event ID, matched returned resource or a scoped event GET. | An interrupted claim can use the existing read-only lease. A user-requested recheck remains bounded. A mismatch never creates another event. |
| RSVP | Exact event identity and self attendee state before and after the update. | A timeout allows one read-back while authorized. Missing evidence requires intervention. |
| Slack reply | Pinned workspace and channel, positive `ok`, exact channel and numeric timestamp. Store the timestamp with the operation digest. | Recover only a durably saved acknowledgment. No text search, history scope expansion or repost. |
| Notion page or block | Pinned account, valid page UUID or one returned UUID per requested block. Store the page or first block ID. | No title matching, guessing or second create. Without a durable acknowledgment ask for inspection. |
| Scheduled mail | Existing scheduled record, review version, account binding and send lease. Scheduling and later delivery have separate outcomes. | Existing scheduled receipt lookup and sweep. A scheduling acknowledgment does not verify delivery. |
| Other approved adapters | Existing operation-specific response contract and a local acknowledgment digest. This includes third-party task, support, shared mailbox, non-primary meeting and bulk operations. | No new remote lookup or exactly-once claim. A composite operation may have partially completed. Inspect it manually. |
| Telegram and WhatsApp replies | Matched destination and a message identifier in a synthetic transport response. Telegram permission additionally requires the exact displayed receipt. | The delivery barrier protects against redispatch. Transport acceptance cannot prove that the user saw the message. WhatsApp still cannot approve. |

## Migration and review

The additive `prisma/migrations/20261231000000_effects/migration.sql` uses the same SQL-managed tables as the queue. No credential or historical permission backfill. Readiness checks require its tables, triggers and dispatch uniqueness. Drain old API and worker writers before upgrading. The first ALTER fails before changing data if a case-sensitive predecessor retained a mixed-case web ID. Check `SELECT count(*) FROM assistant_intents WHERE channel='web' AND id<>lower(id)` before cutover. Hold affected installations for explicit key reconciliation. Never rename these IDs in place because workers and messages refer to them. The migration fixture in `tests/vector.mjs` first admitted an unsafe cutover and now refuses it. Do not allow old unkeyed writers to serve alongside the new code. Roll forward once receipts exist. For an unused candidate only, `prisma/rollback-effects.sql` refuses active checkpoints, receipts or replay hashes. An earlier worker cannot safely consume these new states.

The existing scheduled mail, Bot room, memory and account export contracts remain separate. The next milestone must inventory the new operational rows for lifecycle controls, address grant epochs across the rest of the system and verify deletion/export coverage. No production schema, release workflow or remote branch was changed.

## Reproduction

Run only against a fresh, disposable loopback PostgreSQL instance with pgvector. The test database bootstrap refuses a populated database. Use a different name for every run. The test harness supplies fake Clerk identities and providers. Network transport tests override fetch with synthetic responses. Local runners invoke the real POST handler, queue consumer, stable GET and cancellation endpoints. The fixture helper supplies UUIDs for older text-only test clients. Explicit-key and unkeyed refusal cases call the route directly.

~~~bash
export PATH="$PWD/node_modules/.bin:$PATH"
export NEXT_TELEMETRY_DISABLED=1
export TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:55469/hedwigs_testm2review"
node scripts/test-database.mjs
vitest run --config vitest.integration.ts --reporter verbose --no-file-parallelism --testTimeout=60000 --hookTimeout=60000
vitest run --maxWorkers=2
npm run typecheck
SKIP_ENV_VALIDATION=1 next lint
node tests/vector.mjs
node tests/verified-copy.mjs
node tests/bootstrap.mjs
~~~

Use the same integration command on a new database with `-t 'M2 '` for the focused cases. For the original seven controls use the following expression.

~~~text
reconciles provider timeout|recovers scheduled Gmail after acceptance|evaluates v1 synthetic|scale morning reply insert failure|scale lost wake|scale verifies an RSVP timeout
~~~

Use the isolated fixture key, build, standalone, Chromium and offline Expo commands in [memory verification](memory-verification.md). The build database must also be synthetic and local.

Run the following separately at the base and proposed revisions, without competing builds or suites. Use distinct output directories and database prefixes for the two revisions.

~~~bash
set -eu
D=$(mktemp -d)
prefix=hedwigs_testm2profile
export HEDWIGS_REMINDER_PROFILE=loopback
for n in 1 2 sql
do
  export TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:55469/$prefix$n"
  node scripts/test-database.mjs
  if [ "$n" = sql ]
  then
    export HEDWIGS_SQL_PROFILE=1
  fi
  vitest run --config vitest.integration.ts --reporter verbose --no-file-parallelism --testTimeout=60000 --hookTimeout=60000 tests/assistant.integration.ts -t 'reminder profile' > "$D/$n" 2>&1
done
node scripts/reminder-report.mjs "$D/1" "$D/2" > "$D/timing.json"
node scripts/reminder-report.mjs "$D/sql" > "$D/statements.json"
~~~

The benchmark in `tests/reminder-profile.ts` uses eight batches of six HTTP submissions per round. Each run starts with a separate first replay burst and rotates three rounds each of unique IDs, unkeyed controls and duplicate IDs. Only keyed rows are compared. The old unkeyed submissions created reminders. The new unkeyed control requires all 48 responses per round to be 428 with zero tasks, model calls, dispatches or sends. It produces no throughput sample. The database therefore has fewer legacy rows in the new run. Each keyed comparison retains the same requests, concurrency and assertions for the reminder time, title, task count, approval-independent cursor, message and terminal intent. The measured acknowledgment spans the in-process Request handler and response body. Throughput counts verified unique tasks through local queue drain. SQL counts use a separate instrumented pass and include transaction boundaries. No regional network or production capacity was measured.

## Acceptance evidence

- The initial reproduction on the predecessor passed seven controls. The two new checks saw 200 instead of 428 for an unkeyed mutation and 404 instead of 410 for an erased intent. Both pass with the fix.
- `tests/assistant.integration.ts` covers `M2 Slack`, `M2 Notion crash` and `M2 before dispatch`. They drive the conversational approval route with a mock account and inject timeout before and after effect, a bad acknowledgment, duplicate wakes, restart, stale permissions, cancellation, lost or exhausted leases, a failed receipt insert and failed Activity insert. SQL checks exercise receipt mutation, deletion, duplicate dispatch and immutable proposal rejection.
- `M2 linked saved answer`, `M2 Cloud read`, `M2 generation retry` and `M2 normalized request IDs` cover pointer-only resumption, cancellation, edits, exact account rotation, mismatched ranges, terminal attempts, read budgets, deduplication and retention. The same empty interval costs one mock provider read over two model starts. A different interval or nonempty result calls the provider twice. A revoked grant never returns the observation.
- Two additional `M2 ... Gmail search` controls reproduced a second provider read after removing and recreating membership. Both immediate and requested recovery now stop after the first search. Zero metadata requests, one original mock send, no automatic resend and an uncertain result. Calendar tests inject failure specifically on the verified receipt insert, keeping permission checks live. A real workspace recheck is tested separately from a task whose workspace was moved.
- Older database fault fixtures now distinguish ingress and result polling from the product queries being interrupted. Forged assistant history must fail with 400. A changed channel cannot recheck a web grant. Restoring the original scope still allows a read-only check. The stricter checks preserve the original no-effect assertions.

## Matched local measurements

Node 24.22.3, PostgreSQL 17.12 with JIT disabled, pgvector 0.8.0, four CPU quota, local loopback, synthetic identities and transports. A denotes `36088ec`. B denotes this change. The first two runs per revision were collected at different times. Warm unique acknowledgments p50/p95 went from 39.4/61.4 to 43.7/82.1 ms and completed tasks/s from 117.1 to 92.7 (288 tasks per build). Warm replay went from 30.8/50.4 to 33.2/89.5 ms and from 96.1 to 77.3 tasks/s (288 requests, 192 tasks per build).

To investigate the apparent slowdown we interleaved four fresh databases per revision in ABBA BAAB order, without concurrent builds or suites. The table shows A → B. A first burst includes the cost of the first use in a fresh test process. Queue time is the database interval from acceptance to start. Samples are per revision.

| Keyed reminder workload | HTTP / unique | Completed/s | HTTP p50 / p95 ms | Queue p50 / p95 ms |
| --- | ---: | ---: | ---: | ---: |
| First replay burst | 192 / 128 | 54.0 → 42.1 | 45.4 / 151.0 → 55.6 / 171.4 | 15.9 / 31.6 → 19.7 / 51.7 |
| Warm unique | 576 / 576 | 76.7 → 91.6 | 53.8 / 116.2 → 48.3 / 80.8 | 18.0 / 53.7 → 16.0 / 33.3 |
| Warm replay | 576 / 384 | 56.5 → 67.8 | 38.3 / 144.1 → 38.9 / 79.6 | 14.4 / 63.4 → 14.3 / 36.0 |

All 1,088 logical operations per revision produced exactly one durable reminder. Zero model calls, provider sends or duplicate effects. Counts stayed at 627 SQL statements per 48 unique requests and 515 per 48 replay requests with 32 distinct IDs. The benchmark parser also rejected a candidate log with its unkeyed control removed. Warm replay varied from 32.6 to 84.6 tasks/s across A and 59.8 to 86.5 across B. Warm direction reversed between comparisons. The slower interleaved first burst remains a risk. There is no consistent warm slowdown or demonstrated production speedup. These reminder samples preceded the final change to existing-conversation admission, which this new-conversation fast path bypasses.

### Approval work

We used the same keyed client helper in both revisions and the same predecessor V1 conversation fixture, with a fresh database for each sample of ten conversations. Each elapsed time includes synthetic conversation and proposal creation, HTTP preview and reply, the due worker, Activity trace and privacy assertions. SQL counting was enabled identically. Only two of every ten decisions should execute. The separate recovery scenario follows the timing window. Standalone V1 on the original unkeyed client is useful for correctness only.

The first ABBA run (20 conversations per revision) changed completion p50/p95 from 249.7/474.8 to 337.9/820.4 ms, 3.32 to 2.39 conversations/s. SQL increased from 886 to 936 statements per ten. Twenty extra updates attempted to supersede old reads even when none existed. We folded them into the existing turn insert in `scale/intent.ts`, retaining the transactional fence. The paired rerun below uses the final implementation.

With ABBA BAAB and 40 conversations per revision, both builds returned 40 faithful previews and 40 correct decisions, with eight authorized mock sends and zero false accepts or false rejects. A → B results follow.

| Measure | A | B |
| --- | ---: | ---: |
| Setup through preview p50 / p95 ms | 84.8 / 211.7 | 95.8 / 209.8 |
| Setup through decision and trace p50 / p95 ms | 206.1 / 531.0 | 253.8 / 720.8 |
| Reply through decision and trace p50 / p95 ms | 107.0 / 390.4 | 133.0 / 374.8 |
| Complete conversations per second | 2.58 | 3.33 |
| Statements per ten conversations | 886 | 916 |

The third row subtracts the preview time for each individual sample before ranking. The original build had a 5.47 s first conversation, including 4.88 s in setup and preview. We kept it. It skews throughput. The higher complete conversation p95 (+190 ms) and reply median (+26 ms) on B merit monitoring. The small sample includes only eight positive writes per build and varies substantially across runs. It does not establish a speedup. SQL counts were identical across all four samples for each build. Each of the two authorized writes adds 15 statements, including transaction boundaries for recoverable preparation, immediate permission checks and independent receipt persistence. The other eight cases add zero statements. These guards are retained. No write was moved outside the required proof and durable claim.

### Final reminder rerun and sensitivity to load

We repeated the four-process-pairs experiment on the final migration including the canonical key constraint. It again produced 1,088/1,088 durable outcomes per build, no duplicates, unchanged SQL counts and zero model calls or sends. This time the first burst declined from 48.1 to 34.6 tasks/s (p50/p95 53.9/145.2 → 76.4/227.3 ms), warm unique from 84.2 to 70.6 (46.7/108.0 → 52.0/164.5 ms) and warm replay from 75.7 to 61.1 (33.4/79.1 → 40.4/113.6 ms). This regression was material. Unique batch times on B ranged from 375 to 1,359 ms, with variable local process CPU. The unkeyed control creates extra rows and work on A.

To narrow the time gap and equalize database growth, we ran an additional keyed-only comparison. Two preloaded test processes used separate fresh databases. A file barrier allowed one process at a time to submit a block of eight batches of six. The other process then ran the identical workload. The leader alternated after each unique/replay pair for 16 rounds. A second run reversed the starting leader. The application entry points, workload within each block and all original outcome assertions stayed unchanged. The unkeyed compatibility controls remain in the preceding independent runs.

| Per revision | HTTP / unique | Completed/s A → B | HTTP p50 / p95 ms A → B | Queue p50 / p95 ms A → B | Test and handler process CPU seconds A → B |
| --- | ---: | ---: | ---: | ---: | ---: |
| First replay burst | 96 / 64 | 49.75 → 51.38 | 46.34 / 229.47 → 51.73 / 153.34 | 17.89 / 59.07 → 19.39 / 33.47 | 1.12 → 1.12 |
| Warm unique | 1,536 / 1,536 | 82.55 → 85.71 | 49.60 / 108.79 → 47.97 / 100.84 | 16.92 / 42.43 → 15.48 / 42.28 | 18.08 → 17.59 |
| Warm replay | 1,536 / 1,024 | 75.68 → 72.65 | 34.35 / 71.04 → 34.64 / 84.39 | 12.55 / 28.86 → 12.29 / 36.79 | 13.00 → 13.89 |

Each revision completed 2,624 logical reminders from 3,168 submissions, zero duplicates and zero provider or model calls. One B turn used the test dispatch hint and was drained by the worker. The residual warm replay change was −4.0% throughput and +13.35 ms p95. The two independent replay comparisons were 75.49 → 70.30 and 75.87 → 75.16 tasks/s. The measured data cannot separate all contention from application overhead. The primary-key lookup of the retained replay hash shares the existing admission statement. There is no additional synchronous fast-path round trip to remove. Preserve this safety check. Track first-use and duplicate-heavy tail latency under a controlled deployment workload before setting a capacity target.

### Regression and release boundary

| Gate | Local outcome |
| --- | --- |
| Application | 3,603/3,603 unit in 60 files. 1,195/1,195 integration in four files on both sides of the SQL optimization, including 31 P0 safety and 33 M2 recovery cases. Root typecheck, lint, Next build (33 static pages) and standalone readiness passed. Next reported its existing lint command deprecation. |
| Failure injection | The first complete pass exposed a Calendar test counting calls from earlier cases. Clearing the two mock call histories at the start now checks exactly one lookup and one creation before and after the denied recheck. No production guard changed for this fixture. |
| Final migration guard | After those full runs the only change beyond documentation was the canonical-ID constraint, its inverse and migration fixture. A fresh PostgreSQL rerun passed 96/96 selected integration cases including all P0 and M2 cases. PostgreSQL and PGlite rejected the seeded mixed-case legacy ID. The PostgreSQL savepoint preserved the original ID. All 34 bootstrap migrations, nonempty bootstrap refusal, standalone readiness (503 on missing receipts, 200 after migration), empty rollback, vector isolation and verified copy of 136 synthetic rows in 39 legacy tables passed. Populated rollback had earlier refused to drop 39 receipts including nine dispatches and five acknowledgments. A parent deletion cascade was verified inside a rolled-back transaction. |
| Clients | 8/8 Expo tests and mobile typecheck, 16 web Chromium checks, six web/Expo Bot and memory checks, offline Expo web/Android/iOS exports and Expo web preview passed during this milestone. No client code changed. UI checks use synthetic HTTP responses. Database and worker checks exercise the application entry points separately. |
| Limits | No production data, payments, external sends, real providers, paid models, hosted Inngest delivery, regional latency or physical devices were tested. The profile measures local database statements and task timings. Model cost is unknown. Some interrupted reads still incur another model or provider call. A transport acknowledgment does not establish end-user receipt. Never assume an uncertain external write is safe to repeat. |

Re-review authority lifetimes, operational retention, export and deletion coverage at the next gate. The approval proof and release hold remain in force.
