# Workspace Bot templates · offline review

[The Grok Bot sharing guide](https://docs.grok.com/grok-bot/bots) describes publishing a configuration and giving the recipient an independent copy. It warns that shared settings can expose private data. This lab tests a narrower design for Hedwigs with one named recipient inside one workspace. No public link, gallery, new route or deployed schema exists.

## Contract

The trusted fixture supplies the current actor and workspace with the membership epoch from `liveSession`. The request cannot set these fields. The server rechecks the existing membership mirror and privacy fence under lock. The author, publishing admin and recipient are three different current members. A reference or a challenge alone grants no access.

1. The author explicitly proposes a version from their own enabled workspace specialist and direct room. The only shareable settings are the semantic role (analyst, writer or planner) and a curated presentation label (brief or steps). A generated handle replaces the source name. The label is visible in the preview and handle, and stored on the fresh profile in the fixture. It does not change model behavior.
2. The publishing admin reviews the exact version, destination, generated name, role, style and empty access/history policy. The named recipient gets a separate review only after the admin confirmation commits. Each confirmation requires the complete unchanged projection, explicit consent and a fresh five-minute challenge. Refreshing a preview replaces its unspent challenge.
3. Only the recipient can confirm creation. The transaction follows the existing `lockOwner`, `ensurePrimary`, roster limit of 25 and `roomFor` checks. A new specialist and an empty direct conversation belong to that recipient in this workspace. No old chat, prompt, source name, memory, attachment, approval, channel, account, execution, skill, routine or credential is copied. Both Gmail and reminder grants start off. Nothing queues work.
4. Any of the three participants can withdraw the active version. A new version requires a new author request, publisher confirmation and recipient confirmation. Each lineage allows up to 32 versions. A source edit or loss of authority invalidates existing invitations. An installed copy remains independent. Its owner can change it through the normal roster.

## Replay and deletion

Membership epochs, role and deletion versions across all three people are bound to the immutable definition. The service takes shared erasure locks in a stable order, then checks membership, source, preview and audience in the transaction. The definition row serializes changes. Contended permission rows fail closed. Concurrent identical confirmations can recover the same receipt during the challenge window while the relevant permissions and copy remain unchanged. Expired, revoked or modified copies cannot be recreated by retrying.

Membership loss or deletion removes the invitation and its previews. A single 32-byte request marker derived from a domain-separated hash of the author ID and request UUID survives fixture deletion. This prevents an old request recreating an invitation after a participant rejoins. The marker is pseudonymous and retained until the disposable database is discarded. Production use would need a reviewed retention policy and secure delivery of the named invitation. Deleting an installed profile removes its lab label. The source author and publisher never acquire access to the recipient's chat.

## Verify locally

Use the existing synthetic integration setup with a disposable loopback PostgreSQL database and a clean test environment. The integration file checks `offlineOnly` before applying the re-entrant SQL fixture in `tests/offline/templates.sql`. No production migration is needed.

```bash
node node_modules/.bin/vitest run --config vitest.integration.ts --no-file-parallelism tests/bot-templates.integration.ts
```

The test seeds fictional memberships and uses the existing Bot API for creation, roster and history with a mocked Clerk principal. It checks concurrent submissions, stale revisions, duplicate requests after membership restoration, withdrawal, source deletion, failed publication proof, expiry, capacity, account deletion, cross-workspace denial and a competing PostgreSQL permission change. Hosted authentication, actual webhooks, live model behavior and provider operations are outside this fixture.
