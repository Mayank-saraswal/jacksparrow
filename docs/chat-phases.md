# Local review checklist • 0713341

> **Current channel policy.** The linked assistant turns and approvals documented below are historical. Telegram and WhatsApp now support [pairing and notifications only](../CHANNELS.md). Use Hedwigs chat for commands and approvals.

See [core continuation](core-continuation.md) for the final verification, dependent worker graphs and private Telegram consent added after 493b188.
- [x] Chat consent and receipt path
- [x] Durable bounded planning and verified synthesis for read-only goals
- Deferred by request — Memory sessions
- [x] Gmail event origin and delivery priority
- [x] Offline browser boundary (live isolation unavailable)
- [x] Synthetic evaluation and scoped trace slice (live validation pending)
- [x] Chat-first navigation and permission UI (device QA pending)

No release, production migration or external delivery. Use synthetic loopback tests.

## 1 • Consent
The previous UI used decision mutations and linked callbacks. Now /api/chat persists a one-use server cursor over the displayed revision. Web and Expo echo the latest question reference. “review draft” refreshes a single pending web preview. Discard additional drafts first. Existing protected ID mutations remain for API compatibility. Private Telegram replies now require the original bot message and current link. WhatsApp and old callbacks still require a fresh private web draft. Provider writes still use runApproved, never a model result. Review patterns from [Microsoft](https://learn.microsoft.com/en-us/azure/bot-service/bot-builder-primitive-prompts?view=azure-bot-service-4.0) and [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html).

## 2 • Bounded worker sessions
[Inngest idempotency](https://www.inngest.com/docs/guides/handling-idempotency) complements the existing Postgres due-row and lease recovery. A plan compiled from explicit report sources has up to three reader groups plus tool-free synthesis. Recompile on resume, preserve verified checkpoints, invalidate previous claims. Each AssistantRun has a session with scope, dependencies, revision, measured tool results, elapsed generation ms and SDK token totals when available. No private memory or chat history is sent to workers. The separate memory follow-up can use contextFor for foreground conversations only. Pending writes still require explicit review.

The fixed report path is retained for ordinary work. Complex requests can now run validated generated graphs through the same queue. Recursive delegation is disabled. Cancellation invalidates publication and subsequent reads. Already dispatched I/O may finish. Fixed report limits are 65 seconds per generation, 6 model steps and 3600 output tokens per model step, 10 tool calls and at most steps+2 attempts. Local migration 20261230000000 only.

## 4 • Event handling
[Google Gmail notifications](https://developers.google.com/workspace/gmail/api/guides/push) can be delayed. Reuse the Corsair entity inbox, existing bounded metadata recovery (48 hours, 100 matches), explicit thread watches, versioned settlement and AssistantEvent outbox. Both webhook and replay carry the originating account and recheck ownership. A direct reply gets a five-minute queue priority boost within the eligible set only. User pause, activeSince, cancellation, quiet hours, receipt uncertainty and in-app fallback remain in effect. No additional polling or model use.

## 5 • Local browser boundary (partial)
[Playwright context isolation](https://playwright.dev/docs/browser-contexts) separates test state. Run node tests/catalog.mjs with Node 24 and Chromium. The sole adapter targets a fixed synthetic offline origin, no page supplied by a user. One accessible expand action after re-observation, no coordinates, no login or form handling. No screenshots or page text in logs. Seven Chromium checks cover success, stale state, foreign owner, login handoff, stop, disallowed action and external navigation. A context alone is insufficient tenant isolation for hostile sites. No verified disposable production provider, network sandbox or live browser registration is available. This is deliberately test-only.

## 6 • Evidence (partial)
With a fresh TEST_DATABASE_URL following scripts/test-database.mjs, run that script and then bun run test:integration -t 'evaluates v1' --testTimeout=30000. The EVALUATION line contains measured local preview and end-to-end decision percentiles, success and false decisions, exact draft field fidelity, mock send and receipt calls and a duplicate/irrelevant notification case. Two asserted recovery scenarios exercise Sent verification and a crashed lease. These synthetic timings include database access. Model cost is unknown. This small suite does not measure live provider latency, semantic fidelity or real notification satisfaction.

taskTrace is a server-only, tenant-filtered function. It projects run IDs, timestamps, status categories, tool names, available usage, queue depth and receipt state. The ordinary Activity feed does not expose worker sessions. No production telemetry exporter.

## 7 • Chat-first navigation
Previously Inbox opened a mailbox and approvals appeared under the conversation. Sidebar, palette and shortcut now lead to chat for email. /inbox opens a fixed unsent summary prompt. A personal /inbox?thread=… link uses the authorized single-thread provider with a visible failure state. Workspace and malformed links do not open a thread. Existing sync, schedules, review records and provider permissions remain. Ask “Summarize my priority emails” or “Meri important emails dikhao” for three synced priority excerpts, with source links. The existing daily brief remains metadata-only. The generic bookmark does not send a chat request. A specific thread link loads that thread.

Web and Expo show working state, explicit permission and a stop-waiting control. Stopping a response does not cancel a queued action. Use Activity to pause or cancel eligible work. Follow [W3C status message guidance](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html). No new microphone permission, voice service or device push capability.

## First checkpoint evidence through 493b188
All credentials and identities used by tests are synthetic. No remote migrations, provider writes, publication or schedule changes. Review from base 0713341 with `git diff 0713341..HEAD`.

- Baseline — 1,010/1,017 with the default five-second test deadline. Five timeouts and two assertion failures. A first modified run also encountered timeouts and Prisma disconnection errors. The serial rerun used a new loopback database and a 30-second test and hook timeout. All 1,022 tests present at that point passed. Two subsequent safety cases are covered by the 13/13 focused rerun, including membership gates, chat envelope isolation, replay, receipt reconciliation, recovery, priority mail and permissions. The continuation includes a fresh full run.
- Unit — 3,588/3,588 in 58 files. The lib, agent and route fixtures use mocked providers. PostgreSQL integration used the test script's real[] fallback. PGlite's separate pgvector tenant/account test passed. Synthetic copy rollback passed with 136 records in 39 tables.
- Evaluation v1 — 10/10 expected decisions and 10/10 exact recipient, subject and body presence. No false accepts or rejects. In the last focused sample, preview p50/p95 was 54/68 ms and decision completion 122/237 ms. Exactly two positive mock sends. One timeout scenario issued one mock write and two metadata reads. Both recovery scenarios passed. One relevant notification and no false notification in one small three-event replay case. No live performance or model spend inferred.
- Web and Expo — desktop and narrow Chromium checks use stub APIs. Expo web preview is offline and uses sample replies. 7/7 Expo client tests passed. Both Android and iOS bundles exported. Physical devices, native deep links, authenticated live providers and actual delivery remain unverified. Screenshots show synthetic examples for [web](screens/desktop-chat-permission.png), [narrow web](screens/mobile-chat-permission.png) and [Expo web](screens/expo-permission.png).
- Integration rerun command after setting TEST_DATABASE_URL to a **new** loopback hedwigs_test database name `node scripts/test-database.mjs && bun run test:integration --no-file-parallelism --testTimeout=30000 --hookTimeout=30000`. The database script creates the database.

## Operational boundaries
The private browser fixture is never registered as a model tool. Background worker prompts receive the explicit report request and verified source notes only. A source-free report cannot rely on implicit chat context. The future memory task should keep explicit scoped evidence separate from the permission cursor and never feed raw draft previews back into memory. To edit a linked draft, discard it and request a fresh proposal. There is no production change or external publication in this branch.

The local database bootstrap applied all 30 migrations and safely refused a second bootstrap. Worker sessions add one nullable JSONB field on assistant_runs. The standalone readiness fixture checks for that field after testing older migration boundaries. Do not enable production traffic as part of this review.

Final web verification passed with the local fixture configuration. TypeScript, Next.js lint/build (32 pages generated), ESLint on the integration and evaluation files, and the standalone health test passed. The server returned 503 with the worker session migration missing, then HTTP 200 after applying it locally. The production readiness gate remains unchanged.
