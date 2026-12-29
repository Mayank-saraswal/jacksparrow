# Development and database setup

## Environment

Use Node 24 (tested) or Node 22.13+ and Bun for the web lockfile. Install the web app from the repository root with `bun install --frozen-lockfile`. Copy `.env.example` to a local ignored `.env` and fill the server variables. Run `bun run db:generate`. Prisma 6 generates the platform-specific client during installation.

* Set `DATABASE_URL` to a Neon pooled Postgres URL and `DIRECT_URL` to the direct endpoint for **the same branch and database**. Use the generated TLS settings. For local Postgres use both URLs pointing to a dedicated development database. Install pgvector and make sure the role can create the extension. A transaction pool cannot hold a LISTEN session.
* Set `APP_URL`, both Clerk keys and a development `CORSAIR_KEK` (32 random bytes, e.g. `openssl rand -base64 32`). Back up the KEK securely. Existing ciphertext requires the original KEK. The app boots without Google OAuth keys. The separate Corsair setup script currently requires a Google client id and secret. Use development credentials for actual connector tests. Keep organization membership webhooks configured with `CLERK_WEBHOOK_SIGNING_SECRET`.
* Set server-only `LITELLM_API_KEY` for the [Corsair LLM Gateway](vercel-gateway.md). Direct OpenAI is used only if the gateway key is absent and `OPENAI_API_KEY` is present. Leave both keys blank for isolated testing. Run `npm run ai:budget` with the gateway key in an exported variable or ignored `.env.local` to read spend without inference. `HEDWIGS_FAST_MODEL` and `HEDWIGS_REASONING_MODEL` select models that support tools and structured output. Remote recall requires both `MEM0_API_KEY` and explicit user consent. No Supabase browser key is needed. The legacy export storage URL and service-role key are optional.
* Leave unused optional providers empty. Use a local Inngest development server with `INNGEST_DEV=1`. Never carry the dev flag or build-only validation bypass into production.

## New and existing databases

**Empty database only** — run `bun run db:bootstrap`. The Node script refuses a nonempty public schema, loads [the baseline](../prisma/neon/baseline.sql) transactionally via the direct URL, records historical migrations as applied through `20260618000000_add_org_backfilled_at_timestamps`, then runs Prisma migrate deploy. Two historical migrations depend on a Supabase publication. The baseline represents their application tables without that dependency. If recording migration history is interrupted after the baseline commit, inspect `bunx prisma migrate status` and resolve only verified equivalent migrations. Never run this bootstrap against a live source database. Schema push alone omits triggers and immutability guarantees.

**Existing database or Supabase transfer** — make a private backup first. Rehearse on a separate, access-controlled Neon branch. Compare schema and migration history, install pgvector, transfer the application tables, sequences, application functions, triggers and Prisma history, and exclude Supabase-managed roles, publications, storage metadata and system schemas. Preserve primary keys, Clerk ids, encrypted credential records, vectors and append-only audit history. Supabase Storage files require a separate retention or migration decision. A project using only schema push needs a verified baseline reconciliation before any deploy.

1. Validate row counts, foreign keys, vector dimensions and audit protections on the copy. Check for legacy pending and scheduled rows without account bindings. They cannot safely execute automatically. Present them for fresh review before enabling new workers.
2. If migration history matches the previous release, run `bunx prisma migrate status` and `bun run db:migrate` on the copy. Check triggers, SSE tenant isolation, OAuth reads, test approvals, webhook redelivery, clock activity and email reconciliation. Never let two databases send the same outstanding work.
3. For a separately approved cutover, quiesce web writes, providers and workers, transfer the final changes, verify parity, then switch both URLs together. Keep the old database protected and inactive. Coordinate any rollback with outstanding provider receipts and reconcile new writes before switching back.
4. [Rollback SQL](../prisma/rollback-assistant.sql) disables live and immutable-review triggers with workers stopped and preserves rows and columns. It is a compatibility rollback. It does not undo provider actions, delete history or reset the migration ledger. Reinstall the trigger definitions from the assistant migration and verify them before resuming the new workers. Prefer reverting to a verified branch snapshot when possible.

A fresh Neon schema has been provisioned. See [deployment notes](deployment-research.md) before connecting a service or considering a transfer.

## Running locally

```sh
bun run dev
# In another terminal
npx inngest-cli@latest dev -u http://localhost:3000/api/inngest
```

Open [Chat](http://localhost:3000/dashboard) and [Inngest](http://localhost:8288). Try “Remind me in 2 minutes to check my notes”, “Give me a morning brief” and “Remember that my project is Iris”. A report request like “Research my inbox and calendar in the background” requires model and scoped provider access. See [Expo setup](../mobile/README.md) and [verification](assistant-delivery.md).

**Connector setup** — only in an authorized development environment, register your own OAuth redirects at `{APP_URL}/api/integrations/{plugin}/callback`, then run `bun run corsair:setup` to store credentials in that database. Webhooks require your own reachable HTTPS origin. Register the correct provider callback and signature configuration. Gmail reply watches require a working Gmail Pub/Sub topic, connector event ingestion and an active mailbox watch. Link Telegram and WhatsApp under Settings and opt into one notification destination. Messages with real providers may cost money. Use the mocked test suite for offline evaluation.

Enable the Google People and Slides APIs before requesting those grants. Register `{APP_URL}/api/integrations/googlecontacts/callback` and `{APP_URL}/api/integrations/googleslides/callback`. Confirm the app requests only `contacts.readonly` and `presentations.readonly` for these connectors. Each user must grant access. Run the setup script only for the intended environment. An empty Neon database has no connector records.

### Personal cloud keys

The [eight personal readers](grok-bot-capabilities.md#personal-cloud-readers) use the existing self-hosted Corsair database, matching `CORSAIR_KEK` and the exact `APP_URL` origin. No hosted Corsair account, OAuth callback, background sync or schema change is required for these readers. In an authorized environment open **Connectors** on the web, choose the provider and save a dedicated, least-privilege key. Never paste credentials into chat. **Key saved** means encrypted storage only. Ask the matching example in personal chat to check access. **Manage** replaces or removes the local key. Revoke access separately at the provider. Existing chat messages remain.

* For Supabase use a fine-grained token with Projects Read only. In personal chat, try `Mumbai wale Supabase project "मुंबई ऐप" ka status dikhao`. Use the [full quoted name](grok-bot-capabilities.md#supabase-projects-with-devanagari-names) and separate Devanagari and ASCII words. For duplicate names in one region, try `Check my Supabase project ref abcdefghijklmnopqrst status` with the 20-letter [project ref](grok-bot-capabilities.md#supabase-project-status-by-reference) from the dashboard. Keep keys out of chat. For Cloudflare use Zone Read for the selected zones. For Sentry use `org:read`. For PagerDuty use a read-only REST API key. For Stripe use a [restricted key](https://docs.stripe.com/keys) with Products Read only. Hedwigs rejects standard Stripe secret keys.
* For Neon enter an organization ID and a dedicated viewer’s [personal API key](https://neon.com/docs/manage/api-keys). The organization ID limits the query. The key may still cover other organizations. Organization keys grant admin rights. Ask “Mere kitne Neon projects hain?” in personal chat for the [visible total](grok-bot-capabilities.md#neon-project-count) without names or regions. [Counts](grok-bot-capabilities.md#neon-counts-across-two-pages) check a second page when the first 25 rows come with a cursor. Two full pages give a lower bound of 50.
* For Granola on Business or Enterprise, create a dedicated [personal API key](https://docs.granola.ai/help-center/sharing/integrations/granola-api) in **Connect → Personal API keys**. Select **Personal notes** only and leave deletion off. This includes notes shared directly or through private folders. Avoid workspace or public scopes. The `grn_` prefix cannot establish access scope. Ask “Show my Granola notes” or “Mere Granola notes dikhao” for up to five recent titles. If offered, send “Show the next 5 Granola notes” or “Agle 5 Granola notes dikhao” as your next message in the same personal chat within 15 minutes. This works once. If the list changes, ask for the original list again. For up to five titles by creation date, ask “Aaj ke Granola notes dikhao” or “Show my Granola notes from yesterday”. The response shows the chat time zone. For a dated list, the same [next-five command](grok-bot-capabilities.md#continuing-a-dated-granola-list) keeps the original day, time zone and cutoff even after midnight. A changed first page or expired offer requires a new request. Only notes with generated summaries appear. Titles remain in the personal transcript.
* For Higgsfield use a dedicated [key ID and secret](https://docs.higgsfield.ai/docs/authentication) separated by a colon. This credential may authorize spending at the provider. Only the existing request status endpoint is available here. Skip setup if that credential scope is unacceptable.

If a personal cloud read fails, [chat guidance](grok-bot-capabilities.md#cloud-reader-recovery) distinguishes rejected authentication, denied access, rate limits and temporary unavailability. For a rate limit or outage, wait for the suggested time if shown, then ask again. Keep provider keys out of chat.

For Stripe, use a key restricted to **Products Read** in the Stripe Dashboard and save it in Connectors. In personal web or Expo chat, try `Is my Stripe product prod_Orchid7x active?` or `Stripe product prod_Orchid7x ka status batao`. Use the exact product ID from the same account and mode. The [status check](grok-bot-capabilities.md#stripe-product-status-by-id) reports active or inactive and test or live mode. A missing product leaves the status unknown. Keep keys out of chat.

For Higgsfield, ask `Check Higgsfield status <UUID>` for an existing request. If it is queued or in progress, send “Higgsfield status dobara check karo” or “Recheck Higgsfield status” as your next message in the same personal chat within 15 minutes. You can also ask `Higgsfield ka status badla kya?` or `Has my Higgsfield status changed?` for the same [one-time comparison](grok-bot-capabilities.md#higgsfield-status-comparison). It never generates media.

For Neon, try `Mere Neon projects mein "demo" dhoondo` or `Find my Neon projects matching "demo"` in personal web or Expo chat. Use a non-sensitive part of a name or ID. The reader sends it to Neon as a query parameter and limits the [search](grok-bot-capabilities.md#neon-project-search) to the organization in the saved connection.

For [Neon counts by region](grok-bot-capabilities.md#neon-project-counts-by-region) without project names, ask `Count my Neon projects by region` or `Mere Neon projects ka region wise count batao`. The same saved organization and reader key apply. If the reply gives a lower bound, the region counts cover only the projects checked.

When a personal Neon list or search offers [the next five](grok-bot-capabilities.md#next-five-neon-projects), ask `Show the next 5 Neon projects` or `Agle 5 Neon projects dikhao` as the next message in the same chat within 15 minutes. This works once and keeps the search term. If the list changed or the attempt failed, start the list or search again. After ten results, narrow the search.

For Supabase, “Show my Supabase projects page 2” lists names and regions. Ask “Supabase projects ka status page 2 dikhao” to include the provider's current status with the same Projects Read permission. Each page uses a new list read. No project admin permission is required.

For [counts by status](grok-bot-capabilities.md#supabase-status-summary), ask `Summarize my Supabase project statuses` or `Mere Mumbai wale Supabase projects ka status summary dikhao`. This uses the existing Projects Read permission and omits project names. The counts describe the provider's project states. To see names, use the separate list command suggested in the reply.

For [one exact status](grok-bot-capabilities.md#supabase-status-filter), ask `Show my unhealthy Supabase projects in Mumbai` or `Mere Mumbai wale unhealthy Supabase projects dikhao`. The shortcuts `healthy` and `unhealthy` select only `ACTIVE_HEALTHY` and `ACTIVE_UNHEALTHY`. For another state use its full code, for example `Show my Supabase projects with status RESTORING`. The next-page suggestion keeps both filters.

To include failed initialization, restore and pause operations, ask `Show my unhealthy or failed Supabase projects` or `Mere Mumbai wale unhealthy ya failed Supabase projects dikhao`. The [combined filter](grok-bot-capabilities.md#unhealthy-or-failed-supabase-projects) uses the same Projects Read permission and preserves each project's exact state.

To filter Supabase projects, ask `Show my Supabase projects in ap-south-1` or `Mere Mumbai wale Supabase projects ka status page 2 dikhao`. Use one [specific region code](https://supabase.com/docs/guides/platform/regions#specific-regions), Mumbai, Singapore or Frankfurt. Filtering happens on the server before pagination. Keep the token scoped to the intended projects because the provider sends the full visible list on each request.

For [one Supabase project](grok-bot-capabilities.md#supabase-project-status-by-name), ask `Mere Supabase project "Orchid API" ka status batao`. If several projects share the name, include the region in the full question, e.g. `Check my Supabase project "Orchid API" status in Mumbai`. A duplicate within one region still hides the status. Use a connection scoped to the intended project. Keep keys out of chat.

To [count Cloudflare zones](grok-bot-capabilities.md#cloudflare-zone-counts) without displaying names, ask `Count my Cloudflare zones` or `Mere kitne Cloudflare zones pending hain?`. Use the existing Zone Read connection. The count accepts one optional status and no page number. “Kam se kam 50” means the read verified 50 matches and more may exist.

For one Cloudflare zone, ask `Check my Cloudflare zone orchid.test` or `Cloudflare zone orchid.test ka status batao`. Use a bare ASCII domain or [Devanagari labels](grok-bot-capabilities.md#cloudflare-zones-in-devanagari) as in `Cloudflare zone मुंबई.test ka status batao`. Separate labels with ASCII dots and omit URLs, wildcards, pages and status filters. The existing Zone Read token should cover just the intended zones. The reader reports the Cloudflare zone status only.

For the same domain in multiple accounts, [copy the account ID](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/) from Cloudflare. Ask `Check my Cloudflare zone orchid.test in account <ID>` or `Cloudflare account <ID> mein zone orchid.test ka status batao`. Replace `<ID>` with the 32 hexadecimal characters. Never paste a key or token. The [account-specific lookup](grok-bot-capabilities.md#cloudflare-zone-status-by-account) sends both filters to Cloudflare and the original message can remain in chat history.

To request more Cloudflare zones, ask “Show my Cloudflare zones page 2” or “Cloudflare ke zones ka page 2 dikhao”. Pages contain up to five names in ascending order. Each page uses the currently connected personal account. For one status, try “Show my pending Cloudflare zones” or “Cloudflare ke pending zones ka page 2 dikhao”. The [status filter](grok-bot-capabilities.md#cloudflare-zone-status-filters) accepts `initializing`, `pending`, `active` or `moved` with the same Zone Read permission.

For [open PagerDuty incidents](grok-bot-capabilities.md#pagerduty-incident-status), ask `Show my open PagerDuty incidents` or `Mere PagerDuty ke open incidents dikhao`. The same read-only key can also filter by one state, such as `Show my triggered PagerDuty incidents`. Only numbers and states from the default time window are shown.

For [one incident by number](grok-bot-capabilities.md#pagerduty-incident-by-number), ask `Check PagerDuty incident #1763` or `PagerDuty incident #1763 ka status batao`. Use a positive number from the connected account without leading zeros. This lookup is independent of the recent list. It does not accept links, status filters or actions.

Each supported request uses one fixed HTTPS GET, a six-second fetch timeout and a 128 KiB response cap. Lists show at most five safe entries and flag additional results. No retries, redirects or provider-supplied links. The personal account must still match after the read. Keys stay server-side after setup. Tests use only synthetic keys, mocked providers and a fresh loopback database.

### Self-hosted Corsair developer readers

The Corsair SDK runs inside Hedwigs with the app's [Postgres pool](https://docs.corsair.dev/concepts/database). You supply the provider apps. The [setup script](../scripts/corsair-setup.ts) stores encrypted client credentials locally. No separate Corsair service, Hub account, hosted OAuth credentials, Google client or model key is needed for this setup command. The rest of Hedwigs retains its own requirements.

Use an isolated development database with the existing Corsair tables, its `DATABASE_URL` and its matching `CORSAIR_KEK`. Register the exact callback under `{APP_URL}/api/integrations/`. For each enabled row set the prefix followed by `_CLIENT_ID` and `_CLIENT_SECRET` in the setup environment. Leave the other rows empty.

| Prefix | Callback suffix | Provider registration |
| --- | --- | --- |
| `GITHUB_READER` | `github/callback` | Dedicated [GitHub App](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) with repository Metadata read only for listing. Optional [PR status](grok-bot-capabilities.md#github-pull-request-status) also requires an existing owner installation with **Pull requests** set to **Read-only**. For [check runs](grok-bot-capabilities.md#github-pr-check-runs), also set **Checks** to **Read-only**. For [commit statuses](grok-bot-capabilities.md#github-pr-commit-statuses), set **Commit statuses** to **Read-only**. Each optional read checks its own grant on the same installation. Install on the intended repositories. Disable webhooks if unused. The app's permissions determine the grant even when OAuth scope is empty. |
| `VERCEL_READER` | `vercel/callback` | [External integration flow](https://vercel.com/docs/integrations/create-integration/submit-integration) with Deployments read only. Set `VERCEL_READER_SLUG` to its integration slug at setup and runtime. Use the integration's redirect URL, not a Sign in with Vercel client. |
| `RAILWAY_READER` | `railway/callback` | [Confidential web app](https://docs.railway.com/integrations/oauth/login-and-tokens) with `openid project:viewer offline_access`. Allow the user to choose projects at consent. |

Run `npm run corsair:setup -- --developers` with Bun on PATH. It requires at least one complete registration and validates all supplied developer pairs before opening the database. It skips other integrations, user connections and backfill. Keep setup secrets server-side. Restart the app with the same database and KEK, then use **Connectors** on the web to authorize each personal account. The [sample questions](grok-bot-capabilities.md#developer-connections) work in personal web and Expo chat. Revoke access at the provider when finished.

### Personal Microsoft readers

Register a separate Microsoft Entra **Web** application for each reader you enable. Keep the existing Outlook mail client separate. Match the redirect URI exactly and use delegated permissions only. The [authorization code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) also requests [offline_access](https://learn.microsoft.com/en-us/entra/identity-platform/scopes-oidc) to refresh a connection. Corsair stores the grant per tenant and plugin. The Microsoft resource server enforces the grant on each read.

| App | Callback under `{APP_URL}/api/integrations/` | Setup environment prefix | Data scope |
| --- | --- | --- | --- |
| OneDrive | `onedrive/callback` | `ONEDRIVE` | `Files.Read` |
| Outlook Calendar | `outlookcalendar/callback` | `OUTLOOKCALENDAR` | `Calendars.ReadBasic` |
| Power BI | `powerbi/callback` | `POWERBI` | `https://analysis.windows.net/powerbi/api/Workspace.Read.All` |

Graph readers use the common Microsoft sign-in endpoint. Power BI uses the organizations endpoint and requires a work or school account. An administrator may need to allow the requested scope. Supply the matching `_CLIENT_ID` and `_CLIENT_SECRET` pair to the authorized setup process described above. Leave both unset for unused readers. Sign in separately under **Connectors** and try the [personal chat examples](grok-bot-capabilities.md#microsoft-read-only-connectors). Local tests use synthetic credentials and mocked providers.

## Hosting

Vercel is the selected host. Review the [branch-specific setup and readiness checks](vercel-gateway.md). Keep Inngest environments separate for preview and production. A reachable web build alone cannot run offline reminders.

The Dockerfile builds standalone Next.js and runs Node as a non-root user. Pass the public Clerk publishable key at build time and runtime. Use the standard Clerk environment variables. For local standalone checks use HOSTNAME=localhost and a matching localhost URL. The Docker service binds 0.0.0.0. Supply secrets at runtime. Run reviewed migrations separately from a checkout with the Prisma CLI before switching traffic. The container entrypoint checks database URLs and starts the app without performing migrations.

For Railway, choose an always-on service near the Neon region and keep a direct connection budget per replica. Use managed Inngest event and signing keys and register the public `/api/inngest` route. Verify streaming through the real proxy, heartbeat, forced reconnect, cold starts, pool saturation and job lag in staging. The legacy DigitalOcean workflow only runs by manual dispatch. Review the [Neon cutover](neon-cutover.md) before enabling production. No Railway project or service was created.
