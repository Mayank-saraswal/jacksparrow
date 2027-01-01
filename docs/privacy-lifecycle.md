# M3 · Authority lifetimes and private account data

Local review gate on top of `b1ac510c596584cd6c7b7b590370accdcd086ee1`. The production release hold still applies. No production schema, identity, storage, billing, provider, workflow registration or deployment change was made.

## What failed on the predecessor

The first four isolated integration cases used the real route handlers and job functions with fictional owners. Before application edits, both a delete/reinsert with the same membership ID and a role change followed by restoration let a queued reminder run. The test saw two tasks instead of one. Both old HTTP and SSE result lookups returned 200. A synthetic private summary appeared in a durable export step. A forced local FK violation still let the identity mock run and the worker report deletion. The old job also capped summaries at 5,000 and audit rows at 10,000. A separate reproduction during this pass found a sent-mail body in the style generator's durable step. These observations are local reproductions.

## Authorization design

Postgres remains authoritative for membership and grants mirrored into Hedwigs. The new migration is `prisma/migrations/20261231010000_privacy/migration.sql`. The runtime uses the existing claims, leases, proof and delivery records.

1. Clerk's verified webhook updates the mirror synchronously under an organization transaction lock. A watermark orders events and external membership revisions. Removal wins an equal-time tie over a live event for the same membership. A removed source cannot authorize a subsequent update. A new external membership requires a create. Only the exact Clerk admin role maps to admin. Signed redelivery can retry the offboarding notification. `jobs/orgs.ts` and `jobs/offboarding.ts` check current state before delayed work. An inactive membership cannot be restored by a stale async notification.
2. On insert, role, ID or principal change, the database assigns a fresh access key and database-clock cutoff. The retirement trigger fences active turns, stops open non-approval tasks, drops private child results and invalidates workspace session and vector evidence. Reads of previous workspace conversations, tasks and Bot rooms fail their epoch cutoff, even with a reused ID. Legacy rows start in the original epoch. The JS cutoff rounds toward exclusion at submillisecond boundaries. The primary Bot identity survives. Historical room handles cannot edit groups or specialists. Linked chat removal retires active turns, pending deliveries and indexed memories. The channel worker and delivery job recheck their respective destinations.
3. The admission and worker path in `server/scale/intent.ts` checks the current principal, conversation, version, grant and budget. An unambiguous, fresh, personal Cloud read snapshots just its adapter. An unrelated refresh need not invalidate that turn. General chat, uncertain tool selection, follow-ups and the deterministic reminder proof retain the conservative grant set. Reconnect for completed scoped reads rechecks the selected grant. Tools check before dispatch and after return. The original conversational approval proof and immutable effect rules still apply. Membership loss cannot authorize a retry of an uncertain write.
4. Protected tRPC procedures check authority before and after execution. Private settings use a separately authenticated account procedure during the grace period. Inaccessible memory and pending-action lists preserve the empty or zero response. Account and Bot APIs never accept an input owner ID. Activity, memory, metrics and trace queries scope by current audience. The long-lived live route rechecks on hints and heartbeats. Hints contain no result body. The draft stream checks its Gmail, style and audience stamp before generation and before forwarding chunks. Ordinary transcript retention is separate from live provider access.
5. OAuth binds state, actor, workspace epoch and, for Zendesk, the chosen site. The callback rechecks administrator authority and the active organization. The key endpoint checks account availability. A backfill requires a grant from issuance, including the actor and current connector account. Retries recheck before each provider read and publication. Old unbound wakes cannot acquire a fresh grant. Mail indexing re-reads the scoped source and locks the entity and account for the final local write. Eager summaries and writing-style sampling use the personal Gmail pipeline. Delayed model output requires the original grant. A style delete clears local samples and the profile, disables automatic resampling and invalidates pending jobs. An explicit settings backfill creates a new version.
6. Connector keys remain in the provider layer. `server/privacy/content.ts` additionally detects common pasted credential and private-key formats at ingress, model, tool and export boundaries. Connector configuration, credentials, export bodies, sample bodies and raw provider errors have no place in the new step results. The detector is a conservative extra guard and cannot recognize all possible secrets in arbitrary text.

### Trust and concurrency limits

The authoritative local transition occurs when the signed webhook commits. No external IdP is consulted synchronously for every read. During an upstream delay, the last accepted mirror can remain valid. Before rollout, reconcile existing memberships, drain old workers and establish webhook delivery monitoring. On a suspected stale mirror, suspend affected processing and verify membership before resuming. Unknown, unsigned or unverifiable scopes fail closed. A trusted provider may already have accepted an operation when permission is withdrawn. Local checks can stop the next call, suppress publication and preserve uncertainty. They cannot revoke bytes already received by a client or unwind an in-flight remote request. Corsair's OAuth exchange persists inside its own SDK boundary. A revocation during that exchange requires operator reconciliation of the provider grant. Connection and delivery checks do not supply a distributed transaction.

## Personal content export

The [version 2 option](personal-export.md) in web Account settings adds a confirmed download of eligible personal text and structured outcomes. It has separate authorization, size and retention rules. The existing inventory and its worker remain available.

## Version 1 inventory and retention

The original export is a deliberately limited personal data inventory. It is useful for reviewing what categories exist. It omits free-form text, raw payloads, keys and shared records. It is not a complete portability or legal-discovery archive. Ownership below describes the product's access rules. Jurisdictional retention and legal-hold scope require review before release.

| Data and authority | Export allowlist | Retention and deletion |
| --- | --- | --- |
| Personal profile and preferences from account settings | Local ID and creation time, selected recall, notification, time-zone and quiet-hour settings | Until request or account deletion. Identity provider deletion has its own verified stage. |
| Chat, primary and specialist Bot activity owned by this Clerk user | Personal conversation and message IDs, times, actor roles, Bot roles, flags and revisions. Group messages require the current audience. | Original transcript lasts until explicit conversation or account deletion. Workspace transcripts owned by this user remain inaccessible after a membership change. Private Bot child result copies are retired on workspace revocation and swept after 24 hours in batches of 200. The original answer stays in chat. |
| Personal task and run evidence, pending actions and verified receipts | Personal non-Bot task IDs, kind, state and times. No action payloads, account references, drafts or goals. | Task and action evidence follows the parent until deletion. Existing M2 immutable effects cascade with the parent action. Active intent expiry is 15 minutes, status retention 30 days, compact replay digests up to 90 days on normal maintenance. See [effect recovery](effect-recovery.md). |
| Model memory and derived state | Authorized personal memory IDs, kind, times, scope and version where available. No values, source text, vector or workspace memory. | Memory lasts until its configured expiry, correction, forget or account deletion. Working sessions expire in 10 minutes. Removal invalidates pending extraction. Local forget invalidates an inventory and leaves the original chat and remote memory lifecycle separate. |
| Personal mail summaries, style samples and embeddings from connectors | Summary IDs and dates, style profile ID, date and sample count | Account disconnect clears personal mail derivatives. Profile deletion revokes the sampling version. Personal app erasure also removes local connector credentials, entities, events, mail tables and embeddings. Provider originals and previously copied external data remain under their providers' policies. |
| Organization shared inboxes, assignments, shared provider accounts and billing | Excluded | Workspace records and other owners survive personal erasure. Memberships are removed and assignments released. Existing org retention policy and active holds apply. Billing and compliance records may outlive an account. |
| Audit logs, replay protection and privacy receipts | Only the actor's personal audit ID, action, target type and date. No metadata, IPs or org rows. | Existing audit retention continues. Minimal webhook watermarks and completed deletion fences persist to block replays. Completed erasure drops the raw actor ID. A digest is pseudonymous. Unfinished stages keep the ID for recovery. |
| Export manifest and private objects | Self only via a ticket and current session | 24 hours of download eligibility from request, then bounded cleanup. Withdrawal can expire access earlier. Storage failure is visible and requires retry or repair. No guarantee of remote backup erasure. |

### Export and account deletion

Open **Settings → Your data** on the web. The settings controls use `server/api/routers/account.ts`. The inventory worker stores one allowlisted projection per private object and only counters and references in the workflow. Keyset pages hold up to 250 rows. The limits are 1 MiB per page, 512 pages and 32 MiB in total. Over-limit archives fail without offering a truncated download. A fresh request coalesces with a live one. The existing clock rediscovers dropped or interrupted builds and reaps expired manifests. Failed builds can require cleanup at expiry. Read `/api/account/export?ticket=<uuid>` for a streamed JSON array or append `&page=0` for one page. The server checks identity, expiry, manifest and digest around each private read. Downloads use no-store and never expose a storage bearer URL. Pages are individually current when read. A long export is not a point-in-time database snapshot.

Deletion requires the signed-in owner's verified primary email and the version returned by account status. The grace period is seven days. Cancel requires the exact ticket before the server deadline, rotates the version and leaves canceled sends and paused tasks stopped. Existing unconfirmed legacy deletion dates do not authorize the new worker. During grace, owner writes and new work are fenced. Review hold status before proceeding with any operator intervention.

The existing daily sweep selects up to 100 due tickets. A five-minute lease and monotone fence protect each attempt. Active legal holds block personal cleanup. The worker checks the private exports bucket, verifies removal under the exact legacy and ticket prefixes, removes local personal rows transactionally, checks for residual rows, then verifies Clerk absence. The Clerk stage reads before a repeat, and requires a resource-not-found response. A failure commits no completed receipt. Backoff starts at 15 minutes, with a maximum of eight attempts. Actual recovery timing also depends on the daily sweep. After exhaustion, inspect the restricted stage and reason, reconcile the exact outstanding store and verify holds before controlled requeue. Never clear the tombstone to unblock a retry. If private storage is unavailable or public, cleanup stays incomplete. There is no claim of erasing Gmail, Calendar, remote memory, prior downloads, external backups or old workflow history.

## Staging and rollback

1. Preserve an encrypted backup and verify the baseline ledger. Drain old producers, workers and writes. Reconcile legacy deletion requests manually and let outstanding legacy signed downloads expire. Review retention with the workspace owner. Validate a private export bucket, permissions, lifecycle rules, webhook signature and identity error contracts in authorized staging.
2. Apply the additive migration before switching traffic. It introduces SQL-owned columns, tables, functions and triggers. Budget for the locks and rewrites of existing tables with UUID defaults. Check readiness with `/api/health`, then verify synthetic membership rotation, owner-only download and cancellation. Stop on a mismatch. No automatic reactivation or backfill of historical authorizations.
3. Offline rollback is guarded by `prisma/rollback-privacy.sql`. Active watermarks, erasure records, archives, changed memberships, disabled sampling or scoped intents prevent removal. Retain the schema and roll forward if a guard trips. Do not resurrect a retired identity or deploy old unfenced workers. A migration rollback cannot recover erased personal data.

## Local verification

| Gate | Direct evidence |
| --- | --- |
| Workspace and Bot lifetimes | `tests/assistant.integration.ts` cases starting `M3` exercise POST, runIntent, GET and SSE after rejoin and role restoration, selected and unrelated Neon grant rotation, and credential-bearing attachments. `tests/bot-scenarios.ts` covers old group edits, historical rooms, worker result retirement and live removal. `tests/memory-scenarios.ts` covers private versus workspace recall, rejected extraction, linked identity change and forgotten evidence. |
| Identity and worker limits | `tests/privacy.integration.ts` exercises signed webhook ordering, stale admin backfill, old offboarding jobs, an open SSE subscription, account rotation during summary generation, source changes during embedding, deletion during indexing, writing-style deletion during embedding and fresh opt-in. The SDK test in `tests/connectors.integration.ts` stubs the epoch lookup and exercises the real OAuth redirect and callback. `tests/cloud-keys.integration.ts` stubs account availability and exercises key save, rotation and disconnect in an isolated schema. |
| Export and erasure | The same privacy suite calls account tRPC procedures, real job handlers with a recording step shim and authenticated download GET. Tests include 5,001 summaries, 10,001 audit rows, foreign rows, tampering, expiry, forget during read, lost wake, hold, FK failure, ambiguous Clerk failure before and after acceptance, concurrent retries, cancellation, replay, stale reactivation and shared records. `src/server/privacy/storage.test.ts` tests public bucket refusal, download bounds, path checks and verified removal against a fake SDK. |
| UI and migration | `tests/privacy-ui.mjs` mounts the account component with synthetic tRPC hooks in Chromium at 390 and 1280 pixels using keyboard input and reduced motion. `tests/browser.mjs` and `tests/bot-ui.mjs` cover existing web and Expo surfaces. `tests/vector.mjs` refuses active rollback, then rolls back, reapplies and unwinds the schema on disposable PGlite. `tests/bootstrap.mjs`, `tests/verified-copy.mjs` and `tests/standalone.mjs` exercise bootstrap, copy validation and readiness. |

### Reproduce locally

Use installed project dependencies and a dedicated loopback PostgreSQL server with pgvector. No real application credentials are needed. Each invocation of the database setup below needs a fresh test database name. Never point the setup at a shared database.

```sh
export NEXT_TELEMETRY_DISABLED=1
export PATH="$PWD/node_modules/.bin:$PATH"
export TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55473/hedwigs_testm3fresh
node scripts/test-database.mjs
vitest run --config vitest.integration.ts --reporter verbose --testTimeout=60000 --hookTimeout=60000 --no-file-parallelism
npm run typecheck
SKIP_ENV_VALIDATION=1 next lint
vitest run --maxWorkers=1
node tests/vector.mjs
node tests/verified-copy.mjs
node tests/bootstrap.mjs
export SCREEN_DIR="$(mktemp -d)"
node tests/privacy-ui.mjs
node tests/browser.mjs
node tests/bot-ui.mjs
(
  cd mobile
  npm run typecheck
  npm test
  CI=1 EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 EXPO_NO_DOTENV=1 node_modules/.bin/expo export --platform web --platform ios --platform android --max-workers 1 --output-dir "$SCREEN_DIR/offline"
)
```

For a production-mode local build, use another empty test database prepared with the same setup. Pass both `DATABASE_URL` and `DIRECT_URL` as that loopback URL, the dummy public key from the standalone fixture, `SKIP_ENV_VALIDATION=1` and telemetry disabled. Run `next build` then `node tests/standalone.mjs`. These are compile and local server checks only.

To compare the route on both revisions, set `HEDWIGS_REMINDER_PROFILE=loopback` and append `tests/assistant.integration.ts -t 'reminder profile'` to the integration command. Save verbose logs from two fresh databases per revision and feed them to `node scripts/reminder-report.mjs log1 log2`. Use a third fresh database and `HEDWIGS_SQL_PROFILE=1` for statement counts separately. The fixture uses eight sequential batches of six concurrent requests, checks the exact reminder time and persisted outcome, enforces 428 on unkeyed writes and counts provider calls. Statement counts measure the Prisma client boundary. Elapsed time also includes work inside PostgreSQL triggers.

### Results in the isolated review workspace

The final production code passed typecheck, Next lint, Next build (33 pages), and standalone HTTP readiness. The standalone server returned 503 without the privacy schema and 200 after installation. The empty rollback and re-application succeeded. The active deletion rollback was refused. Bootstrap applied 35 migrations and refused a second bootstrap. Verified copy checked 39 source tables and 136 fictional rows, including the rollback-on-mismatch case.

3,607 unit tests passed. The fresh full integration run passed 1,216 tests. A focused run passed 28 tests including a subsequent 24-hour worker-copy retention assertion. The focused and full runs overlap. The full command used the final application code. Test-only coverage for retention was added after it started.

Early working runs exposed two compatibility issues. A revoked briefing remained waiting and missing-workspace reads threw instead of returning empty results. The fixes terminalize revoked work and keep inaccessible lists and counts empty. Some development runs overlapped schema and worker edits, so fresh test processes and databases were used for the release-gate counts above. No baseline assertions were relaxed.

The new account component passed both keyboard viewport checks. Existing Chromium runs passed 16 web and six web/Expo checks. Mobile typecheck, eight client tests and offline Android, iOS and web exports succeeded. This covers local browser components with service doubles and Expo web rendering. It does not establish physical-device behavior or a real Clerk sign-in.

### Matched reminder diagnostic

The control was the clean M2 parent. The candidate was this M3 code. Both used the same local Node runtime, four-CPU quota, 16 GiB memory limit, disposable PostgreSQL 17 with pgvector and JIT disabled. The HTTP handler and workers are real, authentication and providers are synthetic, and there is no network transit. The first batch includes process warm-up. Each pair below is M2 → M3. The separate profiling process counts statements per 48-submission round.

| Workload | Requests / durable per revision | Durable/s | Response p50 ms | Response p95 ms | Queue p95 ms | Statements |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| first | 96 / 64 | 43.8 → 43.5 | 54.6 → 56.6 | 156.7 → 185.1 | 45.7 → 41.5 | 515 → 516 |
| unique | 288 / 288 | 68.7 → 60.9 | 62.3 → 64.8 | 137.1 → 176.6 | 55.7 → 70.8 | 627 → 628 |
| replay | 288 / 192 | 61.2 → 43.8 | 45.4 → 55.6 | 83.7 → 137.7 | 38.7 → 66.5 | 515 → 516 |

A second comparison kept both processes loaded and alternated the first runner per round. A second pair of fresh databases reversed the labels. Each revision processed two first rounds and 32 warm rounds each for unique and replay traffic. This reduces time-of-run bias. The fixture body, payloads, effect checks, six-way contention and application code were unchanged. The benchmark wrapper only adds barriers between rounds.

| Alternating | Requests / durable per revision | Durable/s | Response p50 ms | Response p95 ms | Queue p95 ms | CPU seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| first | 96 / 64 | 37.0 → 39.3 | 70.7 → 71.0 | 166.4 → 172.6 | 46.9 → 47.8 | 1.5 → 1.4 |
| unique | 1536 / 1536 | 77.5 → 73.4 | 49.3 → 55.8 | 128.0 → 121.9 | 51.1 → 50.3 | 19.6 → 19.1 |
| replay | 1536 / 1024 | 72.1 → 59.2 | 36.6 → 44.3 | 86.0 → 99.9 | 38.6 → 42.7 | 14.3 → 15.2 |

Each revision completed 2,624 distinct reminders from 3,168 submissions in the alternating experiment. No duplicate reminders, model calls or external sends occurred. The bounded worker-copy cleanup runs once per sweep. Local measurements include database trigger overhead and shared-machine variation. No inference or provider cost can be estimated from this workload. Preserve the earlier M2 replay p95 observation (71 → 84 ms) and approval p95 observation (531 → 721 ms) as separate M4/M5 investigation items. This pass did not rebaseline approval cost or relax proof, recovery or receipt semantics.


The alternating comparison shows a remaining regression. Warm unique throughput fell about 5%, with a slightly lower p95. Replay throughput fell about 18%. M3 took longer to drain 27 of 32 paired replay rounds, including 13/16 in the first pair and 14/16 after reversal. Replay rates by pair were 65.3 → 50.4 and 80.4 → 71.7 durable operations per second. The absolute timing moved with machine load, but the direction persisted.

The only extra client statement in the matched unique round was the worker-copy cleanup. In separate rolled-back local `EXPLAIN ANALYZE` probes, an empty cleanup took 0.114 ms. For 500 fictional inserts in each of three tables, the new user, task and intent triggers respectively accounted for 59.5, 25.0 and 33.7 ms in total. This bulk probe excludes concurrent contention and cannot attribute all request latency. The remaining cost of repeated membership, grant and privacy checks under contention needs investigation at the next performance gate. Do not remove revocation, receipt or replay checks to improve the numbers.

The existing v1 evaluation ran 10/10 synthetic scenarios with zero false accepts and zero false rejects. Its small mock workload does not supersede the separate M2 approval baseline. The deployment hold, provider and identity staging checks, physical-device verification and the next milestone remain open.
