# Workspace Bot templates · offline review

[The Grok Bot sharing guide](https://docs.grok.com/grok-bot/bots) describes publishing a configuration and giving the recipient an independent copy. It warns that shared settings can expose private data. This lab tests a narrower design for Hedwigs with one named recipient inside one workspace. No public link, gallery, new route or deployed schema exists.

## Contract

The trusted fixture supplies the current actor and workspace with the membership epoch from `liveSession`. The request cannot set these fields. The server rechecks the existing membership mirror and privacy fence under lock. The author, publishing admin and recipient are three different current members. A reference or a challenge alone grants no access.

1. The author obtains a single-use five-minute permit for a particular source, workspace, room, publisher and recipient. The author explicitly proposes a version from their own enabled workspace specialist and direct room. A role-only copy shares the semantic role (analyst, writer or planner) and a curated presentation label (brief or steps). A generated handle replaces the source name. The label is visible in the preview and handle, and stored on the fresh profile in the fixture. It does not change model behavior.
2. The publishing admin reviews the exact template version, numeric source revision, destination, generated name, role, style, any inert workflow placeholders and empty access/history policy. The named recipient gets a separate review only after the admin confirmation commits. Each confirmation requires the complete unchanged projection, explicit consent and a fresh five-minute challenge. Refreshing a preview replaces its unspent challenge.
3. Only the recipient can confirm creation. The transaction follows the existing `lockOwner`, `ensurePrimary`, roster limit of 25 and scoped room checks. Role-only copies additionally require `roomFor` to return the open room. A new specialist and an empty direct conversation belong to that recipient in this workspace. No old chat, prompt, source name, memory, attachment, approval, channel, account, execution, skill, routine or credential is copied. Both Gmail and reminder grants start off. Nothing queues work.
4. Any of the three participants can withdraw the active version. A new version requires a new author request, publisher confirmation and recipient confirmation. Each lineage allows up to 32 versions. A source edit or loss of authority invalidates existing invitations. An installed copy remains independent. Its owner can change it through the normal roster.

## One inert workflow definition

[n8n documents](https://docs.n8n.io/workflows/export-import/) that workflow exports can include credential names and IDs, and literal HTTP authorization headers. This fixture rejects whole exports. It does not search for dangerous strings or attempt to sanitize arbitrary workflow graphs. An author can explicitly select just the closed `merchant-review-notify/v1` definition. The first placeholder accepts only a merchant review read, the second only a team notice preview. Both connection slots and the notice destination must be null. The trigger must be null and the enabled bit false. There are no free text, credential, schedule, result, receipt or permission fields.

Both reviews bind this full projection. A workflow clone creates a **disabled** specialist and a closed direct room with a private independent snapshot in the fixture. A closed room fails normal history access. No code resolves these slots, runs a workflow or sends a notice, even if the owner later enables the underlying Bot. The `reviews only inert merchant placeholders` test stores a fictional private workflow on the source, rejects credential and target fields, checks the new copy, then publishes and withdraws a different version and checks the original installed copy again.

## Replay and deletion

Membership epochs, role and deletion versions across all three people are bound to the immutable definition. The service takes shared erasure locks in a stable order, then checks membership, source, preview and audience in the transaction. The definition row serializes changes. Contended permission rows fail closed. Concurrent identical confirmations can recover the same receipt during the challenge window while the relevant permissions and copy remain unchanged. Expired, revoked or modified copies cannot be recreated by retrying.

### Data lifetime and deletion

These choices apply only to fresh disposable fixtures. They are review defaults, not hosted retention settings or legal claims.

| Data | Limit | Withdrawal and cleanup |
|---|---|---|
| Proposal permits | Eight outstanding per author for five minutes each | The server issues random IDs. Consumption and invitation creation commit together. There is no permanent spent marker. After deletion a delayed request cannot mint its own permit. |
| Invitation and reviews | Seven days (168 hours) from issue. Review challenges expire after five minutes or earlier at the invitation deadline. | A participation change or erasure removes related permits, invitations and challenges. A source edit retires the invitation. Any of the three current parties can erase one exact template version with explicit confirmation and its source revision, including after withdrawal. |
| Installed snapshot | Recipient-controlled until the recipient forgets it, membership changes, account erasure or Bot deletion | Stores the local Bot ID, numeric definition version and source revision, curated label and optional inert recipe. The author and publisher cannot erase the copy. Only the current recipient can forget its metadata by exact Bot and revisions. This removes the corresponding installation link without deleting the independent Bot, chat, or a newer invitation. |

The fixture coordinator explicitly invokes `purgeTemplateData`. Each transaction removes up to 32 expired permits and 32 expired or retired invitations using skip-locked work selection. Expiry denies access before physical pruning. There is no hosted schedule. An earlier disposable schema used indefinite spent digests. This contract starts with an empty fixture database, and does not migrate, read, or erase any existing hosted record.

## Verify locally

Use the existing synthetic integration setup with a disposable loopback PostgreSQL database and a clean test environment. The integration file checks `offlineOnly` before applying the re-entrant SQL fixture in `tests/offline/templates.sql`. No production migration is needed.

```bash
node node_modules/.bin/vitest run --config vitest.integration.ts --no-file-parallelism tests/bot-templates.integration.ts
```

The test seeds fictional memberships and uses the existing Bot API for creation, roster and history with a mocked Clerk principal. It checks concurrent submissions, stale revisions, duplicate requests after membership restoration, withdrawal, source deletion, failed publication proof, expiry, capacity, account deletion, cross-workspace denial and a competing PostgreSQL permission change. Hosted authentication, actual webhooks, live model behavior and provider operations are outside this fixture.
