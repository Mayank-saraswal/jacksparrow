# Vercel, Neon and the Corsair model gateway

[Architecture](architecture.md) · [Original audit, OpenBot and product research](assistant-research.md) · [Tests, screenshots and reproduction](assistant-delivery.md) · [Development setup](local_development.md)

## Deployment decision

Keep Vercel for the Next.js app and Inngest for durable execution. The branch uses the Singapore function region near the empty Neon project. Prisma and Corsair use the pooled endpoint. A direct Postgres listener fans out invalidations to authenticated streams. Browser and Expo clients fetch authorized data again on reconnect. Private responses and permission checks stay out of shared caches.

The [Vercel duration guide](https://vercel.com/docs/functions/configuring-functions/duration) applies to the lifetime of a stream as well as computation. The live handler requests 125 seconds and reconnects at 110 seconds. Chat requests 35 seconds and Inngest requests 120 seconds. Check the effective limits for the selected plan. Test direct connection counts, cold starts, restart frequency, worker lag and compute spend before expanding. A permanent Node service such as Railway could simplify long connections. No evidence from these tests establishes lower latency there. Retain the [earlier hosting comparison](deployment-research.md) for context.

[Inngest steps](https://www.inngest.com/docs/features/inngest-functions/steps-workflows) give retriable execution and persisted results. The current stack already registers the functions, clock, keyed concurrency and provider event fan-out. Keeping resumable state in Postgres also covers a lost initial dispatch. [Trigger.dev](https://trigger.dev/docs/writing-tasks-introduction) is worth reconsidering for dedicated compute or isolated, long CPU workloads. Migrating now would introduce two job control planes during transition with no demonstrated benefit.

## Verified configuration and observations

* The GitHub branch is `assistant/neon-runtime`. Vercel built the branch and the landing page returned HTTP 200 through its authenticated preview fetch. After setting branch-scoped database credentials and triggering a fresh build, the readiness route changed from HTTP 503 to HTTP 200 with `ok=true`. The preview may require Vercel sign-in. A built deployment is insufficient evidence of a working authenticated assistant.
* The [separate Neon database](verification/neon.txt) passed its schema query in isolation. No user data was copied. The pooled and direct URLs are stored as Sensitive `DATABASE_URL` and `DIRECT_URL` for the `assistant/neon-runtime` preview only. The production project's existing protected variables were left intact. Vercel [sensitive variables](https://vercel.com/docs/environment-variables/sensitive-environment-variables) cannot be recovered from a read of the project.
* The branch preview has a server-only gateway key and a branch-specific application origin. Direct key inspection and model enumeration returned success. The model catalog included both defaults and the embedding model. No billable generation was requested. The key, personal budget, full account response and connection strings are excluded from the repository.

## Model and connector decisions

Public documentation was reviewed with Firecrawl and checked against the installed modules. The resolved web dependencies include Next 15.5.19, Prisma 6.19.3, Inngest 4.5.1, AI SDK 6.0.206, OpenAI adapter 3.0.71 and Corsair 0.1.120. The original audit lists versions before the connector changes.

| Evidence | Implementation decision |
|---|---|
| [Corsair LLM Gateway](https://docs.corsair.dev/llm-gateway) and [OpenAI provider for AI SDK](https://ai-sdk.dev/providers/ai-sdk-providers/openai) | Use the SDK's OpenAI provider with Corsair's fixed HTTPS origin. [models.ts](../src/server/models.ts) centralizes server callers. Set storage off for generation and do not switch endpoints or replay automatically on gateway failure. Provider retention still depends on service policy. |
| [Effective harnesses for long-running agents](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents) | Split read-only reports by source. Persist progress and resume the failed stage. Keep source selection and evidence verification outside model control. The final synthesis has no tools. |
| [Memory controls](https://help.openai.com/en/articles/8590148-memory-faq) | Keep explicit facts separate from optional inference recall and historical messages. Filter unmatched facts, support settings edits and omit saved memory on request. Deleting an explicit record leaves prior conversations and separate remote records intact. |
| [People search](https://developers.google.com/people/api/rest/v1/people/searchContacts) and [Slides page retrieval](https://developers.google.com/workspace/slides/api/reference/rest/v1/presentations.pages/get) | Scope the individual Corsair plugins to read-only grants. Warm up People search with an empty query. A named lookup sends a field mask for names and email addresses. The presentation reader validates page identity and selects shape text. |
| [GitHub latest release](https://docs.github.com/en/rest/releases/releases#get-the-latest-release) and [OAuth scope definitions](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps) | Use the public endpoint with no OAuth credential. Broad repository access is unnecessary. Compare latest stable publication stamps daily. The initial check is silent. A daily sample can miss intermediate releases, same-time edits and prereleases. Public rate limits apply. |
| [Lever Postings API](https://github.com/lever/postings-api) | Derive an allowlisted global or EU endpoint from a user-selected public posting. Hash selected fields and provide a link. Ignore application forms, HTML instructions and query tracking fields. A valid baseline followed by a 404 ends the watch. Temporary read errors have bounded retries. |

Set `LITELLM_API_KEY` as a server-only secret. `HEDWIGS_FAST_MODEL` defaults to `gpt-5.4-mini` on the gateway and `HEDWIGS_REASONING_MODEL` defaults to `gpt-5.6-terra`. Triage and summaries use the fast model. Drafting and complex analysis use the reasoning model. Embeddings stay at 1,536 dimensions using `text-embedding-3-small`. Changing the embedding family entails reindexing. Only an installation without a gateway key uses direct OpenAI if configured. Revoke credentials disclosed outside a secret store and provision replacements before production.

Run `npm run ai:budget` with the key exported or in an ignored `.env.local`. It reads the key's current spend and maximum budget using GET `/v1/key/info`. Remaining dollars are the cap less spend. This measures a particular key, not the organization's total funds. Missing reset information stays unspecified. Do not publish the response.

## Launch checklist

1. Preview database configuration passed the readiness probe. Repeat the probe after builds. This covers the vector extension, event delivery column and two triggers. It cannot verify identity, inference, worker delivery or OAuth permissions.
2. Validate a separate Clerk environment, origin and allowed redirects. Check the sign-in flow and the per-tenant encryption key. Seed connector configuration for this database with authorized development credentials. Register callback URLs and grant the minimum scopes. No production webhook or email delivery should be pointed at an unverified preview.
3. Register `/api/inngest` with matching preview event and signing keys. Check Vercel authentication for incoming provider traffic. Confirm a closed-app reminder arrives, reconnect two clients, revoke a grant and replay one synthetic event. Inspect in-app and opted-in delivery receipts.
4. Follow the [data migration and rollback guide](local_development.md) before any cutover. Reconcile active approvals, outstanding sends, audit history and encrypted accounts. The previous DigitalOcean workflow requires manual dispatch. The Vercel Git build ignore command holds main until `HEDWIGS_PRODUCTION_READY=1`. Leave this unset until production configuration, data migration, rollback and traffic cutover are approved and verified. The flag controls Git builds. Manual deployment and promotion still need independent release controls.

See the [source access and cutover report](neon-cutover.md) for the optional device-only release and required production checks. See the [public Grok Bot task matrix](grok-bot-capabilities.md) for specific examples and unimplemented workflows.

## Seven remaining evaluation areas

[xAI's public design notes](https://grok.com/news/designing-grok-bot) describe persistent agents, presence, tools, a computer and proactive work. [Dots](https://openai.com/index/introducing-dots/) and [OpenBot](https://github.com/openbot-hub/openbot) inform other interaction choices. The areas below are an engineering assessment. They do not represent a proprietary product benchmark, a percentage of parity or a count of individual bugs.

| Area | Next proof or capability |
|---|---|
| Live operation | Run signed-in multi-device traffic, isolated workers, private OAuth events and failover against Neon. |
| Reasoning quality and economics | Evaluate a consented English and Hinglish dataset with task-level labels, source faithfulness, first useful token, p50 and p95 completion time, failure rate and cost per successful outcome. |
| Adaptive planning | Expand beyond source grouping and explicit app choices to dependencies, safe replanning and broader clarification patterns. |
| Proactivity | Extend the 48-hour cached Gmail recovery window with durable inbound replay, notification feedback and source-specific relevance checks. Validate precision over weeks with user consent. |
| Memory | Measure recall, stale or conflicting facts, source corrections, privacy and retention across remote data and longer histories. |
| Tool breadth and receipts | Extend reconciliation beyond Gmail, verified outbound attachments and per-provider receipts. General computer control and a roster of agents are outside the current execution model. |
| Mobile | Test signed builds, real-device sign-in, offline recovery, push opt-in and revocation on both platforms. |
