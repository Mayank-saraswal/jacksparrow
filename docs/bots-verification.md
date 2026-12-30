# Persistent Bots • Stage 3 review

Review branch `review/chat-permission` in `/workspace/hed-chat`. Start at the verified Stage 2 commit `4b2af0f1a85358b2a9d81babd755048d23263541`. See [ADR 003](bots-adr.md) for sources, versions, alternative designs, threat boundaries and sequence. This change is local. The existing production hold and paused automation remain in effect.

## Try it in a synthetic session

Open Bots from the main chat or visit `/dashboard?room=roster`. Hedwigs remains pinned. Create an analyst called Mira and a writer called Kavi. Leave both permissions off. Make a group with these two specialists. Try `status`, `@Mira plan ka review karo` and `@Mira @Kavi Compare the two options`. Compare the private conversations with the group, open a reply, then change the group. A new audience starts with no prior group context. An old result link should stop resolving. Use the original primary conversation for approval, attachments and full connector features.

Specialists are created explicitly. Handles use 1–24 ASCII letters, digits, underscores or hyphens and start with a letter. Group titles can include Hindi. There are up to 24 specialists and 50 groups per owner and scope, with one to five specialists plus Hedwigs per group. Disable and re-enable preserves identity. Disabled participants close their rooms until removed or re-enabled. Changing the name, scope settings or membership advances affected room revisions and cancels pending turns. An owner retains historical direct text, including previous names shown under the current profile name. Previous versions never enter a new model prompt. Old group versions remain stored but hidden. There is no human invite, cross-owner team sharing, arbitrary persona script or background model process.

## Requirement and evidence matrix

| Status | Scope | Implementation and evidence |
| --- | --- | --- |
| Implemented and tested | Owner, workspace, direct and group identity | `20261230020000_bots/migration.sql` provides durable profiles, uniqueness, participant lists, grants, revisions, receipts and child records. `src/server/bots/rooms.ts` has strict schemas, versioned edits and short owner locks. `tests/bot-scenarios.ts` covers racing primary creation, duplicate and cross-user access, changed audience, name, profile, workspace and account. A workspace roster still belongs to the individual. |
| Implemented and tested | Admission, audience, ordering and result links | `src/app/api/bots/route.ts` checks Clerk and membership. The chat route and `scale/intent.ts` bind room and audience to the key and commit the user message, intent, ordered turn and wake state together. The intent itself is the durable work queue. `bot_current` gates status and versioned SSE. History uses 40-row keyset pages. `?room=bot-…&result=<request-uuid>` and `hedwigs://bots/bot-…/<request-uuid>` use a single-result lookup with all normal checks. Generic history, rename and deletion exclude the reserved namespace. Tests exercise six concurrent POSTs, stale links, other owners, lost responses and conditional 304 reads. |
| Implemented and tested | Bounded delegation | `src/lib/bot-contract.ts` and `src/server/bots/work.ts` route only leading user mentions in a group. Default one lead. At most two independent recipients, depth one, no recursive entry point. Child key is root plus recipient. A role receives the current goal and at most four same-revision plain text exchanges, clipped to 400 question and 500 answer characters each. No secrets, raw mail, tools or private memories are inherited. Two replies yield one attributed answer in requested order, with a deterministic source list in the parent receipt. This is composition, with no extra synthesis model or independent factual verification. Hostile output can still contain misleading text. It cannot dispatch tools, authorize an action or add recipients. |
| Implemented and tested | Crash, budget and cancellation | Per-root five-minute deadline, two active slots, four model attempts total, three worker attempts, 12,000 conservative units per reservation, 11,000 UTF-8 bytes maximum for prompt plus instructions and 640 output tokens. The model timeout is at most 18 seconds. SDK retries are disabled. Claim and completion require current fence, live permissions and audience. The trigger stops canceled work. A reclaimed worker can reuse a matching completed sibling. Reservations for attempted calls remain charged even if receipt or usage is unknown. `reserveBotAction` checks the monthly plan and increments the real usage row in the same transaction as the fenced call checkpoint. The last-allowance test races two rooms. A plan denial ends as `limit` and does not trigger provider backoff. Tests cover 429, lost wake, lease takeover, delayed child, budget exhaustion, stop and revoke. A crash can still require repeating a read or model call within the cap. |
| Implemented and tested | Personal capabilities | Default text only. Opt in to an exact private morning reminder or read-only synced Gmail priorities for the one connected account. No provider write capability in specialist rooms. Reminder task and success receipt commit together. Grant rotation blocks old results. To change accounts, explicitly turn access off, save and grant again. Group and workspace rooms are text only. `tests/bot-scenarios.ts` covers the Hinglish priority request, denials, ambiguous approval, draft replay and account change. |
| Already supported and regression tested | Primary experience, linked identity, provider actions and delivery | Existing `agent/runtime.ts`, `scale/worker.ts`, `scale/intent.ts`, `scale/capacity.ts` and `api/live` provide the primary chat, verified approval and receipt handling, lease expiry, capacity, backoff and reconnection. The optimized first-turn reminder bypasses roster reads. `tests/assistant.integration.ts` includes exact Gmail timeout read-back, stale and mixed approvals, Telegram preview and identity checks, WhatsApp refusal, noisy tenants and cancellation. Linked channels remain primary-only. Existing channel histories use the primary mapping view. No specialist routing or new provider permission was granted on those channels. |
| Implemented and tested | Web and Expo | `dashboard/_components/bot-desk.tsx` and `mobile/src/BotDesk.tsx` support creation, group membership, scopes, search by chat name, unread and working states, paging, stop, errors and scoped result links. The existing primary Activity and Automations remain. Room results and pending controls live in the room. Clients read durable status and history on reconnect, with no raw call traces. `tests/bot-ui.mjs` exercises both components with mocked endpoints in Chromium. `tests/bot-scenarios.ts` connects the Expo service to real Next handlers and a local worker with a lost POST response. |
| Blocked for live verification | Device, provider, cloud and economic claims | No production credentials, provider writes, paid inference, remote Inngest, deployed Neon/Clerk, real device, native OS URL delivery, actual cache-hit data or billable rate sheet were used. Native compilation evidence is Expo exports. Web and native-component browser tests use fixtures. No end-to-end network SLA, first real model token, model quality, production throughput, currency cost or exactly-once external effect claim follows. The inherited computer boundary stays synthetic. |

### Memory handoff

The durable keys are owner, current workspace, Bot ID and profile revision, room ID and audience revision, root request and ordered turn. `bot_work.evidence` and `bot_turns.receipt.sources` reference scoped prior turns. A future memory reader must independently authorize the current owner, room, revision, audience and source grants. Keep Bot-private facts separate from explicitly user-shared facts, project evidence and temporary run state. Deny by default when a source disappears. Facts never authorize tools. This phase added no extraction, vector indexing, long-term sharing or Memory V2 retrieval.

## Migration and rollback

Only the isolated test database bootstrap and PGlite tests apply the additive migration here. The operational tables use the existing SQL migration pattern. No destructive chat rewrite or backfill of message bodies is necessary.

1. Before any separately approved rollout, verify the exact predecessor and backup, check for legacy IDs beginning with `bot-` and resolve collisions explicitly. Keep the new routes closed to traffic while old binaries can still handle chat. Ensure the runtime role has only the necessary schema privileges.
2. Apply the additive migration after scale. Verify readiness, required functions, indexes and the cancellation trigger. Page through `SELECT backfill_bot_owners('', 500)` using the returned owner as the next cursor until null. Repeating batches is safe. Organization identities materialize on first use. Verify historical counts and primary assignment by scope.
3. Upgrade all API and worker instances with namespace guards before exposing rooms. Test authorization and stale links first. On problems, stop new room admission, drain or cancel affected work, preserve the tables and messages, and retain guarded readers. Avoid routing scoped conversations into a pre-guard binary. Restore a verified backup only under a separate recovery decision. The transactional rollback test covers uncommitted migration and repeated backfill on a synthetic Telegram history. It does not simulate reversing a populated live deployment.

## Measurements

All timings below are local milliseconds from a shared four-vCPU quota, 16 GiB memory limit, Node 24.22.3 and loopback Postgres 19. The test bootstrap substitutes `real[]` for unavailable pgvector in this particular cluster. Separate PGlite suites use the vector extension. A handler timing includes real database round trips but excludes internet transit, remote authentication and hosted queue wake-up. First-use denotes the first invocation in an already imported Vitest process. Read triples as p50 / p95 / p99. Small sample tails often equal the maximum.

### Primary reminder regression

The unchanged `tests/reminder-profile.ts` sends eight waves of six concurrent requests. Replay uses four unique keys per wave with two repeated keys. `scripts/reminder-report.mjs` counts unique verified outcomes after drain, checks actual reminder rows and separates first-use, unique, unkeyed and replay. The predecessor used one process. The Stage 3 worker measurement used two. No extra dispatch, model calls, sends or duplicate reminder rows were observed in warm replay.

| Tree and workload | POSTs | Completed / unique | Unique per second | Response p50 / p95 / p99 | Queue p50 / p95 / p99 |
| --- | ---: | ---: | ---: | --- | --- |
| 4b2af0f first | 48 | 32/32 | 41.1 | 63.6 / 164.2 / 186.8 | 23.4 / 66.8 / 68.4 |
| 8ff9a56 first | 96 | 64/64 | 27.9 | 83.4 / 456.4 / 531.0 | 28.4 / 85.5 / 175.6 |
| 4b2af0f warm replay | 144 | 96/96 | 72.6 | 30.8 / 99.9 / 129.0 | 11.4 / 40.1 / 78.6 |
| 8ff9a56 warm replay | 288 | 192/192 | 71.9 | 38.2 / 73.7 / 111.0 | 13.2 / 28.7 / 75.4 |
| 4b2af0f warm unique | 144 | 144/144 | 83.0 | 46.5 / 107.4 / 185.4 | 15.2 / 45.8 / 60.8 |
| 8ff9a56 warm unique | 288 | 288/288 | 79.1 | 46.2 / 166.8 / 233.6 | 16.2 / 50.9 / 109.8 |

Warm replay was about 1% below the same-session baseline. The earlier archived 88.5/s was faster than both. Median replay time, first-use and the unique-only tail deserve attention. The 456 ms first-use p95 illustrates why the candidate 300 ms target should be evaluated separately for cold and warm traffic. These small noisy trials cannot establish parity or a production SLA. The separate instrumented replay saw 520 database statements for 48 POSTs and 32 outcomes. The original fast path still does not provision a roster. Later changes added Bot-only grant, result and usage checks without changing the primary reminder path.

### Roster and worker comparison

`tests/bot-scenarios.ts` provisions one specialist and direct room per idle synthetic user. One active owner has a primary, two specialists and a group. Each sample reads that roster, posts a new durable turn, starts the real worker directly, and reads the authorized result. Directory timings are separate from POST through completion. Queue lag measures the database interval from creation to claim. These are sequential operations against increasing table sizes, not thousands of concurrent users. Real authentication, network latency and workflow scheduling are outside the sample.

The first implementation run on `8ff9a56` had a single first-use acknowledgment of 48.3 ms. With 100, 1,000 and 10,000 idle identities respectively, 24 deterministic status turns per size produced directory p95 of 7.5, 9.9 and 8.4 ms and acknowledgment p95 of 28.4, 27.5 and 29.9 ms. No idle model calls occurred. The final run below additionally exercises strict transactional usage accounting for generated replies.


| Idle profiles | Mode | Completions | Directory | Durable POST | Queue | Through result GET | Model calls |
| ---: | --- | ---: | --- | --- | --- | --- | ---: |
| 0 | first | 1 | 10.6 / 10.6 / 10.6 | 90.9 / 90.9 / 90.9 | 42.4 / 42.4 / 42.4 | 169.8 / 169.8 / 169.8 | 0 |
| 100 | status | 24 | 7.2 / 32.2 / 58.5 | 32.0 / 71.1 / 113.1 | 22.8 / 52.6 / 71.6 | 83.2 / 190.0 / 227.3 | 0 |
| 1,000 | status | 24 | 14.4 / 31.5 / 169.9 | 47.6 / 112.3 / 182.6 | 40.6 / 61.6 / 186.1 | 122.9 / 222.0 / 666.2 | 0 |
| 10,000 | status | 24 | 6.9 / 14.4 / 14.7 | 29.9 / 56.9 / 69.8 | 24.3 / 64.0 / 68.4 | 90.0 / 151.3 / 160.3 | 0 |
| 10,000 | fast | 8 | 4.9 / 11.2 / 11.2 | 15.3 / 27.9 / 27.9 | 12.1 / 27.7 / 27.7 | 102.2 / 171.3 / 171.3 | 8 |
| 10,000 | strong | 8 | 5.2 / 16.9 / 16.9 | 19.5 / 51.9 / 51.9 | 15.6 / 47.2 / 47.2 | 128.0 / 151.5 / 151.5 | 8 |
| 10,000 | delegated | 8 | 6.3 / 37.5 / 37.5 | 25.2 / 37.7 / 37.7 | 22.5 / 36.5 / 36.5 | 144.5 / 228.8 / 228.8 | 16 |

Generated replies use fixed 15 ms mocks. The fast, reasoning and two-specialist paths used median serialized prompt sizes of 392, 392 and 651 bytes per call respectively, excluding system instructions. The latter two used the same comparison goal, with different histories and explicit recipients. Delegation doubled calls. These paths test routing and cost proxies only. The accounting record distinguishes reported input, cached, output and reasoning tokens from unknown usage. No costs or model quality gains are inferred from mock timing. No embeddings, billable sandbox or external connector writes are available to these workers.

The first confirmation process after the usage changes completed 96/96 unique reminders across 144 warm replay POSTs, 21.6/s. Response times were 129.8 / 237.9 / 288.2 ms and queue times were 49.5 / 94.1 / 141.2 ms. The first round measured 344.5 / 641.7 / 692.9 ms. All samples, including slower trials, are retained in the evidence archive.

### Checking timing drift

The slow final process prompted a second comparison with unchanged fixture inputs and an explicit scheduling control. In each row below both versions ran 288 warm replay POSTs across six rounds and two fresh processes each. Each version completed 192/192 unique operations, zero duplicate effects, zero sends and zero model calls. A denotes the original 4b2af0f and B the final worker. Each uses its own new local database.

| Comparison | Tree | Verified/s | Response p50 / p95 / p99 | Queue p50 / p95 / p99 |
| --- | --- | ---: | --- | --- |
| Whole-process order B A A B | A | 51.9 | 52.1 / 107.6 / 140.8 | 18.7 / 50.5 / 63.4 |
| Whole-process order B A A B | B | 26.6 | 101.8 / 247.5 / 308.5 | 39.2 / 103.8 / 141.2 |
| Alternating paired rounds | A | 54.3 | 49.0 / 111.5 / 147.0 | 17.3 / 41.8 / 70.1 |
| Alternating paired rounds | B | 53.5 | 48.4 / 113.9 / 132.3 | 16.4 / 54.8 / 84.8 |

Whole-process timing drift was substantial, including the independent unkeyed control at 67.7 vs 39.6/s. The paired runs put the two implementations in separate imported processes and alternated which ran each full 48-POST round first, reversing starting order on repetition. Barriers are outside the timer and preserve the complete assertions. They narrow the time gap between equivalent samples. One brief SQL probe overlapped the second process pair near first use. The paired unkeyed control ran at 95.0 vs 98.5/s, keyed unique at 53.5 vs 65.5/s. Warm replay process CPU was 3,454 vs 3,418 ms. The paired replay difference was about 1.5% with a higher queue tail. The large whole-process regression did not reproduce under closer pairing. This does not rule out cold-start or tail regressions. Keep those open for a stable environment.

The added status condition was also isolated with alternating PostgreSQL EXPLAIN ANALYZE on 32 persisted reminders, 64 executions per statement. The separate quiet repetition had median execution of 0.058 vs 0.060 ms, planning 0.52 vs 0.62 ms, and nine shared buffer hits at the median for both statements. Transaction-local function counters recorded zero calls to bot_current on ordinary reminders and one for the deliberate positive control. These measurements isolate one query. They do not measure production network or pool overhead.

## Regression results

* 3,603 unit tests across 60 files. 1,109 integrations across all three files, split as 1,107 assistant and two connector tests. The focused 15-scenario Bot rerun includes the additional legacy API and revoked-history assertions. It is a subset of the assistant count. No unauthorized action, leaked private test marker or duplicate effect was observed in the covered cases.
* Root and Expo TypeScript, Next lint, focused ESLint, optimized Next build, standalone readiness, vector rollback, verified legacy copy and repeated synthetic migration passed. The first concurrent run hit two 30-second connector timeouts and provisional standalone cold probes hit the eight-second HTTP timeout. The connector files passed separately under their original limits. The standalone check then passed with unchanged deadlines. A missing-scale error logged during that sequence led to a safe table lookup in d584d3a. The rebuilt standalone passed the same staged sequence with no missing-relation error. This last SQL-only change was verified by build and standalone readiness. The full application regression ran on the same worker code before the health-only edit.
* Eight Expo tests passed. Web, iOS and Android exports succeeded. Chromium covered 16 primary desktop/mobile flows plus Bot creation, 304 recovery, stop, direct result link, full chat, creating a group, two-persona mentions and overflow checks on desktop, narrow web and the React Native Web components. The separate Metro preview covered offline and approval guards. No physical device or real OS URL delivery was exercised.

## Verification recipe

Use the lockfiles and a clean checkout with no production env files, personal provider keys or paid services. Install the root and mobile dependencies and generate the Prisma client. Use a disposable local cluster with trust restricted to the test environment. Every database below must be new. The bootstrap refuses remote or non-test names. Run the predecessor profile with its own bootstrap from the baseline commit.

~~~bash
export NEXT_TELEMETRY_DISABLED=1
export PATH="$PWD/node_modules/.bin:$PATH"
export TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55451/hedwigs_testbotsreg
node scripts/test-database.mjs
vitest run --maxWorkers=2
vitest run --config vitest.integration.ts --reporter=verbose --testTimeout=60000 --hookTimeout=60000 --no-file-parallelism tests/cloud-keys.integration.ts tests/connectors.integration.ts
vitest run --config vitest.integration.ts --reporter=verbose --testTimeout=60000 --hookTimeout=60000 --no-file-parallelism tests/assistant.integration.ts
node tests/vector.mjs
node tests/verified-copy.mjs
tsc --noEmit
SKIP_ENV_VALIDATION=1 next lint
SCREEN_DIR=/tmp/bot-chromium node tests/bot-ui.mjs
mkdir -p /tmp/primary-chromium /tmp/preview-chromium
SCREEN_DIR=/tmp/primary-chromium node tests/browser.mjs
(
  cd mobile
  export CI=1 EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1
  npm run typecheck
  npm test
  node_modules/.bin/expo export --platform web --max-workers 2 --output-dir /tmp/bot-web
  npm run export -- --output-dir /tmp/bot-native
)
EXPO_WEB_DIR=/tmp/bot-web SCREEN_DIR=/tmp/preview-chromium node tests/expo-preview.mjs
(
  export TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55451/hedwigs_testbotsbuild
  node scripts/test-database.mjs
  export DATABASE_URL="$TEST_DATABASE_URL" DIRECT_URL="$TEST_DATABASE_URL"
  export SKIP_ENV_VALIDATION=1 NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk
  next build
  node tests/standalone.mjs
)
~~~

Run each profile serially away from builds. The optional SQL profile counts database statements and has fewer rounds. Never pool instrumented and uninstrumented results. Use the same fresh database procedure for a second process.

~~~bash
export TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55451/hedwigs_testbotsidle
node scripts/test-database.mjs
HEDWIGS_BOT_PROFILE=loopback vitest run --config vitest.integration.ts --reporter=verbose tests/assistant.integration.ts -t 'bot load and idle'
export TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55451/hedwigs_testbotsreminders
node scripts/test-database.mjs
HEDWIGS_REMINDER_PROFILE=loopback vitest run --config vitest.integration.ts --reporter=verbose tests/assistant.integration.ts -t 'reminder profile' > /tmp/bot-reminders.log
node scripts/reminder-report.mjs /tmp/bot-reminders.log
~~~

For statement counts add `HEDWIGS_SQL_PROFILE=1` to the reminder fixture. For focused isolation and race checks use `-t 'roster '` on the assistant suite. The UI fixture needs the root Playwright installation, Chromium and the mobile dependency tree. It replaces Next navigation, native SVG and the UUID binding for browser rendering. Browser fixtures have synthetic routes. Separate integration tests use the application's real admission, queue and persistence code.

The evidence archive also includes the paired fixtures. Run from the final repository root with root and mobile dependencies installed and a unique `TEST_DATABASE_URL` loopback prefix. Each script creates two new suffixed test databases and two temporary source exports using Git. The only fixture edits in the exports add barriers outside the measured round. Paths under `/tmp` must be unused or in a disposable test environment. The query diagnostic is a read-only session against an already populated disposable reminder fixture. It needs local permission to count function calls.

~~~bash
export PATH="$PWD/node_modules/.bin:$PATH"
export TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55451/hedwigs_testpair
bash "$EVIDENCE/reproduction/bot-cross.sh"
bash "$EVIDENCE/reproduction/bot-reverse.sh"
node scripts/reminder-report.mjs /tmp/crossa /tmp/reversea
node scripts/reminder-report.mjs /tmp/crossb /tmp/reverseb
TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55451/hedwigs_testbotsreminders node --input-type=module <"$EVIDENCE/reproduction/bot-query.mjs"
~~~

## Review artifacts

The incremental binary-capable patch starts at `4b2af0f`. The through-Bots patch and Git bundle require the original base `0713341b3d8b0968bffbf1f6d4026ac8b09c9098`. Apply either patch to its named base in a separate worktree. The bundle preserves local commits. The evidence archive includes the Git tree, patch digests, sanitized test summaries, synthetic UI captures and timing data. Review the staged SQL separately. No remote branch was created.
