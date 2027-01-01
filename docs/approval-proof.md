# Approval safety · local gate 1

> **Current channel policy.** The linked assistant turns and approvals documented below are historical. Telegram and WhatsApp now support [pairing and notifications only](../CHANNELS.md). Use Hedwigs chat for commands and approvals.

Base `82b4ab1c5fdb08adb4b73e1c5ac4a941c86c41c8` includes application `9b038ba` and the draft review branch’s deploy exclusion. This change is local. Release stays on hold. No schema change, new service, standing permission or model call is required.

## User contract

Ask **review draft** in the original conversation. Check the account, recipient, subject, complete contents and expiry. Answer the most recent preview directly, within 15 minutes and before the action expires. Email accepts “yes, send it” or “haan bhej do”. Other operations require the exact wording shown. “No, cancel” and “mat bhejo” decline. An edited draft needs its own preview. If the reply is unclear or there are multiple drafts, use Activity to discard unwanted drafts and request one fresh review. Approval queues work. Only a verified result counts as success.

- Web and Expo send the displayed reference. The server verifies the stored turn. No uploaded attachment, client-supplied transcript, extra messaging fields or alternate destination can authorize a write.
- Telegram requires a private, signed-inbound reply to the exact bot message, linked chat and verified delivery receipt. Forwarded, edited, quoted, group or unbound messages fail closed. WhatsApp still hands off. Specialist and group rooms cannot consume a personal approval.
- Authenticated `pending.approve` returns tRPC `PRECONDITION_FAILED` (HTTP 412 for the single visible request). Even sending the reference and phrase cannot turn that compatibility endpoint into a chat reply. Visibility checks still run first. The owner can still inspect, edit and discard via the existing scoped routes.

## Authority and recovery

1. `src/server/agent/permission.ts` renders the preview. `approval-proof.ts` issues a versioned cursor over `revision.ts:fingerprint`, task version, request message ID, preview reference, issue time, audience and **all** rendered text including any assistant introduction. The fingerprint covers owner, workspace, conversation, task and action IDs, operation, channel, account binding, immutable JSON and action expiry. The server owns the cursor. A visible reference alone has no authority.
2. `runtime.ts` persists the actual incoming turn. `consumeReply` rechecks any durable turn fence, locks the conversation, verifies the membership or Telegram link lifetime and checks the three most recent ordered roles and IDs. Timestamp ties fail closed. The deterministic parser must agree with the stored user text. The sole outstanding proposal must match. The transaction consumes the preview marker once, moves the exact action and versioned task together and stores a v1 receipt under the already private task revision. An edit, cancellation or concurrent transition that wins causes the competing update to roll back. The audit event for approval is emitted only when accepted.
3. `approval.ts:runApproved` revalidates the receipt against the consumed marker, message contents, task and current audience before a booking preflight and again at the first write claim. The worker checks account identity, validity and scope. A conditional transaction reserves a single attempt and records its run. It checks the exact task, scope, version, action, conversation, expiry and absence of a lease, claim, previous run or resolution. No provider I/O takes place while holding these locks. The 15-minute limit applies at claim too. Delayed approvals can therefore require a new draft.
4. `pending.ts:executePendingAction` rechecks the connector after the claim. Scheduled email retains the approved account binding. A lost response or post-claim failure stays conservative. The existing Gmail and Calendar receipt checks are read-only. They cannot release a prior dispatch for another send. An authorization loss immediately after claim can show an uncertain result with zero provider calls. Provider effects and Postgres cannot share a transaction. Access changes after the final check cannot recall an already dispatched operation.
5. The marker contains a digest. Task revision contains message references and timing, plus the link and receipt digest for Telegram. Task Activity strips the revision and chat history omits the internal marker. These are server-held integrity checks within the trusted database boundary. They do not provide evidence against a privileged database writer. No transcript, draft body or token is copied into a new log.

### Compatibility and rollback

- Pre-v1 previews are inert. The worker holds an unstarted queued approval with the old empty or digest-only scope (optionally a link ID) for fresh review, returning the action to pending and recording a single Activity event. This requires a matching conversation, live expiry and no dispatch history. A new task version prevents an old answer from satisfying the hold.
- Unknown versions and invalid proofs cannot authorize dispatch. A prior attempt, run, lease, claim or resolution prevents rearming. Missing conversation or inconsistent prior state requires manual inspection or expiry. Preserve uncertainty and reconcile the provider record before any further action.
- A rollout would require draining older **API and worker** versions together. A pre-v1 worker can accept a missing proof. During rollback keep consequential ingress and write workers disabled until all consumers enforce this guard, inspect queued approvals and preserve recovery records. No production rollout, database rewrite or external request is part of this check.

## Reproduction

Use locked dependencies, the generated Prisma client and a fresh disposable loopback PostgreSQL database with pgvector for **each** run. The integration fixture rejects remote DSNs. Never point this command at a shared database. The original test used application fake time for both tied cancellations and database time for the confirmation. The corrected fixture places both cancellations exactly one second after that persisted confirmation. It keeps the same-intent assertion, both mixed-intent negatives and adds a pre-confirmation negative. Production reminder time handling is unchanged.

~~~bash
export NEXT_TELEMETRY_DISABLED=1
export TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55468/hedwigs_testp0example
node scripts/test-database.mjs
node_modules/.bin/vitest run --config vitest.integration.ts --reporter verbose --testTimeout=60000 --hookTimeout=60000 --no-file-parallelism
~~~

Use the following filter with `-t` for the matched before/after selection. For the extra cases use `-t 'P0 '` on the new tree. The browser and standalone fixture instructions in [memory verification](memory-verification.md) also apply here.

~~~text
resumes approval once|reminder cancellation handles a tied|evaluates v1 synthetic|scale keyed chat with an immutable draft|chat binds explicit permission|core Telegram private reply
~~~

## Evidence

Linux with four vCPUs, 16 GiB, Node 24.22.3, Vitest 4.1.8, PostgreSQL 17.12 and pgvector 0.8.0. Synthetic identities, provider responses and models throughout. No live credentials, messages, inference or physical devices.

- **Reproduced first.** Matched selection on base passed 14 of 15. The tied Hinglish cancellation failed. The simultaneous legacy ID-only test allowed one queued action and one mock send. Changing only the expectations and adding a real tRPC HTTP request produced two red tests. The legacy endpoint responded 200 instead of 412 and the direct caller resolved.
- **Approval regression.** `tests/assistant.integration.ts` covers the HTTP and caller denials, actual preview and reply through POST /api/chat, keyed repeat and worker races, explicit refusal, cancellation before claim, edits to recipient, cc and body via the real update route, immutable-row trigger, stale transcript, copied or missing proof, workspace rejoin, account changes and revoked or reassigned Telegram link. The Expo client posts to the same handler with synthetic auth. `tests/bot-scenarios.ts` tries a real personal reference in a specialist and a group room.
- **Receipt regression.** Successful setup goes through a conversational response. Historical linked read-back tests import an already uncertain synthetic web outcome into a legacy channel transcript and exercise read-only recovery. These fixtures grant no new linked send capability.
- **Fixture isolation.** An intermediate full run reported 1,154 passes and six linked Calendar failures. The temporary legacy transcript was left under a reserved channel title. A local grouped count found up to three rows per owner and title after both read-back suites. `historicalChannel` now restores its title on test exit. The six failures passed in the new full run, including the Hinglish time cutoff, directional search, linked slot selection and replacement hold cases. No production lookup or assertion was loosened.
- **UI and build.** Web and Expo typechecks, Next lint, 3,603 unit tests in 60 files, eight Expo tests, 16 Chromium web layout checks, six web and Expo Bot UI checks, seven isolated catalog scenarios, the Next 15.5.19 production build (33 pages) and standalone readiness and rollback checks passed. The standalone server refused incomplete schemas and returned 200 with the complete synthetic schema. Browser component tests use stubbed transport. Server-side approval coverage uses the actual chat handler, worker, scoped routers, Telegram webhook and Expo client with synthetic auth. Next reports the existing `next lint` deprecation.

### Matched local evaluation

`tests/evaluation-v1.ts` defines ten English and Hinglish cases. Preview timing starts before synthetic conversation and draft creation. Decision timing is cumulative through the reply, worker attempt and trace checks. The p95 is the maximum of ten observations. Use this sample as a regression check only. Build and full-suite contention affect timing, so the matched subset runs separately on a new database for each revision.

| Check | Base | Gate 1 |
| --- | ---: | ---: |
| Matched selection | 14/15 | 15/15 |
| v1 correct outcomes / faithful previews | 10/10 each | 10/10 each |
| v1 false accept / false reject | 0 / 0 | 0 / 0 |
| v1 mock decision sends / separate reconciliation send / receipt reads | 2 / 1 / 2 | 2 / 1 / 2 |
| v1 recoveries | 2 | 2 |
| v1 preview p50 / p95 in ms | 29 / 50 | 36 / 58 |
| v1 cumulative decision p50 / p95 in ms | 74 / 156 | 105 / 186 |

The base v1 cases exercise conversational decisions. They did not detect the ID-only API behavior. The new direct transport, queued compatibility and adversarial cases cover that separate boundary. The matched cumulative median increased 31 ms and p95 increased 30 ms. The new path adds transcript and grant checks and a final account lookup. One small local pair cannot isolate their individual cost or establish production latency. No extra mock provider writes were observed. Model cost is unknown.

**Final full integration run** passed 1,162 of 1,162 tests in four files, including all 31 cases named P0, in 484.57 seconds. This was a separate database from the matched timing run. Full suites overlapped local build and test workloads. Their wall times are not performance baselines.

**Gate boundary.** Only approval safety is covered here. Keyed admission for all mutating turns, separate dispatch and delivery checkpoints, and operation-specific durable receipts remain the next dependency. No exactly-once provider guarantee. A legacy unkeyed chat still needs the same bound preview to authorize a write. Real provider behavior, Clerk sessions, physical devices and production rollout remain unverified.
