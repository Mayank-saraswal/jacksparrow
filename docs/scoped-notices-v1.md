# Private metadata reads after a change notification

**Offline acceptance only.** The routes and maintenance step require a non-hosted test process, signed events explicitly enabled and local fixtures. A hosted POST returns 503, including when a provider sends a registration challenge. No credentials, subscriptions, account discovery, delivery, new cron, provider writes or model inference are enabled. The Gmail and Slack gates remain separate. Do not reactivate old Corsair callbacks, no-reply automation or third-party workflows from these results.

## Narrow provider contracts

| Path under /api/webhooks | What authenticates the hint | What an already approved reader can check | Outside this profile |
|---|---|---|---|
| calendar | Constant-time bearer digest check and exact channel, resource, URI and endpoint. Accept an empty POST. Require sync number 1 or change number above 1. Gaps and reordering are allowed. | Non-recurring target on primary. Consent includes metadata for a window of at most seven days and subsequent calendar-wide changes. Four pages of 25. Use the original window only for a baseline. | Live registration, two simultaneously active generations, recurrence expansion and automatic cancellation. |
| github | SHA-256 HMAC of original bytes, fixed app config, hook, signed installation, base repo ID and name, PR number and database ID. An unsigned delivery GUID cannot attest freshness. | Six PR actions. Check the exact PR periodically even without delivery. Bind its identity and compare head, draft, state, closed and merged facts with a revision derived from updated_at. Earlier or contradictory same-time results require review. | Generic repository events, comments, head-controlled paths, CI conclusions, redelivery service or an actual GitHub App token. No generic cursor reset. |
| outlook | Constant-time clientState digest per member, tenant, registration and expiry. Require IDs and exact user/message resource in every member. Up to 16 basic notifications, with independent dedup across split batches. | Explicit permission for one folder's id and changeKey projection. Track a single approved target. Four pages of at most 256 rows. Preserve pinned v1.0 continuation links exactly. | Registration challenges, subscription removal, reauthorization, encrypted rich events, alias paths, mixed folders and broad mailbox scans. Target removals may mean a move and require review. |

Channel tokens and clientState prove possession only. A webhook never determines the account or authorizes an action. Approval and OAuth acquisition are absent from this simulator. Before any rollout verify fresh provider ownership, unique channel/secret rotation, subscription renewal and revocation, delivery and redirect behavior, IAM, hosted quotas, cursor protection and deletion. Calendar and Graph consent must cover metadata outside the target. Their real delta results may exceed these narrow parser and page limits.

## Registration and outage controls

* Calendar preparation stores independent one-use hashes for the channel, credential and pre-registration scope before any watch response. An early sync receives no active route and cannot schedule work. The registry accepts the target resource ID only from the simulated watch receipt. Successful enrollment consumes the pending proof and schedules one silent baseline. Duplicate enrollment restores that exact grant. Abandonment burns the channel and token. During renewal, the replacement cannot bind until the older generation is revoked, so delivery overlap cannot start two active readers. A new generation rebaselines silently. A real registration client and delivery during a handoff still need independent testing.
* GitHub does not automatically resend failed deliveries. If the POST never commits, a periodic targeted read can repair current state only. It cannot reconstruct transient history. An explicit same-GUID redelivery after a lost acknowledgement returns the existing receipt.
* Graph registration challenges are refused. Basic change notifications require an ID. A separate strictly typed batch of missed lifecycle messages has no resource or event ID. Every member must authenticate against the same subscription. Coalesce into one scoped repair hint per 15-minute UTC bucket. A replay later may prompt another bounded read, with no delivery or workflow effect. Mixed lifecycle batches are rejected. Conflicting target ETags across pages invalidate a projection even under the same changeKey.

## State and recovery

1. The trusted registry models a previously approved personal grant. The immutable ID commits to the provider descriptor, owner, account, binding, captured grant epoch, consent revision and reset decision. No scope is inferred from user data. Reconnect, configuration update, deletion epoch or multiple accounts invalidate authority. Restoring another database requires fresh consent. Spent channel and secret fingerprints remain unusable across account deletion.
2. Verify ingress before loading account logic. JSON POST bodies have a 96 KiB cap and 2.5 second read bound. Reject malformed UTF-8, repeated keys and encoding ambiguity. Commit transport hashes, distinct operations and arrival ordinals under a short lock. Reject changed operations under one delivery ID. A grant can admit up to 4,096 operations and 8,192 transport IDs. Saturation refuses fresh work. Repeated receipts do not alter the schedule.
3. The existing maintenance clock runs connector-read/v1. Revoke up to eight stale grants separately. Serve up to four owners per wave, one page each. Recheck scope and the 30-second lease around each admitted read. Acquisition freezes the arrival boundary through pagination, worker loss and reset. No database transaction spans a provider read. Reserve shared provider capacity before reading, with a 15-second deadline and 512 KiB parsed-body limit. Up to four attempts per page including lost leases. Respect shared cooldown and exponential backoff. Missing wakes have a 15-minute periodic repair target subject to capacity and active grants.
4. Only terminal success can check the matching outbox range and commit a cursor, in one transaction. A checked receipt proves completion of the specific scan. It cannot prove a changed target or absence, authorize delivery or clear a commitment. Preserve the last observed fingerprint through an empty delta. A 410 discards the invalid cursor and staged evidence. A previously granted reset may restart once from the original query. A second 410, missing consent, unauthorized path, loop, overflow or ambiguous data requires review. Never use a response Location as a reset URL.
5. Retire revoked records 30 days after expiry in small batches. Earlier account deletion cascades through the scoped ledger. Server-only synthetic cursor state may include opaque tokens or scoped Graph paths. Keep those out of logs, exports and step results. Only read counts leave the worker. Hosted use would require an independently reviewed storage, key management and retention design.

Use the additive 20270102010000_scoped_notices migration only in a disposable database. The local rollback refuses any retained grant, nonce or receipt. In an incident hold readers, preserve their receipts and reconcile independently. Do not downgrade to an unsigned webhook handler. See tests/scoped-notices.integration.ts and the github-notice and graph-notice unit suites.

## Primary references

- <https://developers.google.com/workspace/calendar/api/guides/push>
- <https://developers.google.com/workspace/calendar/api/guides/sync>
- <https://developers.google.com/workspace/calendar/api/v3/reference/events/list>
- <https://developers.google.com/workspace/calendar/api/v3/reference/events/watch>
- <https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries>
- <https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks>
- <https://docs.github.com/en/webhooks/webhook-events-and-payloads>
- <https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request>
- <https://docs.github.com/en/webhooks/testing-and-troubleshooting-webhooks/handling-failed-webhook-deliveries>
- <https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks>
- <https://learn.microsoft.com/en-us/graph/api/message-delta?view=graph-rest-1.0>
- <https://learn.microsoft.com/en-us/graph/delta-query-messages>
- <https://learn.microsoft.com/en-us/graph/change-notifications-lifecycle-events>
- <https://learn.microsoft.com/en-us/graph/delta-query-overview>
