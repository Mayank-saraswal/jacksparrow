# Stage 2 follow-up • deterministic reminder latency

## Decision

Keep the durable path and the release hold. The old 96 HTTP requests/s included 16 extra reminders. The comparable Stage 2 code sustained **37.4 → 88.5 unique completions/s** on the warmed replay workload. The same change helped the no-replay workload and the controlled CPU contention case. No database migration, deployment, permission change, new service or paid call is needed to review this patch.

The performance comparison starts at `14c571aa1337ab3c029bd43c257fbb13bf967018`. Commit `18ebcd6` adds the measuring code alone. The same harness ran against it and `d626cc5`. Commit `57e3cd9` adds failure tests and an offline aggregator.

## What the old number measured

The `8c8a60a` handler stripped the unknown `requestId` during Zod parsing. Its archived burst consumed 48 responses in about 0.5 s, persisted 48 tasks for 32 intended reminders and missed the quiet tenant in the scheduler sample. Counting only the intended keys gives a nominal 64/s, but that run failed correctness. There were no durable intents to drain or time. In the archived `14c571a` burst, 36 HTTP requests/s produced 32 tasks in 1.372 s including recovery, or 23.3 correct completions/s.

A fresh archive of `8c8a60a` with the preserved synthetic fixture reproduced **48 tasks for 32 keys**, 16 duplicates and a missed quiet tenant. That first-use sample ran at 50 HTTP/s with 88 / 327 ms p50 / p95. Switching only the index sequence and key count to 48 distinct operations gave 48 tasks at 41 HTTP/s and 103 / 334 ms. Both used six sampled connections and zero sends or model calls. Host variability is substantial even on unchanged code. These historical checks count task rows only. We use the repeatable keyed route comparison below for the performance decision.

We also reran the original `scale load on the chat route and scheduler` test without SQL profiling. Each row is a single first-use burst. The sweep happens after the timed requests.

| Revision | HTTP/s | HTTP p50 / p95 ms | Tasks / duplicate effects | Drain ms incl. POSTs | CPU ms | Connections | Commit / changed-row deltas |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Stage 2 before | 29 | 103 / 582 | 32 / 0 | 1,708 | 2,046 | 6 | 459 / 546 |
| Optimized | 73 | 44 / 203 | 32 / 0 | 691 | 795 | 6 | 244 / 514 |

Both runs left one intent for recovery, ranked the quiet user second in the 200-row sweep against 240 competing tasks and made zero model calls or sends. PostgreSQL statistics here include harness setup and the noisy-tenant sweep. They are different from query counts measured separately below.

## Matched route comparison

The fixture calls the actual Next `POST /api/chat` handler and consumes the body. Clerk, Inngest transport and providers are synthetic. Each independent process uses one fresh local database, one user with seven fixture bindings, `Asia/Kolkata`, one message, no conversation ID and eight sequential bursts of six concurrent calls. The message is `Remind me tomorrow morning to review item N`. Replay indexes are `4*batch + [0,1,2,3,0,2]`. The all-unique control uses `6*batch + [0,1,2,3,4,5]`. The compatibility control omits the key only on unique inputs. It has no durable admission, intent queue or replay protection.

Each keyed round includes one immediate `dueIntents` sweep plus serial `runIntent` for every remaining row. The fixture checks one conversation per key, exact task count and label, wake time, time zone, state, assistant response, reminder cursor, keyed output ID, terminal intent, cleared input, one attempt and ordered DB timestamps. Every operation below passed. Model calls and Gmail sends stayed at zero. Worker dispatch hints are counted separately. No inference cost was incurred. Hosting cost remains unknown.

Two processes per revision ran with ordinary CPU affinity and no other project jobs. Each had one first-use replay round followed by three rounds per mode in rotating order. First use includes application warm-up and an already seeded pool. It excludes test imports and database initialization. Each first-use row pools two 48-request rounds. Each warm row pools six. Rates divide total counts by the sum of timed intervals. Percentiles are nearest ranks of pooled observations.

| Workload | Code | POSTs / unique completed | HTTP 202 / jobs drained | HTTP/s | Unique/s incl. drain | HTTP p50 / p95 / p99 ms | Queue p50 / p95 / p99 ms | Intent p50 / p95 / p99 ms | Process CPU ms / completion |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| First use, replay | Before | 96 / 64 | 35 / 3 | 40.3 | 25.5 | 85 / 380 / 469 | 10 / 211 / 583 | 45 / 290 / 610 | 47.6 |
| First use, replay | After | 96 / 64 | 25 / 0 | 74.2 | 49.0 | 46 / 186 / 202 | 17 / 61 / 85 | 25 / 86 / 119 | 21.2 |
| Warm, replay | Before | 288 / 192 | 104 / 8 | 58.9 | 37.4 | 67 / 143 / 242 | 9 / 36 / 637 | 36 / 102 / 650 | 31.5 |
| Warm, replay | After | 288 / 192 | 90 / 0 | 134.4 | 88.5 | 30 / 59 / 76 | 11 / 28 / 35 | 17 / 36 / 44 | 11.5 |
| Warm, unique | Before | 288 / 288 | 19 / 19 | 48.3 | 43.8 | 92 / 155 / 196 | 9 / 336 / 776 | 35 / 349 / 808 | 28.0 |
| Warm, unique | After | 288 / 288 | 0 / 0 | 90.7 | 90.2 | 44 / 106 / 161 | 14 / 44 / 59 | 21 / 59 / 76 | 10.7 |
| Warm, unkeyed unique | Before | 288 / 288 | 0 / 0 | 120.8 | 120.8 | 43 / 93 / 113 | — | — | 12.5 |
| Warm, unkeyed unique | After | 288 / 288 | 0 / 0 | 130.6 | 130.6 | 37 / 80 / 175 | — | — | 11.6 |

A replay can receive 202 while the original request is still executing. Only persisted answers and scheduled tasks count toward completions. HTTP time spans the request through body consumption. Queue time is `started_at - created_at`, and intent time is `ended_at - created_at`. Both exclude waiting to be admitted. The through-drain denominator covers the whole burst sequence from the first request through worker recovery. Post-run correctness queries are outside the timers. Median RSS samples for warm replay were 298 → 277 MiB. CPU covers the Vitest process including Prisma, excluding the Postgres server and separate contention process.

### Contention and uncertainty

Linux x86-64, Node 24.22.3, Prisma 6.19.3, PostgreSQL 19.0, four CPU quota, five eligible logical CPUs and 16 GiB memory. The local fixture substitutes `real[]` for unavailable pgvector. No vector operation is exercised. For another pair of trials, the test process and its children used CPUs 0 and 1. The busy case added one bounded CPU loop in that same affinity set. Postgres retained normal affinity. Each row below has three warm rounds per revision, 144 POSTs per side. All intended reminders completed once.

| Warm workload | Completed per side | Unique/s before → after | HTTP p50 / p95 ms before → after | Queue p50 / p95 ms before → after |
| --- | ---: | ---: | ---: | ---: |
| Two CPUs, replay | 96 | 35.7 → 95.3 | 71 / 147 → 29 / 51 | 8 / 285 → 11 / 20 |
| Two CPUs, unique | 144 | 40.3 → 106.6 | 96 / 178 → 41 / 69 | 9 / 191 → 15 / 29 |
| Two CPUs busy, replay | 96 | 35.1 → 74.1 | 78 / 129 → 38 / 71 | 11 / 34 → 14 / 43 |
| Two CPUs busy, unique | 144 | 36.1 → 87.7 | 130 / 188 → 49 / 81 | 13 / 25 → 16 / 37 |

The median queue interval grew as admission got faster. Under contention the queue p95 also grew. The claim limit is unchanged. Busy replay intent p95 still fell from 75 to 49 ms. Ordinary warm replay completion rates varied from 34.0 to 41.5/s before and 72.9 to 112.8/s after. The unkeyed unique control remained faster on the ordinary pooled run, 130.6 vs 90.2/s after optimization. It was close on the pinned runs, 109.6 vs 106.6/s and 87.9 vs 87.7/s busy. The remaining difference includes request serialization, grants, worker capacity and an authorized status read. These samples cannot establish a universal cost floor. No evidence here justifies removing those checks or introducing another service.

These are local closed-loop measurements. No live Neon network, deployed workers, physical device, real identity provider or actual notification delivery was timed. Real recovery after a lost wake can wait until the next scheduler tick. Small samples make extreme percentiles unstable. Different process startup and host load matter. No production service level or new release approval follows from this result.

## Query evidence and changes

Prisma query events were enabled in a separate run. Only operation, relation or advisory-lock class, count and aggregate elapsed milliseconds were retained. This counts SQL statements including transaction control and the sweep, with each multi-write statement counted once. It does not measure packets, index touches or all work inside Postgres. Event callbacks can lag a boundary by one statement. Elapsed durations overlap across calls.

* The warm replay round reported **1,144 → 515** statements for 48 POSTs and 32 results. Explicit BEGIN and COMMIT pairs dropped from 145 to 80. The old path needed one extra claim during drain. The first replay round needed zero drains on either side and reported 1,139 → 515.
* The warm unique round reported **1,588 → 627** events including one delayed setup task count on the old side. Both reported zero drains. The old replay path performed 96 user reads, 32 preference reads, 64 conversation reads and 32 history reads. None remained as standalone lookups on the optimized replay run. Its chat and grant checks execute in SQL.
* Warm replay aggregate request-lock time was 452 → 113 ms. Owner admission locks were 583 → 280 ms, despite acquiring the owner lock on all 48 requests instead of 32. Claim lock time rose from 5 to 77 ms. The measurements show a shift toward contention at the unchanged worker limit.
* `src/server/scale/intent.ts` batches the two ordered transaction locks and a fresh-snapshot statement for validated new private morning reminders. It checks the prior key, identity, digest, queue capacity and grants, ensures the user exists, then creates the conversation and queued intent atomically. A prior key never creates a conversation. A conflicting or deleted binding returns 409. A full queue returns 429. Other paths retain normal admission.
* `src/server/scale/morning.ts` runs only after the regular claim. It requires the original new-chat digest, an explicit time zone, an empty owned private web thread and the narrow one-shot text grammar. No draft reference or attachment qualifies. The reminder label is inert. Workspaces, linked channels, resumed conversations and other grammar continue through the shared runtime. `goals.ts` supplies the same scope, time validation, expiry and budget. `goal.ts` reuses up to 32 Intl formatters, with offsets calculated for each instant.
* One parameterized statement gates task creation, both messages, the versioned follow-up cursor, conversation timestamp and terminal state on the same `currentTurn` fence. It checks the persisted input, version, lease, expiry, grant snapshot and owner. A failed insert rolls the statement back to the accepted phase so a later owner of the lease can retry safely. The worker skips the incomplete-result update only after a confirmed commit. It still checks for a successor. The API still reads the authorized durable result.
* The new tests in `tests/assistant.integration.ts` cover a real output-ID collision, rollback and racing retry, immediate Hinglish cancellation, parity with an existing conversation, conflicting admissions, inert approval-like labels, stale claims, revocation, stop and expiry. The existing scale checks cover digest and tenant conflicts, Expo lost-response recovery, approval receipts, replay, ordering, caps and drain. `src/lib/reminder-zone.test.ts` covers DST, year rollover, fractional offsets and invalid zones.

## Repeat locally

Use the locked dependencies, generated Prisma client and a disposable loopback Postgres instance. Run each variant in an isolated copy of the indicated commit. Each run needs a distinct, unused database name with the local guard prefix. The setup refuses to reuse an existing database. The report script comes from `57e3cd9` or later and accepts verbose profile logs from either revision.

```sh
export PATH="$PWD/node_modules/.bin:$PATH"
export TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55446/hedwigs_testperf_unique_suffix
node scripts/test-database.mjs
HEDWIGS_REMINDER_PROFILE=loopback vitest run --config vitest.integration.ts \
  --reporter=verbose tests/assistant.integration.ts -t 'reminder profile' > run1.log
# Repeat on another empty DB for run2.log
node scripts/reminder-report.mjs run1.log run2.log > measured.json
```

Use `HEDWIGS_SQL_PROFILE=1` alongside the profile flag in a separate process and aggregate its log separately. For the affinity variants prefix Vitest with `taskset -c 0,1` on a host offering those CPUs. For the busy variant also start `taskset -c 0,1 node -e 'let t=Date.now()+60000;while(Date.now()<t){}'` in the background immediately before Vitest and stop that local load process when Vitest exits. Each trial here ran for less than 20 seconds. The evidence archive includes per-round samples and the exact run order.

For the historical burst use the [original fixture instructions](scale-reliability.md#reproducing-the-measurements) and select only `-t 'scale load on the chat'`. For safety coverage run the regular integration suite without profile flags on another fresh database. The targeted selection is `-t 'scale |chat persists a reminder'`.

## Regression gate

| Check | Local result |
| --- | --- |
| Focused chat, scale and racing wake tests | 30 passed |
| Unit | 3,603 passed in 60 files |
| Full integration, fresh loopback database | 1,094 passed in 3 files |
| Next typecheck and lint | Passed, no ESLint warnings or errors |
| Next 15.5.19 production-mode local build | Passed, 32 pages |
| Standalone readiness | Refused incomplete schemas including missing scale tables, then HTTP 200 with local pgvector and all migrations |
| Chromium | Desktop and mobile-width UI fixtures passed, including chat recovery, approval rendering and keyboard focus |
| Expo | Typecheck and 8 client tests passed. The integration suite also covers a lost POST response and authorized refetch across Expo and web. |

The UI fixtures use simulated HTTP responses. Only the integration and benchmark paths exercise the real route against Postgres. The build used a public test key, validation bypass for local fixture configuration and local DSNs. No production override was enabled. No live provider, production database, native device or remote worker was used. Earlier patch files, the paused automation and deferred milestones remain untouched.
