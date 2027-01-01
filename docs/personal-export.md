# Personal content export · version 2

This local M3 continuation targets the web Account page on top of `5e95636517661b908a6db183edfb31b3504b47af`. The [version 1 inventory and account deletion policy](privacy-lifecycle.md) remain in effect. No provider scope, external erasure or release authorization changes.

## What the owner can download

In personal mode open **Settings → Your data → Preview personal data**. Review the counts by category and withheld fields. **Confirm and download JSON** requests one file. **Dismiss** drops the preview in this tab. The proof expires after at most ten minutes and a new preview replaces it. Retry with a fresh preview after a change, network loss or cancellation. Store the downloaded file privately. Preview does not return message or memory values. No file exists on the server after the response.

The file contains a version, scope, category counts, total count, withheld field count, page count and an array of keyset pages with up to 100 records each. Records carry a SHA-256 reference for local correlation. A message parent identifies its conversation, a web memory or preference parent identifies its source message, and a run parent identifies its task. These opaque references can be correlated across downloads and should be treated as personal data. The file contains the current snapshot only.

| Category | Eligible data | Why other data stays out |
| --- | --- | --- |
| Messages | User-role text and time from a personal direct chat. The incoming row must join the exact retained web admission for this user, channel and conversation. Web admission includes supported app clients using the same API. | Older rows lack a persistent message actor. The compact replay record cannot establish the original room. `scale/intent.ts` normally retires terminal admissions after 30 days. Missing witnesses, app-generated responses, titles, summaries, files, attachments and tool messages are excluded. |
| Settings | Selected notification, recall, time zone, quiet hour, mail, undo and follow-up settings. | Free-form rules, delivery identities, provider account configuration and secrets are excluded. |
| Preferences | Personal and calendar preferences authored in settings or traced to an eligible incoming message. | Legacy provider or unverified origins cannot establish authorship. |
| Memory | Current personal records in `memory_authorized` with settings or eligible web provenance. Kind, version, status, time, expiry and confirmed text when safe. | Unconfirmed candidates retain metadata only. Expired, forgotten or inaccessible memories, embeddings, remote memory, chat-scoped and shared notes are excluded. Forgetting a note does not erase a separate source transcript. |
| Tasks and runs | Personal tasks with no conversation or an eligible personal conversation, including recurring reminder cadence or hour intervals, state, attempts, timestamps, pause, result presence and per-run outcomes. | Goals, provider targets, free-form results, events, sessions and receipts can mix owner input with private third-party material. A completed task state alone does not establish provider delivery. |

Workspace, linked-channel and specialist/group room content is outside the personal direct audience. A currently valid group membership or connector grant does not widen this export. The code does not request connector data. The account inventory remains available separately for metadata outside the text scope.

For text fields the server returns `null` and counts a withheld field for tentative, oversized or high-risk values. The 16,000 UTF-8 byte field cap and conservative rules cover common keys, password and OTP markers, control characters, addresses, URLs, long identifiers, structured pastes, multi-line copies and some quotes. Dates and benign snippets can be withheld. Human-authored text can itself quote somebody or contain an unlabeled secret. Heuristics cannot reliably identify every such string. The file is private and unsuitable for automatic sharing. This scope makes no claim of full statutory portability.

## Consistency and failure policy

1. `src/app/api/account/export/route.ts` accepts same-origin JSON POSTs of at most 1 KiB with the configured APP_URL origin, in an authenticated personal Clerk session without impersonation. The v1 GET and its job never receive the v2 file or proof.
2. A strict version 2 preview computes the export in memory. The response contains counts, byte size, expiry and a random ticket. `src/server/privacy/personal.ts` persists only a two-part digest bound to the user, session, ticket, deletion epoch and exact serialized file, plus expiry. No plaintext archive, bearer URL, session ID, connector request or workflow payload is created. The digest is overwritten by the next preview, cleared by a matched confirmation, or removed with the account. An abandoned digest can remain after expiry but cannot authorize a download.
3. Download requires version 2, the same ticket and explicit `EXPORT_PERSONAL_DATA`. A repeatable-read transaction checks the current owner and session proof, recomputes the same bounded projections and consumes the proof atomically. Changes to the projected file require a new preview. The account deletion fence, user row lock and source share locks serialize publication with local revocation, edits, forget and deletion. The validity window is capped by the earliest included memory expiry. A competing confirmation, changed snapshot or serialization conflict fails closed. Inserts after the snapshot belong to a later export. No slow provider or browser I/O runs in the transaction.
4. The release point is database commit. The response uses a private non-cacheable attachment. As with other local checks, an upstream Clerk revocation that has not reached this request is outside the local transaction. Previously released bytes and user copies cannot be recalled. The preview and download each read the projections. A 15-second transaction timeout, 10,000-record limit and 8 MiB file limit bound the operation. Oversize returns 413 without a partial file. The file includes all eligible records or the request fails. SQL pagination is internal to avoid delivering a mix of snapshots.

## Local verification and rollback

Use the [disposable loopback setup](privacy-lifecycle.md#reproduce-locally) with a new database name each time. The additional command below runs the optional integrated Chromium case. The browser renders the real account component, passes its request to the real handler in process, and reads the downloaded JSON. Clerk and unrelated account hooks are doubles. A second preview invalidates the first confirmation in the browser test. Separate database tests exercise concurrent conflicts.

```sh
export SCREEN_DIR="$(mktemp -d)"
node tests/privacy-ui.mjs
HEDWIGS_EXPORT_UI=loopback vitest run --config vitest.integration.ts \
  --no-file-parallelism --testTimeout=180000 --hookTimeout=60000 \
  tests/privacy.integration.ts tests/assistant.integration.ts -t 'personal export v2'
```

Install `20270101000000_personal_export` after the privacy migration only in an approved environment. It adds two nullable SQL-owned fields and a consistency check on users. Plan for an ALTER TABLE lock, validate the configured public origin and response size/time limits, and verify readiness before switching traffic. For rollback drain v2 downloads, revert the readers and readiness check, then run `prisma/rollback-personal-export.sql` before rolling back the older privacy schema. This invalidates previews without changing messages, tasks, memory, receipts or the v1 inventory. The production hold remains in place.

## Measured M3 continuation evidence

All data was fictional. The predecessor persisted a reminder through the keyed chat handler, worker and reconnect path. Calling POST on the export module failed because the module only exposed GET. The same path now exports the user's reminder once and correlates an explicit saved project memory with its originating user message. The assistant's response is absent.

- A mixed fixture returned 216 records in eight pages. All 201 safe direct messages matched the seed exactly, with nine risky bodies and one tentative memory withheld. The other categories included one settings record, one preference, two memory records, one routine and one run. Foreign, linked, Bot, organization, unproven, tool, private provider, session and attachment sentinels were absent.
- The exact record ceiling returned one task and all 9,999 distinct attempts across 101 pages. The next row produced HTTP 413. An independent oversize body fixture also produced 413. Neither returned a partial download.
- A real database lock forced a deletion during a confirmed read. That request returned 409 and no content. Racing confirmations produced one 200 and one 409. Tests also exercised replacement, replay, impersonation, wrong owner, organization, session, expiry, forget, correction, provenance removal, account deletion and cancellation.
- The full local regression passed 1,223 integration cases and 3,607 unit cases. The full integration process started before the final APP_URL origin pin, browser refinements and record-limit fixture. A fresh final run with `-t 'personal export v2|M3 '` and browser opt-in passed 30 overlapping cases, including eight v2 cases. The optional Chromium test exercised preview, dismissal, supersession and JSON download at 390 and 1280 pixels.
- Typecheck, Next lint, optimized build and standalone HTTP readiness passed. Removing the new schema from readiness returned 503 and installing it restored 200. Fresh bootstrap applied 36 migrations, repeat bootstrap was refused, isolated copy checked 39 tables and 136 rows, and the rollback test invalidated an outstanding proof before reapplication. Existing Chromium web and web/Expo checks passed 16 and six cases respectively. Mobile typecheck and eight client tests passed.

No physical-device, live identity, provider, production migration or deployment test was attempted. The export control is on the web Account page. The earlier M3 replay regression remains an M4 investigation item at 72.1 to 59.2 durable operations/s and p95 86 to 99.9 ms in the matched local comparison. This change does not remeasure or relax replay protections.
