# Hedwigs architecture

[Research and decisions](assistant-research.md) · [Connector and hosting review](deployment-research.md) · [Setup and verification](assistant-delivery.md) · [Mobile](../mobile/README.md)

Hedwigs has a Next.js Node service, Inngest functions served at `/api/inngest`, Neon-compatible PostgreSQL with pgvector, and browser and Expo clients. Clerk supplies identity. Corsair holds encrypted per-tenant connections. AI SDK uses the [server-side Corsair gateway](vercel-gateway.md) when configured. Direct OpenAI remains an explicit configuration option. Neither client connects directly to PostgreSQL. Supabase Storage is optional for legacy export links. Database and live updates have no Supabase dependency.

```mermaid
flowchart TD
 Web[Next.js chat] --> HTTP[Clerk authenticated HTTP and tRPC]
 Phone[Expo iOS and Android] --> HTTP
 Linked[Telegram and WhatsApp] --> Channel[Inbound webhook and linked chat]
 Channel --> Turn
 HTTP --> Turn[Shared runtime and context]
 Turn --> Gate[Registered tools and budgets]
 Gate --> Read[Scoped provider reads]
 Gate --> Review[Immutable review or monitor proposal]
 Review --> PG[(Postgres)]
 Turn --> PG
 HTTP -->|Decision or change| PG
 Apps[Corsair webhook] --> Sync[Account check and event matching]
 Sync --> PG
 PG -->|Due rows and notification outbox| Jobs[Inngest]
 Jobs -->|Read only report| Turn
 Jobs -->|Claim exact approved revision| App[Bound provider]
 Jobs -->|Results and receipts| PG
 Jobs -->|Opted in| Linked
 PG -->|Notification hint| Listener[Direct LISTEN session]
 Listener -->|Authenticated SSE| Web
 Listener -->|Authenticated SSE| Phone
```

## Turns and evidence

* `src/app/api/chat/route.ts` accepts the last user message, optional conversation, time zone and bounded text attachment. It resolves user and workspace on the server. Channel handlers resolve a linked chat, then call the same `turn` in `src/server/agent/runtime.ts`. Clients cannot supply system or assistant history. Personal conversations can be resumed across workspaces. Workspace conversations stay scoped to that workspace.
* Short English and Hinglish reminder, memory and attention checks take a deterministic path. Tomorrow morning means 09:00 local. Other requests stream, with a stronger model chosen for analytical or long prompts. Extended research language routes to a persistent report with a bounded sequence of source checks. The model can propose other goals, which require activation. Routing uses heuristics and tool choice. There is no general persistent planner for arbitrary dependent subtasks.
* The runtime uses a six-step limit, ten registered tool calls, 1,800 interactive or 3,600 report output tokens per generation step, and 26 s interactive or 65 s report aborts. Existing plan entitlements also apply. Tool calls have 12 s response limits and no automatic replay. Timeouts stop waiting and may leave an in-flight provider operation running. A report requires a validated complete result, normal finish, no tool errors, and a successful tool result for every explicitly recognized source family. For Workspace files the server builds a source list from validated tool output. The narrative is model text. Read scopes derive from named source families in the originating request. Queued reports bind the selected accounts at creation, recheck them before inference and verify the fingerprint again at the tool gateway. Reports created before this guard may require resubmission. They do not support row-level consent or arbitrary natural-language exclusions.
* Registry entries in `src/server/agent/policy.ts` wrap the tool definitions and their Zod inputs. Unregistered tools are excluded. The shared output guard accepts bounded JSON records, arrays and strings. Provider-specific adapters perform additional checks. Scope, risk, deadlines, retry and verification metadata describe each operation. Read-only jobs omit draft and automation tools. Specialized issue, support, scheduling and task adapters resolve provider access. External content and memory are untrusted context. Neither can approve a draft.
* `src/server/agent/context.ts` retrieves bounded recent conversation, a rolling extract of earlier first sentences, personal memory facts and open commitments. Mem0 inference recall requires a key and opt-in. Search uses a user filter. User-owned facts are editable with source, scope and update timestamp. Forgetting removes the local fact only. Original chat records and remote memories have separate lifecycles. Authorized document access uses existing connectors and Gmail pgvector search, with an account join. Text attachments are transient model input. No new cross-connector document index was created.

### Recall and connected files

Postgres ranks explicit memories within the signed-in user’s personal scope by matching text or kind, preferences and freshness. Ordinary queries omit unmatched facts. A request for a personal overview can include recent entries and drafting can include style preferences. The maximum is twelve records. Earlier explicit remember commands are filtered from the rolling context. Editing or forgetting the record leaves existing chat content and previous answers intact. A request to skip saved memory suppresses both fact retrieval and optional Mem0 recall for that request.

Google Drive metadata, Docs plain text and Google Sheets ranges use separate read-only OAuth scopes. A file ID has to appear in the current request or this turn’s Drive results. The SDK can cache retrieved entities. No automatic Drive crawl is scheduled. An explicit document watch reuses AssistantTask. Its scope contains one document, the optional phrase, the account fingerprint, a deduplication key, a daily cadence, an expiry and the last observed text digest. The change detector ignores formatting, whitespace and the initial baseline. Phrase checks stop on the first match. Successful checks use the same version guard and notification transaction as other watches. Provider text is never executed.

Google Contacts requires an explicit search string in the request and returns up to five name and email matches. The Google Slides reader accepts a selected deck and reads shape text from up to three page positions. Skipped slides and speaker notes are omitted from model output. The provider SDK may retrieve more data to enumerate pages.

## Data model and ownership

| Relation | Semantics |
|---|---|
| User, Membership, ChannelLink, LinkCode | Clerk identity, mirrored organization membership, linked destinations and single-use expiring linking codes |
| CorsairIntegration, CorsairAccount, CorsairEntity, CorsairEvent | App configuration, encrypted tenant account, normalized entity and provider event. User tenants use the Clerk id. Organization tenants have the org prefix. |
| SyncItem, EmailEmbedding, ThreadSummary, PriorityScore | Fast mailbox rows, 1536-dimensional vectors, versioned summaries and triage. Existing style profiles and sender affinity still power inbox features. |
| ChatConversation, ChatMessage, AssistantMemory | Workspace, summary and turns, plus editable personal facts, interests, preferences, projects and decisions |
| AssistantTask | Owner, optional workspace and conversation, goal, kind, validated scope JSON, stop condition, time zone, wake, expiry, pause, optimistic version, attempts, lease, budget and latest result |
| AssistantRun | One execution per task and attempt with start, end and outcome state |
| AssistantEvent | Unique task and event key, message, unread state, delivery status and optional linked destination. Serves as the notification outbox. |
| PendingAction | One immutable payload and account binding per review id, optional parent task, expiration, claim time and outcome |
| ScheduledEmail, SnoozedThread, FollowUp | Existing deferred mail, snooze and reply reminder workflows. Scheduled mail now includes account binding and an atomic sending claim. |
| UserPreference, AuditLog | Notification, recall and time zone preferences plus existing append-only audit history |

The canonical schema is [schema.prisma](../prisma/schema.prisma). The two additive SQL migrations add the assistant, repair missing chat tables, install live triggers, freeze reviewed fields and add notification delivery. Indexes cover state and wake, expiry, owner and update, and delivery and creation. Prisma handles row ownership in application code. Do not issue database credentials to clients.

## Entry and clarification

The web landing composer saves a private draft for one tab for at most 15 minutes. Opening chat consumes it once. A human sends the message. The landing examples use Base UI tabs and the mobile menu uses a modal drawer. See the [interaction review](interaction-research.md).

For supported English and Hinglish reminder forms, the runtime resolves explicit times locally and checks for daylight-saving gaps and overlaps. When a clock time needs AM or PM it persists two UTC candidates in a `reminder` task, with a null wake and a 15-minute expiry. The public list drops both candidates. The original user, workspace and conversation can select a candidate through chat. The conditional update compares the version, state and expiry. Competing answers cannot schedule a second reminder. A newer ambiguous time question supersedes the previous one in that chat. The attention summary and both clients distinguish an unanswered question from an active watch.

Recent personal Gmail suggestions reuse priority scores from existing ingestion. The view joins the current unread sync row, entity, account and personal tenant. It excludes organization and shared inbox items. Dismissing a suggestion writes an audit receipt, leaving the provider unchanged. No inferred priority authorizes a provider action.

## Reports and clarification

A request naming both Gmail and Outlook or both Todoist and Asana can enter `waiting_for_event` with no wake time. The question has a 15-minute lifetime. Only an explicit choice in the original owner, workspace and conversation can queue the same version of the task. Cancellation, supersession and expiry leave the worker no runnable row. More complex exclusions need a revised request.

A single source uses a single bounded report. For multiple independent groups the worker collects evidence in up to three stages. Drive discovery and file reads stay together. Each stage checks its named providers, then saves private notes and advances the task version with the run receipt in one transaction. A lost wake is recoverable from the due row. A final tool-free synthesis emits one result. The maximum number of attempts is the planned steps plus two. Expiry is one hour from enqueue. The Activity API omits account fingerprints, private notes and internal watch state. Terminal transitions clear report notes. Completion verifies tool presence and source binding. Individual model assertions still need quality evaluation.

## Durable work

1. A task is committed before dispatch. Its due row is recoverable even when event delivery fails. A one-minute Inngest clock sends up to 200 due tasks, 100 notification deliveries and 100 overdue scheduled emails per pass. Assistant wakes have two retries and at most two concurrent steps per user. Notifications serialize per user. These limits do not bound unrelated legacy functions.
2. Normal work moves from queued or waiting_for_event to running, verifying and completed, failed or waiting_for_event. A two-minute lease supports recovery of abandoned read work. A transaction claims the current version, closes any abandoned attempt and inserts the run. The worker commits the result, optional event and chat message together. Cancellation or pause invalidates an earlier version. Expiration is recorded as canceled with an explanation. Reports expire after one hour and get up to three attempts.
3. Reminder and renewal checks use saved local time zones. Elapsed-hour reminders use anchored intervals. Calendar routines use local hours, minutes and a stored daily, weekday or named weekday cadence. The worker skips nonexistent times and avoids double delivery during repeated hours. It skips stale days after long outages. An edit updates the deduplication key, and resuming an overdue paused routine recomputes its next future date. Monthly USD renewals clamp end-of-month dates and alert 24 hours in advance or immediately when closer. Greenhouse, regional Lever and SmartRecruiters fetch one posting. Ashby reads a public board and compares only the [approved job](grok-bot-capabilities.md#public-job-monitoring). All four use fixed API hosts, refuse redirects and cap decoded responses at 12 MiB. The worker compares hashes and suppresses unchanged results. GitHub watches compare published stable release stamps against a baseline. Eligible temporary failures have a maximum of three consecutive attempts within the overall budget. Watches expire within 366 days and have at most 366 checks. Provider errors can block an opening. A reply watch stops at the first qualifying post-creation Gmail inbox message on the selected thread and optional sender. Sent, draft, spam and trash are excluded. Matching precedes embedding or summary work.
4. The existing Corsair webhook processor hands off to sync. Sync checks the entity account, plugin and tenant. An Inngest recovery sweep runs every five minutes for active Gmail reply watches. It checks up to 100 candidate rows from the last 48 hours of cached entity updates, excluding mail from before activation or the latest resume. It uses the same scoped match and conditional completion as live delivery. No model or provider call is needed for matching. Events missing from the cache still depend on provider redelivery. The [Gmail reply filter](../src/server/mail/gmail-reply.ts) checks submission, sender and MIME headers before matching live events. It skips [calendar responses](grok-bot-capabilities.md#calendar-responses-in-gmail) at the top level or in direct multipart alternatives. Independent calendar attachments do not disqualify a message. Cached replay and meeting prep apply the same rule in PostgreSQL before ordering messages. Gmail sync updates a pending follow-up only if its last send predates the eligible message. This conditional update runs before embedding and leaves dismissed follow-ups alone.
5. `waiting_for_approval` protects drafts and inactive monitor proposals. Approval validates owner, channel when applicable, revision and expiry. The binding includes current tenant account id and update time. Edits supersede an id. An approved draft becomes queued. For primary Google Calendar bookings the worker runs a [read-only conflict check](grok-bot-capabilities.md#approved-google-calendar-bookings) before claiming the write. It requires exact coverage and ignores intervals that merely touch the proposed event. A conflict or failed verification records a blocked review, a failed task and one Activity event. The worker rechecks access and expiry and commits a claim before a provider write. Cancellation wins until the claim. Approved plain and Meet bookings on primary Google Calendar carry a stable ID derived from the user and review revision. An inconclusive insert gets one [account-bound lookup](grok-bot-capabilities.md#recovering-a-lost-calendar-receipt) by that ID. The claim also sets a five-minute lease for [one read after an interrupted booking](grok-bot-capabilities.md#interrupted-calendar-bookings). A conditional update consumes this lease before the read. Attempt numbers prevent delayed responses from replacing the outcome. For a failed booking with an uncertain action, the owner can [request one more read](grok-bot-capabilities.md#checking-a-booking-again) before expiry. A server-only receipt marker in task scope pins the action ID and records consent. A versioned update makes the verification lease immediately due so the sweep can replace a lost wake. The worker checks membership and account access and updates the original outcome. This reuses the existing three-attempt budget and schema. Other stalled approval claims are flagged after five minutes. Gmail sends use a stable Message-ID. A provider exception can trigger a [read-only check](grok-bot-capabilities.md#checking-gmail-sent) of the individual Sent message within the attempt deadline. A personal email claim stores a private `sentReceipt` marker. The user can request one more check before expiry. The same versioned lease mechanism handles Calendar and Gmail with distinct markers, matching chat commands and account-bound readers. The receipt worker cannot call the send path. A failed lookup or lost worker after claiming never triggers a blind resend. Review unknown outcomes manually, including a scheduled email stuck in sending. Existing provider adapters vary in receipt quality. This is not exactly-once delivery across a network.
6. Activity is durable. In-app indicators are configurable. Optional Telegram or WhatsApp delivery checks the exact link, preference, read state and task again before a single dispatch attempt. Only reminders include their text. Other notices point to Activity. Provider uncertainty remains visible. An app in the background does not need a running model or phone timer.

## Realtime and cache

Each active service process uses a direct session to LISTEN on `hedwigs_changes`. Transaction triggers publish only owner and topic. The SSE endpoint checks identity, filters by owner and sends topic names without rows. It sends 15-second heartbeats, rotates at 110 seconds and instructs clients to reconnect. Reconnection triggers a fresh authorized read. Each process can fan out to many browsers, with the listener released when idle. A live session may keep Neon compute awake.

Use the pooled endpoint for Prisma and Corsair application queries. Account for both connection pools plus a direct listener per process. Web React Query uses a separate in-memory client per user and organization, 30-second freshness and 10-minute garbage collection. Invalidation bursts coalesce for 150 ms. Web Activity also refreshes every minute. The former shared IndexedDB cache is no longer restored. This change does not erase old browser storage. Chat and SSE responses use private no-store. Existing content hashes and versioned summaries prevent repeated inference on unchanged content. No shared cache stores private model results, permission checks or approvals.

The Expo client refreshes on foreground, coalesces live hints, reconnects on stream failure, and periodically refreshes while active. It clears in-memory view state when identity changes and stores the Clerk session in SecureStore. Background delivery uses linked chats. There is no device push registration or native offline mutation queue.

## Morning brief

“Give me a morning brief” creates one daily commitment check per owner and workspace. A transaction locks the owner row and reuses an existing active or pending brief. A new check starts at the next local 09:00. Scheduled summaries cover open approvals and upcoming reminder or renewal alerts before the following local 09:00. “Aaj ka brief dikhao” and “Show me today's brief” return open approvals and alerts remaining on the current local date without scheduling anything.

The [briefing reader](../src/server/agent/briefing.ts) rechecks workspace membership, reserves space for each nonempty category, then fills six places in deadline order. It labels dates and reports overflow. The worker fingerprints the selected records, overflow status and time zone. Empty and unchanged summaries stay silent. No model, inbox or third-party call is needed. Pause, expiry and task version guards apply.

### Optional calendar context

An explicit personal request for today’s brief with Google Calendar invokes a [read-only tool](../src/server/agent/brief-sources.ts) through the existing policy gateway. The server fixes the primary calendar, the interval from now to the next local date and a single page of up to 50 expanded events. Calendar reads check the account fingerprint before and after the provider call. A disconnect or changed binding discards the result. The ordinary and scheduled paths have no calendar grant.

The [formatter](../src/lib/calendar-brief.ts) checks timestamps, excludes declined, canceled, transparent and all-day entries, and compares absolute times before displaying local ranges. The transcript retains the returned times and recognized Google event links. Titles and other free text from invitations stay out of the response. Provider failures leave the local brief intact. A partial page or invalid entry marks the calendar summary incomplete.

### Next meeting today

An explicit [meeting request](../src/lib/brief-request.ts) uses the same bounded personal Calendar read as the agenda. The [turn handler](../src/server/agent/runtime.ts) skips local task summaries and model generation. By default it also skips inbox reads. The [formatter](../src/lib/calendar-brief.ts) keeps full event bounds for duration and uses the remaining local day for overlap checks. A busy event already in progress can conflict with an upcoming meeting but cannot become the next meeting. The guest counts exclude self and resources. The Calendar section contains fixed response labels, times, counts, prep advice and a recognized Google Calendar event URL when available. Corsair can still cache provider events under its existing account scope.

When the user explicitly adds Gmail, [meeting prep](../src/server/agent/brief-sources.ts) reads the sources sequentially. A verified Calendar response may supply a single guest address to a separately gated [personal inbox query](../src/inngest/jobs/insight.ts). Both the normalized sync sender and a single source From header must match the address. The source thread, message date and inbox labels must agree with the selection. Only a thread link, local time and read state can enter chat. The Calendar account stays pinned through the Gmail lookup. A change to Calendar access withholds both sections. A Gmail failure preserves the verified Calendar section.

### Personal calendar openings

The [one-time request parser](../src/lib/brief-request.ts) recognizes English and Hinglish requests that specify a calendar, today and a duration. Personal chat uses the existing read-only Calendar gate with account checks before and after one Corsair FreeBusy request. The server limits the read to the primary calendar and the rest of today. [Explicit hours](grok-bot-capabilities.md#requested-hours-for-free-time) narrow the provider request itself. Invalid or ambiguous windows stop before connector access. Returned bounds must match the query. The [slot finder](../src/lib/calendar-slot.ts) validates coverage and sorts up to 1,000 busy intervals. It advances a whole-minute start past conflicts. Only the resulting suggestion or status enters chat. No event details, model call, scheduled grant or booking are needed. [Scope and test results](grok-bot-capabilities.md#personal-free-time).

### Optional Gmail context for daily briefs

The [one-time request parser](../src/lib/brief-request.ts) recognizes explicit English and Hinglish source lists. [Personal brief sources](../src/server/agent/brief-sources.ts) run independently under the policy gateway. Gmail and Calendar access is checked before and after each read. An unverifiable result leaves the other sections intact. Scheduled checks do not inherit these grants.

The Gmail section reuses [Activity’s scoped priority query](../src/inngest/jobs/insight.ts) with additional message filters. Both the sync record and the Gmail entity must identify the same unread personal inbox message. Sent, draft, spam and trash labels disqualify it. Up to four rows are read to display three ranked links and detect overflow. Only the thread ID, timestamp, priority and whether it was set manually are selected. The chat transcript retains links and priority metadata. This read does not fetch mail bodies, change labels or run a classifier.
