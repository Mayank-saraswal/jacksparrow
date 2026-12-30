# Local review checklist • 0713341
- [x] Chat consent and receipt path
- [ ] Durable report workers
- Deferred by request — Memory sessions
- [x] Gmail event origin and delivery priority
- [ ] Disposable browser
- [ ] Evaluation and traces
- [x] Chat-first navigation and permission UI (device QA pending)

No release, production migration or external delivery. Use synthetic loopback tests.

## 1 • Consent
The previous UI used decision mutations and linked callbacks. Now /api/chat persists a one-use server cursor over the displayed revision. Web and Expo echo the latest question reference. “review draft” refreshes a single pending web preview. Discard additional drafts first. Existing protected ID mutations remain for API compatibility. Typed linked replies and old callbacks cannot prove the originating link and preview, so request a new private web draft. Provider writes still use runApproved, never a model result. Review patterns from [Microsoft](https://learn.microsoft.com/en-us/azure/bot-service/bot-builder-primitive-prompts?view=azure-bot-service-4.0) and [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html).

## 2 • Bounded worker sessions (partial)
[Inngest idempotency](https://www.inngest.com/docs/guides/handling-idempotency) complements the existing Postgres due-row and lease recovery. A plan compiled from explicit report sources has up to three reader groups plus tool-free synthesis. Recompile on resume, preserve verified checkpoints, invalidate previous claims. Each AssistantRun has a session with scope, dependencies, revision, measured tool results, elapsed generation ms and SDK token totals when available. No private memory or chat history is sent to workers. The separate memory follow-up can use contextFor for foreground conversations only. Pending writes still require explicit review.

This supports sequential read reports, not arbitrary generated graphs or recursive workers. Cancellation invalidates publication and subsequent reads. Already dispatched I/O may finish. Limits are 65 seconds per generation, 6 model steps and 3600 output tokens per model step, 10 tool calls and at most steps+2 attempts. Local migration 20261230000000 only.

## 4 • Event handling
[Google Gmail notifications](https://developers.google.com/workspace/gmail/api/guides/push) can be delayed. Reuse the Corsair entity inbox, existing bounded metadata recovery (48 hours, 100 matches), explicit thread watches, versioned settlement and AssistantEvent outbox. Both webhook and replay carry the originating account and recheck ownership. A direct reply gets a five-minute queue priority boost within the eligible set only. User pause, activeSince, cancellation, quiet hours, receipt uncertainty and in-app fallback remain in effect. No additional polling or model use.

## 5 • Local browser boundary (partial)
[Playwright context isolation](https://playwright.dev/docs/browser-contexts) separates test state. Run node tests/catalog.mjs with Node 24 and Chromium. The sole adapter targets a fixed synthetic offline origin, no page supplied by a user. One accessible expand action after re-observation, no coordinates, no login or form handling. No screenshots or page text in logs. Seven Chromium checks cover success, stale state, foreign owner, login handoff, stop, disallowed action and external navigation. A context alone is insufficient tenant isolation for hostile sites. No verified disposable production provider, network sandbox or live browser registration is available. This is deliberately test-only.

## 6 • Evidence (partial)
With a fresh TEST_DATABASE_URL following scripts/test-database.mjs, run that script and then bun run test:integration -t 'evaluates v1' --testTimeout=30000. The EVALUATION line contains measured local preview and end-to-end decision percentiles, success and false decisions, exact draft field fidelity, mock send and receipt calls and a duplicate/irrelevant notification case. Two asserted recovery scenarios exercise Sent verification and a crashed lease. These synthetic timings include database access. Model cost is unknown. This small suite does not measure live provider latency, semantic fidelity or real notification satisfaction.

taskTrace is a server-only, tenant-filtered function. It projects run IDs, timestamps, status categories, tool names, available usage, queue depth and receipt state. The ordinary Activity feed does not expose worker sessions. No production telemetry exporter.

## 7 • Chat-first navigation
Previously Inbox opened a mailbox and approvals appeared under the conversation. Sidebar, palette and shortcut now lead to chat for email. /inbox opens a fixed unsent summary prompt. A personal /inbox?thread=… link uses the authorized single-thread provider with a visible failure state. Workspace and malformed links do not open a thread. Existing sync, schedules, review records and provider permissions remain. Ask “Summarize my priority emails” or “Meri important emails dikhao” for three synced priority excerpts, with source links. The existing daily brief remains metadata-only. No automatic reads on a bookmark visit.

Web and Expo show working state, explicit permission and a stop-waiting control. Stopping a response does not cancel a queued action. Use Activity to pause or cancel eligible work. Follow [W3C status message guidance](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html). No new microphone permission, voice service or device push capability.
