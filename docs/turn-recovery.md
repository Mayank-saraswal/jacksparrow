# M7 · Resume and steer an accepted chat

> **Current channel policy.** The linked assistant turns and approvals documented below are historical. Telegram and WhatsApp now support [pairing and notifications only](../CHANNELS.md). Use Hedwigs chat for commands and approvals.

Local review against `c33c79d5cdc4e229acd4077783382fb87a786b91`. The release hold stays in place. All identities, messages, credentials used in fixtures and provider responses are fictional.

## What broke

A probe on the predecessor ran the actual chat handlers and claimed a real PostgreSQL turn. Discovery and a targeted redirect both returned 400. An ordinary follow-up waited behind generation. A DELETE carrying an obsolete version stopped the newer lease. The shared web client made 60 GETs during a simulated minute of waiting. A component ref went away when the component died. A new device could read history but could not discover an accepted request whose acknowledgment never arrived.

## Contract and trust boundaries

1. The web and Expo clients retain one request key while waiting. The existing owner, workspace, conversation, audience, ingress digest, sequence, lease and version remain authoritative in PostgreSQL. A redirect binds its exact target into that digest. Repeating the same keyed request returns its state. Reusing the key for another payload conflicts. No draft, preview, token or connector record is saved to browser storage for recovery.
2. The journal in [control.ts](../src/server/scale/control.ts) is a server-side bookmark shared by authorized sessions. GET `/api/chat?resume=1` returns the newest personal web turns in the active workspace. Scope by `conversationId`, require `audience` for Bot rooms, use `active=1` for unresolved work and `before=<next>` for older pages. Defaults to 16 rows, maximum 32. The cursor is an opaque request ID checked against the same filter. A missing, retired or invisible cursor returns 412, so start again at the head. This is a live view, without a long snapshot transaction between pages. IDs, versions, state, room and eligibility are returned without message bodies. If exactly one cancellable report or pre-dispatch draft exists, a room can return its task target. Timeline pages for Bots retain the existing 40-row bound.
3. The [chat route](../src/app/api/chat/route.ts) rechecks current access on lookups. The journal revalidates the membership epoch around a repeatable read. It checks visibility cutoffs, grants and Bot revisions. Personal discovery excludes linked and Bot rooms. Dashboard history uses the active workspace and stable message ordering. A new identity or session gets new component state. Already seen text cannot be recalled from someone’s device.
4. [Live updates](../src/server/live.ts) deliver account invalidations. The added trigger publishes `turn` on active web admission, version changes and transitions into generation or a tool. The existing trigger publishes `assistant` at the terminal transition. These hints contain no chat data or tool output. A receiver always uses authenticated reads. [Turn recovery](../src/lib/turn-recovery.ts) coalesces bursts, rejects a regressing version, duplicate page keys or a swapped room, and requests a fresh snapshot on a cursor gap. A hint racing an in-flight 304 schedules one trailing read. Fallback delays grow from 1 s to 13 s with ±10% jitter, or 25 s for a hidden browser. An idle journal refreshes in 45–55 s. The web and Expo request wait window remains finite. Local disconnect and “Stop waiting” leave the job available for rediscovery.
5. Keyed clients consume only a complete committed reply. They check advertised UTF-8 length and recover one incomplete response by GET. There is no replay of raw generation tokens. A cold launch can open the ongoing or recent chat, or a Bot room from the roster. The server holds accepted IDs even if the app dies before observing the acknowledgment. A never-accepted draft cannot be recovered. The journal covers retained intent rows. Older conversation history remains subject to its original retention, and the ordinary transcript query still loads the conversation.

## Stop and redirect

* Select **Stop request**, **Stop report**, **Stop draft** or **Stop and send instead**. Exact commands include “stop current request”, “pehle wali rok do” and “pehle wali rok do, sirf summary”. Ordinary messages keep lane order. A typed ambiguous request gets no implicit interrupt. Multi-turn targeting requires selecting an exact request. The private summary command disables all model tools. A redirect cannot carry an approval reference or attachment.
* DELETE requires the selected ID, room and observed version for the new controls. An approved or pending action also needs its task kind and exact action ID. A matching repeated turn stop is harmless. A stale or unconfirmed stop asks the client to check the latest result. Legacy ID-only stop remains for existing callers, with current ownership, grant, Bot, privacy and phase checks. It cannot redirect, cancel a report or withdraw an approval.
* A redirect POST locks and retires the target in the same transaction that admits the new request. Another live request in the lane, failed admission, revoked audience or stale version rolls back the whole change. The scheduler can run the replacement as soon as the transaction commits. Reports clear working notes, fence workers and close open runs. Draft withdrawal is allowed only before lease, attempts, run or effect records. A dispatched, completed or uncertain operation keeps its evidence and reconciliation path. No undo, resend or implied permission.
* Generation, explicitly resumable readers and queued requests are interruptible. Unsafe tool phases refuse cancellation. Worker fences check current authority at checkpoints, model and connector boundaries and before saving results. In-flight reads and model calls can still consume resources until aborted. A late completion cannot publish against the canceled version. The server’s heartbeat checks at three seconds. No atomicity with an external vendor is assumed.
* A Telegram stop or summary redirect requires a verified private webhook and a direct reply to the sender’s own recent clean message. The signed envelope covers original ID, timestamp and text digest. Admission matches the linked identity, chat, exact original stored claims, grants, newest turn and safe phase under lock. Edited, forwarded, ambiguous and too-late commands cannot acquire cancellation authority. The linked transport retains its pre-existing one-way dispatch barrier and unknown outcome handling. WhatsApp lacks an equivalent verified original-message binding in this adapter. It cannot remotely stop or redirect work. Linked approval rules remain unchanged.

## Design references and rollout

[PostgreSQL 17 NOTIFY](https://www.postgresql.org/docs/17/sql-notify.html) documents commit timing and coalescing. [MDN SSE](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events) and [React Native AppState](https://reactnative.dev/docs/appstate) motivate reconciling on reconnect and foreground. [AI SDK stream recovery](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-resume-streams) distinguishes disconnect from an explicit stop. Hedwigs already drains streams server-side. The design reuses that worker and the existing LISTEN connection. [Telegram’s Message contract](https://core.telegram.org/bots/api#message) says reply metadata can be absent and nested replies are truncated. The stored original is mandatory for a matched intervention.

For a future authorized rollout, apply [the additive migration](../prisma/migrations/20270101050000_turn_hints/migration.sql) in a maintenance window. The index build can block writers. Ship compatible servers before clients. Roll clients back first, allow redirected turns to finish with compatible workers, then revert the server and [drop the hint trigger and index](../prisma/rollback-turn-hints.sql). The existing terminal trigger and all intent rows survive rollback. Local PostgreSQL rollback and reapply preserved ID/version/state checksums for 38 synthetic rows, including 15 completed and 15 canceled on the final reapply.

No new scheduler, OAuth scopes or provider access. [M6 Calendar limits](calendar-reconciliation.md) still apply. Continuous monitoring would need a separately authorized watch or compatible incremental-sync baseline with revocation and expiry handling.

## Verification map

| Boundary | Reproduction and oracle |
| --- | --- |
| Primary chat and cold restart | `tests/assistant.integration.ts` M7 cases call POST, GET, DELETE, claim and worker entry points. Three cursors paginate across two pages, expired positions require resnapshot, another actor sees no rows, and parallel claims plus a repeated POST after disconnect produce one model stub call and one durable reply. |
| Interrupt versus commit | M7 stale-device, competing replacement, report, concurrent approval, pending/approved/dispatched and Calendar timeout cases. Check the database, old fence, mock send count and receipt. The delayed Calendar insert is left uncertain after both stop and redirect. |
| Bots and linked delivery | `tests/bot-scenarios.ts` covers group member removal and disabled direct Bot. Six signed Telegram cases exercise private reply, forwarding, changed original, missing original, dispatch barrier and summary-only tools. Existing M2 linked recovery, revoked, timeout and edited cases verify a committed answer is never recomputed or blindly resent. |
| UI | `tests/browser.mjs` drives dashboard keyboard input, offline/reconnect, reload, versioned stop and exact redirect at desktop and mobile web widths. `tests/bot-ui.mjs` tests Bot/group controls in desktop, narrow web and React Native Web fixtures. Both use synthetic routes. `mobile/test/client.test.mjs` exercises the Expo service, split frames, renewed auth headers, stale redirect, logout and GET-only reconnect. |
| Listener and partial delivery | `src/lib/turn-recovery.test.ts` covers split/short responses, late or duplicate hints, revoked reads, cursor gaps, logout and a hint racing an older 304. M7 real SSE tests cross the PostgreSQL listener and actual route. Each lease heartbeat assigns version to itself. An initial trigger emitted 20 redundant notifications for 20 such updates. The final predicate emitted zero while retaining admission, claim and terminal notifications. |
| Rollback | `tests/vector.mjs` reapplies the trigger and rolls it back twice. `tests/verified-copy.mjs` exercises synthetic copying. The local PostgreSQL check also compares ordered intent IDs, versions and states after removal and reapplication. |

### Measurement recipe

Run from the repository with the installed lockfile versions and generated Prisma client. Use a fresh, empty loopback PostgreSQL database with vector available for each integration invocation. `scripts/test-database.mjs` creates the named database and refuses a non-test destination. Keep credentials synthetic.

```sh
export TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55479/hedwigs_testm7new
node scripts/test-database.mjs
M7_BENCH=1 node_modules/.bin/vitest run --config vitest.integration.ts --reporter verbose --testTimeout=180000 --hookTimeout=60000 --no-file-parallelism tests/assistant.integration.ts -t 'M7 measured'
node_modules/.bin/vitest run src/lib/turn-recovery.test.ts --reporter verbose
```

The first measured test uses the predecessor-compatible protocol. Copy just this test to the end of the predecessor’s assistant integration suite to run identical cycles. Run old, final, final, old on fresh databases, restricting both sides to `M7 measured durable`. Use a separate fresh database for the final-only `M7 measured (journal|committed)` tests. Compare nearest-rank percentiles. These are local, sequential exercises of the real handlers and worker with a mocked identity and synthetic data. All numbers below are milliseconds unless stated. Network, device rendering and vendor latency are outside this test.

### Results

Local Linux sandbox, four shared cores, Node 24.22.3, PostgreSQL 17.12 with pgvector. The order-swapped trials ran serially after the build and regression workers had exited. Each path had 96/96 correct unique lifecycles. A cycle comprises a fresh accepted POST, same-key replay, status GET, ID-only stop and attempted worker wake that must skip. No model call is needed. Throughput was **11.69 → 11.08 cycles/s** (about 5.2% lower). This comparator does not measure concurrent capacity. Reads and cancellation now revalidate current grants and visibility. The samples do not isolate how much of the difference is due to that additional work versus local variance.

| Operation | n per side | Predecessor p50 / p95 / p99 | M7 p50 / p95 / p99 |
| --- | ---: | --- | --- |
| Durable acknowledgment | 96 | 36.76 / 72.23 / 189.13 | 38.62 / 74.95 / 175.63 |
| Replay | 96 | 13.11 / 41.06 / 81.26 | 15.20 / 35.05 / 62.93 |
| Status | 96 | 4.99 / 12.02 / 27.28 | 5.70 / 14.40 / 21.21 |
| Legacy stop | 96 | 10.47 / 25.61 / 138.44 | 12.32 / 31.40 / 67.42 |
| Room discovery | 48 | Unavailable | 19.29 / 41.33 / 76.90 |
| Observed version stop | 48 | Unavailable | 15.28 / 27.15 / 61.84 |

For 24 additional deterministic status queries using POST → worker → PostgreSQL LISTEN → authenticated SSE → shared final-response reader, the observer saw 48 active hints and 24 terminal hints. There were 48 conditional reads, 24 exact results and zero model calls. “Visible” means availability to the client callback. The end timestamp comes from PostgreSQL and is compared to the application wall clock on the same host. It includes commit and excludes paint. With 24 samples p99 is the maximum.

| M7 client path | p50 | p95 | p99 |
| --- | ---: | ---: | ---: |
| POST to first status observation | 52.90 | 105.28 | 127.54 |
| Database end timestamp to full reply | 314.04 | 342.45 | 585.06 |
| POST through full reply | 448.69 | 595.72 | 687.39 |
| Cold head discovery plus GET of the committed result | 42.05 | 96.62 | 111.24 |

In 32 seeded, virtual 60-second waits the web transport plus the journal made 15 reads each, down 75% from 60 for the old transport alone. The harness keeps both observers attached for the minute, beyond the normal 42-second foreground wait window. With a synthetic hint after 50 ms, 16 completion delays had p50 50 ms and p95 330 ms. Dropping the hint gave p50 3,202 ms and p95 9,106 ms across 16 runs. The local healthy-hint path met the 2 s target. That target does not extend to polling fallback, background suspension, lost connectivity, cold native launch or live proxies.

### Gate and residual risks

* The initial two regression shards ran all 1,320 tests once by title multiset. 1,319 passed. The M4 five-wave test missed the initial four mock callbacks within 2.8 s during the overlapping build. It passed unchanged on rerun. A mixed rerun then exposed a fixture leak. The M4 mock leaves 20 retryable Gmail outbox entries that a later Calendar test can dispatch. The test now removes only its own generated Gmail rows on completion. The Calendar quiet assertion and timing limit are unchanged. A dedicated order check ran the M4 stalled-sync fixture first, verified zero queued Gmail retries, then ran all 29 Calendar tests successfully on that same database.
* After narrowing the trigger to suppress heartbeats and adding one real SSE case, 32 focused tests passed. The final fresh M4–M7 selection passed 100/100, including 19 M7 cases and five original deadline checks (77–166 ms). Across the full sweep and reruns, all 1,321 distinct scheduled cases have passing evidence. The final tree was verified with the affected subsets. The full sweep was not repeated after the last trigger and fixture refinements.
* The unit run passed 3,625/3,625 in 64 files. After a lint-only test callback fix, the six recovery tests passed again. Web typecheck, lint, the 33-page Next production build, desktop and narrow Chromium fixtures, Expo typecheck, 11 client tests and Android/iOS Hermes exports passed. Standalone readiness timed out at 8 s during concurrent testing. It passed the unchanged local check in isolation, including hint rollback, reapplication and HTTP 200. No cause is assumed for either timing outlier. Review contention and p95 at the release gate.
* No live Clerk rollover, external SSE proxy, paid model, real linked delivery, device suspension, physical device or production database was exercised. The original PR and release hold remain untouched.
