# Grok Bot task comparison and Hedwigs evaluations

> **Current channel policy.** The linked assistant turns and approvals documented below are historical. Telegram and WhatsApp now support [pairing and notifications only](../CHANNELS.md). Use Hedwigs chat for commands and approvals.

Research on 23 December 2026 used Firecrawl to read the public documentation linked below. These sources establish advertised tasks, examples and controls. They provide no common evaluation score or private implementation details. A public example does not establish success in every account or environment.

## What the product describes

* The [overview](https://docs.grok.com/grok-bot/overview), [introduction](https://grok.com/news/introducing-grok-bot) and [design notes](https://grok.com/news/designing-grok-bot) describe persistent work, memory, delegation between bots, and a shared cloud computer. The introduction gives examples of outbound research, preparing a demo, CRM follow-up and pipeline operations.
* [Use cases](https://docs.grok.com/grok-bot/use-cases) describes morning briefs, inbox sorting and drafts, competitor research, travel comparisons and meeting prep. It also covers sales development, matching invoices, marketing, talent sourcing, paid media, expenses, product analytics, defect reproduction and account health.
* [Computer and connected apps](https://docs.grok.com/grok-bot/computer-and-apps) describes observing work, manual takeover for sensitive steps, OAuth connections and app-specific permissions. Example integrations include Gmail, Calendar, Sheets, Docs, Slack, Asana, Stripe and data warehouses. API credits, admin policy and provider grants affect availability.
* [Skills and routines](https://docs.grok.com/grok-bot/skills-routines-and-automations) describes saving a repeatable procedure with inputs, verification and safety boundaries, demonstration, scheduling, event triggers, test runs where supported, pause, edit and removal. The [trigger reference](https://docs.grok.com/grok-bot/routine-triggers) distinguishes schedules, Slack, GitHub, Teams, Linear, Sentry, PagerDuty, bot email, Gmail, webhooks and watched apps or pages.

## Evidence and next tests

| User goal | Hedwigs today | Next evaluation and remaining engineering |
|---|---|---|
| “Remind me every weekday at 8:30 AM to check my priorities” | Web, linked chat and Expo use the same turn handler. Daily, weekday and named-weekday reminders preserve local time across daylight-saving changes. Personal web and Expo chats show [remaining reminders this week](#remaining-reminders-this-week). The planner can preview three concrete dates and generate a calendar file on the device. | Compare device and account time zones in real sessions. [Outage recovery](#recurring-reminders-after-downtime) now covers competing workers. Measure delivery lag and duplicates with a live queue and an opted-in device. A calendar import is independent of future edits to a server task. |
| Prepare my day and highlight urgent messages | [Scheduled and on-demand briefs](#morning-briefs-and-local-deadlines) surface time-sensitive reviews and alerts together. [Explicit calendar briefs](#calendar-overlaps-in-a-personal-brief) flag the first timed overlap. [Explicit Gmail briefs](#gmail-priorities-in-a-personal-brief) add recent unread priority links alongside the calendar. [Optional renewal totals](#optional-renewal-total-in-a-personal-brief) cover saved plans through Sunday. [Unread watch updates](#unread-watch-updates-in-a-personal-brief) link to recent job and release changes. Multi-source reports checkpoint read stages. | A unified daily digest with changes since the last acknowledged brief and verified source links is incomplete. Test omissions and irrelevant notices using synthetic calendars, inboxes and files. |
| Find an opening today, tomorrow or on my next working day | [Personal free time](#personal-free-time) checks the first whole-minute opening on the primary Google Calendar today or [tomorrow](#free-time-tomorrow) in English or Hinglish, optionally [within requested hours](#requested-hours-for-free-time). The [next working day](#next-working-day) skips days off and can restrict saved shifts to [a requested time range](#preferred-hours-on-the-next-working-day). | [Saved working hours](#saved-working-hours) support [weekdays only](#weekday-working-hours), [split shifts](#split-working-hours), [custom workweeks](#custom-working-days), [different hours by day](#different-hours-by-day), [single dates](#single-days-off), [vacation ranges](#vacation-ranges) and one-time overrides. [Two options](#two-calendar-options) reuse the first verified read. A [short reply](#answering-a-calendar-time-question) supplies missing hours. An [exact recheck](#rechecking-a-calendar-option) can detect a new conflict. Ask for [a replacement](#replacing-a-busy-calendar-option), [an earlier or later time](#earlier-or-later-calendar-options), [a cutoff](#calendar-replacements-with-a-clock-cutoff) or [a narrower range](#replacement-within-a-time-range) inside the original window. Draft a personal hold for [one displayed option](#holding-a-displayed-calendar-option) or [the replacement](#personal-hold-for-a-replacement-slot) with explicit approval. [Booking checks](#approved-google-calendar-bookings) now cover a slot filling after the suggestion. |
| Prepare for my next meeting | [Calendar prep](#next-meeting-prep) checks timing, replies and conflicts. [Optional Gmail context](#guest-inbox-context) skips automatic mail, [calendar responses](#calendar-responses-in-gmail) and [mail reports](#gmail-read-receipts-and-delivery-reports). It can show the [latest direct reply in Sent](#direct-replies-in-meeting-prep) to the matching guest message. | Evaluate whether the conversation concerns the meeting and whether a question remains open before suggesting a follow-up. |
| Keep track of changes while I am away | Reply watches, [weekly renewal estimates](#weekly-subscription-estimates), [Greenhouse, Lever, SmartRecruiters and Ashby job changes](#public-job-monitoring), public GitHub stable releases and targeted Docs watches. Gmail has a bounded cached replay path. [Automatic replies](#automatic-mail-and-reply-watches) with explicit submission markers, [recognized RSVPs](#calendar-responses-in-gmail) and [read receipts and delivery reports](#gmail-read-receipts-and-delivery-reports) leave the watch open. | Expose opt-in, event-specific Slack, issue and PR triggers with replay protection. Test duplicates, disconnections, edits, stale deliveries and tenant changes for each. |
| Draft a reply, schedule a meeting, update a CRM or ticket | Existing registry covers corresponding proposals and scoped reads. Approval binds exact drafts. Gmail checks the [individual Sent message](#checking-gmail-sent) and supports one explicit recheck. [Interrupted scheduled sends](#interrupted-scheduled-gmail) can recover a matching receipt. [Primary Calendar bookings](#approved-google-calendar-bookings) recheck availability after approval. Plain and Meet bookings can [recover a missing receipt](#recovering-a-lost-calendar-receipt), [resume verification after a crash](#interrupted-calendar-bookings) and [check once more on request](#checking-a-booking-again). | Exercise real consent and revocation in isolated provider accounts. Add uncertain-outcome reconciliation per provider before expanding write permissions. |
| Reuse a learned process | Explicit preferences, editable memory, summaries, source selection, time questions and narrow recurring tasks. | Introduce versioned user-owned procedures, input schemas, dry runs, read budgets and approval boundaries. Never promote a tool response to a standing instruction. |
| Assemble a deck, compare flights, reconcile invoices or run analytics | Some source reads and summaries are possible. Slides is a reader. | No end-to-end deck authoring, travel inventory, expense ledger, ad controls or general purchasing. [Next meeting prep](#next-meeting-prep) verifies scheduling and RSVP evidence. Prior conversations, open threads and a read-only travel comparison remain open. |
| Observe a cloud computer or delegate to several persistent bots | The current runtime coordinates bounded tools and durable stages. | No general remote computer, browser takeover, shared login state or multi-bot delegation. These require isolation, explicit grants, audit trails, user takeover and separate cost limits. |

## Limits of the comparison

The tests use controlled examples, a real database and synthetic providers. Measure successful outcomes, cost per successful task, first useful response, evidence fidelity, notification precision, recovery and unauthorized actions on a representative consented bilingual set. Compare like-for-like tasks under the same permission constraints. Neither provider access nor a passing fixture suite establishes equal intelligence.

## Personal cloud readers

As of 28 December 2026 Hedwigs registers **36 plugins**, including eight personal cloud readers through self-hosted Corsair. Granola is the eighth reader. A saved key indicates local setup. The first personal chat request checks provider access. See [key setup](local_development.md#personal-cloud-keys) and the [implementation](../src/server/plugins/cloud-read.ts).

| Ask in personal web or Expo chat | What one request can show |
| --- | --- |
| “Mere Supabase projects dikhao” | [Supabase projects](#supabase-project-statuses) on [stable pages](#stable-supabase-project-pages) or [one specific region](#supabase-region-filter). Ask for [one matching total](#direct-supabase-project-counts) and [show those projects](#show-projects-after-a-supabase-count), [counts by region](#supabase-project-counts-by-region), [counts by status](#supabase-status-summary), [one state](#supabase-status-filter), [failed operations](#supabase-projects-with-failed-operations), [unhealthy or failed projects](#unhealthy-or-failed-supabase-projects) or check one name in [ASCII](#supabase-project-status-by-name) or [Devanagari](#supabase-projects-with-devanagari-names). Use the [project ref](#supabase-project-status-by-reference) for duplicate names and [compare its status once](#supabase-project-status-recheck). No table access. |
| “Show my Neon projects” | Project names and regions in the configured organization. Ask for [Postgres versions](#neon-postgres-versions), [counts by version](#neon-project-counts-by-postgres-version) for [one region](#neon-projects-by-postgres-version-in-one-region), [matching projects](#matching-neon-projects-by-postgres-version) or the whole organization, [a count without names or regions](#neon-project-count), [one major version’s count](#neon-project-count-for-one-postgres-version), [one region’s count](#neon-project-count-for-one-region), [both filters together](#neon-version-count-in-a-region), [counts by region](#neon-project-counts-by-region), [matching counts by region](#matching-neon-projects-by-region), [a partial name or ID search](#neon-project-search) or [the next five](#next-five-neon-projects). [Counts check up to two pages](#neon-counts-across-two-pages). A mismatched organization or unavailable project invalidates the response. |
| “Cloudflare ke zones batao” | [Count zones](#cloudflare-zone-counts), group them [by status](#cloudflare-zones-by-status) or [within one account](#cloudflare-status-counts-for-one-account), [count one status in that account](#cloudflare-count-for-one-status-in-one-account), check [one exact zone](#cloudflare-exact-zone-lookup) in ASCII or [Devanagari](#cloudflare-zones-in-devanagari), [choose its account](#cloudflare-zone-status-by-account), [read assigned nameservers](#cloudflare-assigned-nameservers), [get status and nameservers together](#cloudflare-zone-status-and-assigned-nameservers), [include the pause state in the same read](#cloudflare-zone-setup-in-one-read), [check one pause flag](#cloudflare-zone-pause-check), [get status and pause state together](#cloudflare-zone-status-and-pause-state), [count paused zones](#counting-paused-cloudflare-zones), [list paused domains](#listing-paused-cloudflare-zones) and [continue once](#next-five-paused-cloudflare-zones), or list five names per [numbered page](#cloudflare-zone-pages), optionally [filtered by status](#cloudflare-zone-status-filters). No DNS records or changes. |
| “Meri Higgsfield request &lt;UUID&gt; complete hui kya?” | [Check completion directly](#higgsfield-completion-by-request-id) with a [warning for expiring output](#higgsfield-expiry-warnings), ask [when request data expires](#higgsfield-request-expiry) or [whether it expires within two hours](#higgsfield-expiry-windows). Use “Check Higgsfield status &lt;UUID&gt;” for the status alone. While pending, use [one follow-up](#higgsfield-status-recheck) to [compare the two checks](#higgsfield-status-comparison) or [ask if it finished](#higgsfield-completion-questions). After completion, [ask once about expiry](#higgsfield-expiry-after-completion) when offered. No media, generation or cancellation. |
| “Meri Sentry organizations dikhao” | Organization names from the default endpoint or [one selected region](#sentry-organizations-by-region). Ask “Meri EU wali Sentry organizations dikhao” to check the EU, then [continue once](#next-five-sentry-organizations). |
| “Show my high-urgency open PagerDuty incidents” | [Check one number](#pagerduty-incident-by-number), [compare its status once](#pagerduty-incident-status-recheck) or filter by [urgency](#pagerduty-incident-urgency) and [status](#pagerduty-incident-status), then ask for the [next five](#next-five-pagerduty-incidents). No titles or acknowledgement actions. |
| “Show my active Stripe products” or “Stripe product prod_Orchid7x ka status batao” | [Two pages of active product names](#next-five-active-stripe-products) or [one product’s status and mode](#stripe-product-status-by-id). No payments or customer records. |
| “Mere Granola notes dikhao” | [Recent Granola titles](#granola-note-titles) or [one local day](#granola-titles-by-local-day) from notes with generated summaries. Ask “Agle 5 Granola notes dikhao” once to [continue the original date range](#continuing-a-dated-granola-list). No transcripts or note bodies. |

**Research and limits.** Firecrawl checked the provider references and [Grok Bot apps](https://docs.grok.com/grok-bot/computer-and-apps) and [routine triggers](https://docs.grok.com/grok-bot/routine-triggers). Stripe, Sentry, PagerDuty and Granola are relevant examples. The other four came from the user request. [Dots](https://openai.com/index/introducing-dots/) and [OpenBot](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) informed the personal access boundary. The [design review](https://x.com/Sujay__Raj/status/2136447337807429837) informed keyboard, failure and pending states in the existing connector grid. No new dependencies.

**Initial seven readers.** 71 focused [parser](../src/lib/cloud-request.test.ts) and [provider](../src/server/plugins/cloud-read.test.ts) tests passed. All 16 focused [app](../tests/assistant.integration.ts) and [key](../tests/cloud-keys.integration.ts) cases passed on a fresh loopback database. Seven English web requests and seven Hinglish Expo requests returned the expected fields, with one mock read each and no model calls. Cases cover competing first saves, account changes during a read, late replies, denied contexts and model history exclusion. Chromium passed the desktop and narrow phone key forms, including invalid input, keyboard submit and disconnect.

A local timing run used `readerFixture` and the actual chat POST handler with a fresh conversation per request. After one warm-up per plugin, 10 sequential alternating Hinglish and English turns per plugin gave **70/70 correct headings**, **16.7 ms median**, **28.5 ms p95** and **40.6 ms maximum** through response text. This measures local routing with Postgres and mocked account and provider calls. Network, real key decryption, devices, live service latency and a matched Grok Bot evaluation remain unmeasured.

**Next gaps.** Test a narrowly scoped read for another documented app, pagination for the other list readers, region selection and expiry warnings for other services that supply a verifiable date. Measure correctness and p95 on comparable bilingual tasks before claiming parity. No cloud event subscriptions, background access, workspace access, Telegram or WhatsApp reads.

### Next five Sentry organizations

In personal web or Expo chat, ask **“Meri EU wali Sentry organizations dikhao”**. When offered, send **“Show the next 5 Sentry organizations”** or **“Agle 5 Sentry organizations dikhao”** as the next message within 15 minutes. The follow-up works once across devices in the same chat. It keeps the original default, US or EU endpoint. To change regions, start a new list. Only people whose connection can see more than five organizations need this. An organization-bound key may see only its own organization.

Firecrawl checked Sentry’s [organization list](https://docs.sentry.io/api/organizations/list-your-organizations/), [regional domains](https://docs.sentry.io/api/#choosing-the-right-api-base-domain) and [pagination](https://docs.sentry.io/api/pagination/) on 29 December 2026. The existing [Corsair reader](../src/server/plugins/cloud-read.ts) uses `org:read` and a fixed GET per turn. It requests six rows, then up to eleven from the same endpoint. It never follows a Link URL. Every row in a regional request must match that region. A digest binds the endpoint and the first six IDs and names, including the first unseen organization. Missing IDs prevent continuation and duplicate IDs invalidate a page. Rows 7–10 reflect the later read. An eleventh row signals a partial list.

The [chat handler](../src/server/agent/cloud-reader.ts) checks the user, connection, conversation, original region and reply. It consumes the follow-up before the second GET, including on failure. Changed lists require a fresh question. The reply omits IDs, slugs, URLs and cursors. The [personal access limits](#personal-cloud-readers) still apply. [Grok Bot](https://docs.grok.com/grok-bot/routine-triggers) documents Sentry issue triggers. Issue monitoring and a third page remain out of scope.

**Local verification.** Nine unit and nine integration cases failed before implementation. Afterward, 1,378 focused [parser](../src/lib/cloud-request.test.ts) and [provider](../src/server/plugins/cloud-read.test.ts) checks and 299 selected [chat](../tests/assistant.integration.ts) and [encrypted connection](../tests/cloud-keys.integration.ts) tests passed. Coverage includes web to Expo, concurrent attempts, expired or edited turns, key rotation, denied access, cross-region rows and exclusion from later model prompts.

A temporary probe timed chat POSTs through response text in fresh conversations with local PostgreSQL, synthetic accounts, mocked HTTP and zero model calls. After two warm-up pairs, both languages and all three endpoints covered six sizes (6, 7, 9, 10, 11 and 15). Each combination included two stable lists, one replaced ID with the same name and one renamed sixth row. Scoring checked GETs, endpoint, first-page rows and the exact next rows and partial-list hint or a verified refusal.

| List and build | Verified follow-ups | Mock GETs across both turns | First page median / p95 | Follow-up median / p95 |
| --- | ---: | ---: | ---: | ---: |
| Stable, baseline | 0/72 | 72 | 17.57 / 27.26 ms | 10.76 / 16.16 ms |
| Changed, baseline | 0/72 | 72 | 16.84 / 25.80 ms | 10.82 / 17.43 ms |
| Stable, change | 72/72 | 144 | 20.46 / 27.39 ms | 21.74 / 32.43 ms |
| Changed, change | 72/72 | 144 | 20.66 / 27.67 ms | 19.94 / 26.56 ms |
| Stable, change repeat | 72/72 | 144 | 17.81 / 30.10 ms | 17.70 / 29.77 ms |
| Changed, change repeat | 72/72 | 144 | 18.03 / 27.48 ms | 16.33 / 26.48 ms |
| Stable, baseline repeat | 0/72 | 72 | 19.28 / 28.26 ms | 11.95 / 19.56 ms |
| Changed, baseline repeat | 0/72 | 72 | 18.36 / 26.47 ms | 11.74 / 19.56 ms |

The baseline (`eedcb03`) clarified every follow-up without another GET. It exposed no stale rows but could not verify changes. The follow-up now costs one additional GET. Repeating in reverse build order reproduced all success and call counts. Both runs showed the correct next rows on every stable list and withheld the second page in every changed case. These local timings exclude real Sentry latency and physical devices.

### Sentry organizations by region

In personal web or Expo chat ask **“Show my Sentry organizations in the US”** or **“Meri EU wali Sentry organizations dikhao”**. Each question selects one region and shows up to five names. A later plain list still uses the default endpoint. An empty page means no organizations were visible in that region with the saved credential. A denied request never retries elsewhere.

On 28 December 2026 Firecrawl verified Sentry’s [regional API domains](https://docs.sentry.io/api/#choosing-the-right-api-base-domain), [US and EU locations](https://docs.sentry.io/organization/data-storage-location/) and [organization list](https://docs.sentry.io/api/organizations/list-your-organizations/). The existing Corsair [reader](../src/server/plugins/cloud-read.ts) uses `org:read` and one GET to `us.sentry.io` for US or `de.sentry.io` for EU. The [parser](../src/lib/cloud-request.ts) accepts DE as an EU alias. Before displaying names, the reader checks every returned `links.regionUrl`, including the sixth row used to detect a partial list. The [chat handler](../src/server/agent/cloud-reader.ts) also requires a matching region on the result. API links never select a destination. The permission boundaries follow [Grok Bot app access](https://docs.grok.com/grok-bot/computer-and-apps), [Dots permissions](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups).

**Local evidence.** Before the change 13 unit and five integration cases failed. Afterward 1,017 focused [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) checks and 183 selected [chat](../tests/assistant.integration.ts) and [encrypted connection](../tests/cloud-keys.integration.ts) checks passed. Cases cover wrong or missing region evidence, mixed instructions, ambiguous regions, empty results, denied access, revocation and linked-channel refusal.

| List request | Correct replies | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: |
| Default endpoint | 56/56 | 56 | 14.74 ms | 23.81 ms |
| Selected region | 56/56 | 56 | 15.13 ms | 26.39 ms |

A temporary probe timed chat POSTs through response text on fresh local PostgreSQL with the real reader, synthetic account bindings, mocked HTTP and zero model calls. After two warm-up pairs, identical pages of zero through six organizations covered both languages, both regions and both execution orders. Each case checked the URL, method and exact answer. All 56 regional requests selected and displayed the requested region. The default list gives no region guarantee. The additional checks had a higher median and p95 here. Pages beyond the first ten organizations, live latency, physical devices and comparable assistant evaluations remain open.

### Next five active Stripe products

In personal web or Expo chat, ask **“Show my active Stripe products”**. When the reply offers another page, use **“Agle 5 active Stripe products dikhao”** or **“Show the next 5 active Stripe products”** as the next message in that conversation within 15 minutes. The second page shows products 6 through 10 when available. A partial result can still mean there are more products.

On 29 December 2026 Firecrawl checked [Stripe product lists](https://docs.stripe.com/api/products/list), [product fields](https://docs.stripe.com/api/products/object), [key permissions](https://docs.stripe.com/keys) and [Grok Bot’s Stripe connection](https://docs.grok.com/grok-bot/computer-and-apps). [Dots](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) informed the personal scope.

Stripe lists newest products first. The [Corsair reader](../src/server/plugins/cloud-read.ts) requests six active products and displays five names. Continuing requires distinct IDs and the expected live or test mode. One GET rereads up to eleven products and checks the order, IDs and names of the first six, including the first unseen product. The [chat handler](../src/server/agent/cloud-reader.ts) binds the saved digest to the conversation, original turn, reply and account revision. It spends the single follow-up before provider access. A changed prefix requires a fresh list. The continuation stores no raw product IDs or Stripe cursor.

Eight unit and seven integration cases failed before implementation. Afterward, 1,113 focused [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) tests and 206 selected [chat](../tests/assistant.integration.ts) and [encrypted key](../tests/cloud-keys.integration.ts) checks passed. Cases include web to Expo, changed accounts, expired and concurrent requests, a missing digest, edited questions, duplicate IDs, inactive products and mismatched modes.

| Second chat turn | Expected result | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: |
| Stable first six | 40/40 correct second pages | 40 | 11.7 ms | 27.9 ms |
| Replaced first ID or renamed sixth product | 40/40 withheld pages | 40 | 10.7 ms | 20.0 ms |

A temporary probe timed chat POST through response text after two warm-up pairs, using fresh local PostgreSQL, the real reader and mocked HTTP. It paired both languages and both execution orders with catalogs of six through ten products. Each initial list took one additional GET. No model calls occurred. Live latency, changes beyond the checked prefix and further pages remain open. The existing 128 KiB response cap applies.

### Stripe product status by ID

In personal web or Expo chat, ask **“Is my Stripe product prod_Orchid7x active?”** or **“Stripe product prod_Orchid7x ka status batao”**. The active list shows up to five names per page. Absence from that list cannot establish inactivity. The self-hosted Corsair reader can check a single product, including an inactive one. A partial list without a continuation suggests the command.

Firecrawl checked [Grok Bot’s Stripe example](https://docs.grok.com/grok-bot/computer-and-apps), Stripe’s [retrieve endpoint](https://docs.stripe.com/api/products/retrieve), [product fields](https://docs.stripe.com/api/products/object) and [restricted keys](https://docs.stripe.com/keys). The [reader](../src/server/plugins/cloud-read.ts) makes one GET, verifies the case-sensitive ID and checks that the mode matches the connected key. The [reply](../src/server/agent/cloud-reader.ts) shows only active or inactive and test or live mode. A 404 or inconsistent result leaves status unverified and never triggers a list request. The personal transcript retains the product ID in the question. Model history excludes the exchange.

**28 December 2026 verification.** Before implementation, 23 [parser](../src/lib/cloud-request.test.ts) and [provider](../src/server/plugins/cloud-read.test.ts) checks and four integration cases failed. Afterward, 846 focused unit checks and 140 selected [chat](../tests/assistant.integration.ts) and [encrypted account](../tests/cloud-keys.integration.ts) checks passed on fresh local PostgreSQL. Coverage includes mixed actions, multiple IDs, mode mismatch, deleted products, malformed results, a missing product, blocked contexts and disconnects.

| Command and expected output | Correct | Product names shown | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| List the five active names | 40/40 | 200 | 40 | 12.9 ms | 16.7 ms |
| Check one ID for status and mode | 40/40 | 0 | 40 | 13.4 ms | 19.2 ms |

The local probe timed the actual chat POST through response text with a mocked account, the real reader, synthetic test key and mocked Stripe. After two warm-up pairs, each of ten products (five active) was checked in both languages and both command orders. No model calls. Each row measures its own task. Live latency and comparative assistant performance remain unmeasured.

**Limits.** Chat accepts `prod_` followed by 1–64 ASCII letters or digits. Custom formats, prices, checkout readiness and background monitoring remain out of scope.

### Next five PagerDuty incidents

In personal web or Expo chat, ask **“Show my high-urgency open PagerDuty incidents”**. When the first page offers more, send **“Agle 5 PagerDuty incidents dikhao”** or **“Show the next 5 PagerDuty incidents”** as the next message within 15 minutes. This works across devices in the same chat. Page two repeats the original status and urgency filters and shows up to five more incident numbers and states. A request for another status or urgency needs a fresh list.

Firecrawl checked PagerDuty’s [List incidents](https://docs.pagerduty.com/developer/api/reference/rest/incidents/list-incidents) and [pagination](https://developer.pagerduty.com/docs/rest-api-v2/pagination/) on 29 December 2026. The existing self-hosted Corsair [reader](../src/server/plugins/cloud-read.ts) makes one newest-first GET per page, retaining the provider’s default time window. The first request checks six rows. The next checks up to ten from the start. A new alert or resolution can shift rows, so it compares the first six numbers and states, including the first unseen one, before showing rows 6–10. Duplicate numbers, inconsistent paging metadata or a filter mismatch invalidate the page. The chat never returns titles, descriptions or provider cursors.

The [handler](../src/server/agent/cloud-reader.ts) binds the reply to its conversation, user, connection, original filters and a digest of the first six rows. It claims that follow-up once before any second GET, even on failure. A stale or shifted list needs a new question. [Grok Bot](https://docs.grok.com/grok-bot/routine-triggers) also documents incident events. This feature requires an explicit request and uses the personal access boundaries described under [cloud readers](#personal-cloud-readers).

**Verification.** Before implementation five unit and nine integration cases failed. Afterward, 1,364 focused [parser](../src/lib/cloud-request.test.ts) and [provider](../src/server/plugins/cloud-read.test.ts) tests and 291 selected [chat](../tests/assistant.integration.ts) and [encrypted connection](../tests/cloud-keys.integration.ts) tests passed. They cover web to Expo, concurrent attempts, expiry, edited or interrupted conversations, key rotation, rejected access and exclusion from later model prompts.

A temporary probe timed both chat POSTs through response body consumption. Each run used a fresh local PostgreSQL database, synthetic accounts, mocked HTTP and zero model calls. After two warm-up pairs, each language covered six list sizes (6, 7, 9, 10, 11, 18) and four scopes (all, open, high urgency, high urgency and open). Each combination included two stable lists, one with a changed first state and one with a replaced sixth incident. Scoring checked the original page, GET targets and filters, exact second-page rows and partial-list hint, or a safe restart after a changed boundary.

| Provider list | Verified follow-ups | Mock GETs across both turns | First page median / p95 | Follow-up median / p95 |
| --- | ---: | ---: | ---: | ---: |
| Stable, baseline | 0/96 | 96 | 22.06 / 40.82 ms | 14.01 / 21.31 ms |
| Changed, baseline | 0/96 | 96 | 22.23 / 31.10 ms | 13.41 / 19.37 ms |
| Stable, change | 96/96 | 192 | 22.63 / 37.19 ms | 22.90 / 35.70 ms |
| Changed, change | 96/96 | 192 | 22.94 / 36.55 ms | 21.61 / 32.63 ms |
| Stable, change repeat | 96/96 | 192 | 20.73 / 32.17 ms | 20.88 / 27.86 ms |
| Changed, change repeat | 96/96 | 192 | 20.95 / 35.11 ms | 19.35 / 31.90 ms |
| Stable, baseline repeat | 0/96 | 96 | 19.98 / 31.26 ms | 13.05 / 24.38 ms |
| Changed, baseline repeat | 0/96 | 96 | 19.41 / 30.23 ms | 12.80 / 29.52 ms |

The baseline (`b1fc273`) clarified every follow-up without reading again. It exposed no stale rows but could not verify changes. The new follow-up adds one GET and takes longer locally. Both runs returned the right rows on every stable list and withheld the second page in every changed case. Only the first six rows are compared across reads. Rows 7–10 reflect the second read. There is no third page, background monitoring or live-provider performance measurement.

### PagerDuty incident urgency

In personal web or Expo chat, ask **“Mere PagerDuty ke high urgency open incidents dikhao”** or **“Show my high-urgency open PagerDuty incidents”**. Use `high` or `low` urgency with an optional status. Without a status, resolved incidents can appear too. Priority requests get a clarification. The reply shows up to five incident numbers and states within PagerDuty’s default time window.

Firecrawl confirmed that [List Incidents](https://docs.pagerduty.com/developer/api/reference/rest/incidents/list-incidents) supports `urgencies[]` alongside `statuses[]` and requires the account’s `urgencies` ability. The existing [Corsair reader](../src/server/plugins/cloud-read.ts) sends both filters before pagination and checks every returned row, including the sixth. The [chat handler](../src/server/agent/cloud-reader.ts) checks both filters even on empty pages. Permission failures never trigger a broader read.

**28 December 2026 verification.** Nine unit and three integration tests failed before implementation. Afterward, 926 [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) tests and 161 selected [chat](../tests/assistant.integration.ts) and [encrypted key](../tests/cloud-keys.integration.ts) tests passed. They cover mixed actions, account changes, invalid urgency, missing fields and discarded pages.

For 40 paired requests, success meant seeing the one high-urgency open incident in the first reply. Each synthetic list had a newer high-urgency resolved incident followed by ten open incidents. The target took each open position four times, balancing language and request order. After two warm-up pairs, timings covered the chat POST through body consumption with fresh conversations, local PostgreSQL and mocked HTTP.

| Request | Target visible | Median | p95 | Mock GETs | Model calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Open | 20/40 | 17.1 ms | 22.5 ms | 40 | 0 |
| High urgency and open | 40/40 | 17.2 ms | 30.7 ms | 40 | 0 |

The filtered request had higher p95 in this local sample. Live latency and cross-assistant performance remain unmeasured. [Grok Bot documents incident triggers](https://docs.grok.com/grok-bot/routine-triggers). Hedwigs requires an explicit request for each page and cannot subscribe to changes.

### PagerDuty incident by number

In personal web or Expo chat, ask **“Check PagerDuty incident #1763”** or **“PagerDuty incident #1763 ka status kya hai?”**. The existing self-hosted Corsair plugin can now find an incident outside the five recent results. A partial list suggests the command. Use the number for the connected PagerDuty account. The reply shows the verified number and current state and offers [one recheck](#pagerduty-incident-status-recheck).

Firecrawl confirmed that [Get an incident](https://docs.pagerduty.com/developer/api/reference/rest/incidents/get-incident) accepts an incident number. The [reader](../src/server/plugins/cloud-read.ts) makes one GET without optional details and checks the number in the returned incident. The [chat handler](../src/server/agent/cloud-reader.ts) requires a single complete match and a current account binding. A missing or mismatched incident never triggers a list read. The transcript retains the number, while model history excludes the exchange.

**28 December 2026 verification.** Three [chat tests](../tests/assistant.integration.ts) failed before the handler forwarded and verified the number. The updated code passed 631 [parser](../src/lib/cloud-request.test.ts) and [provider](../src/server/plugins/cloud-read.test.ts) checks plus 94 selected chat and [encrypted key](../tests/cloud-keys.integration.ts) tests on fresh local PostgreSQL. Coverage includes English and Hinglish, unsafe or multiple numbers, mixed actions, 404s, partial pages, wrong numbers and permission changes.

| Find the known number and state in one reply | Correct | Unrelated rows shown | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recent list | 20/40 | 180 | 40 | 16.7 ms | 25.6 ms |
| Number lookup | 40/40 | 0 | 40 | 15.3 ms | 24.6 ms |

The paired probe used the same ten synthetic incidents per pair, placing the target equally often in each position. After one warm-up per mode, 20 English and 20 Hinglish pairs balanced request order in fresh conversations. Timing covered chat POST through response text with the actual reader, mocked HTTP and zero model calls. The list correctly displayed five rows, so it could answer only when the target was in those five.

**Limits.** This is an on-demand check. [Grok Bot documents incident triggers](https://docs.grok.com/grok-bot/routine-triggers). Hedwigs has no PagerDuty subscription or automated status updates. Live latency and comparable cross-assistant performance remain unmeasured.

### PagerDuty incident status recheck

In personal web or Expo chat, ask **“Check PagerDuty incident #1763”**. Within 15 minutes, use the next message to ask **“Mere PagerDuty incident ka status badla kya?”** or **“Has my PagerDuty incident status changed?”**. A reply such as `#1763 · acknowledged` followed by “Pichhli baar triggered tha.” compares two observations. If both match, Hedwigs says so. Intermediate changes can go unseen.

On 30 December 2026 Firecrawl confirmed that [Get an incident](https://docs.pagerduty.com/developer/api/reference/rest/incidents/get-incident) accepts a number and documents `incidents.read` for scoped OAuth. [PagerDuty incident statuses](https://docs.pagerduty.com/incident-management/incidents/overview#incident-statuses) include triggered, acknowledged and resolved. Resolved incidents can reopen. The existing [Corsair reader](../src/server/plugins/cloud-read.ts) checks the returned number on each GET. Titles, assignees and status history stay out of the reply.

The [handler](../src/server/agent/cloud-reader.ts) verifies the original incident number, prior status, reply, message, user, chat and current connection. It claims the single recheck before reading, even if access is then revoked. Lists cannot select an incident for comparison. Shared workspaces, Telegram and WhatsApp cannot use this read. [Dots app permissions](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) informed the scope. [Grok Bot documents PagerDuty event triggers](https://docs.grok.com/grok-bot/routine-triggers). Automatic monitoring remains open.

**Local verification.** Six [parser](../src/lib/cloud-request.test.ts) and eleven [chat](../tests/assistant.integration.ts) cases failed before implementation. Afterward 1,446 focused unit and 331 selected integration checks passed, including web to Expo, edited messages, account rotation, expiry, concurrent claims, revoked access, malformed replies and model history exclusion.

| Second question | Correct | Mock GETs | Model calls | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Short comparison on [27528e0](https://github.com/Mayank-saraswal/jacksparrow/commit/27528e0f0835236b96e90379cdb8bdb5cb940c00) | 0/72 | 0 | 0 | 7.97 ms | 10.83 ms |
| Short comparison after change | 72/72 | 72 | 0 | 11.71 ms | 16.48 ms |
| Repeat number before change | 72/72 | 72 | 0 | 9.80 ms | 17.07 ms |
| Repeat number after change | 72/72 | 72 | 0 | 10.18 ms | 13.20 ms |

A temporary probe timed the second chat POST through response text with mocked HTTP and fresh local PostgreSQL per run. Each conversation started with one additional GET. After two warm-up pairs, it varied the language of both turns independently, all nine pairs of observed statuses and both task orders. Repeating the number required the correct current number and status. The short question additionally required an accurate comparison. The baseline returned a clarification. Reversing build order reproduced the scores and call counts, with 13.00 ms median and 17.50 ms p95 for the new comparison. Live latency and physical devices remain untested.

### PagerDuty incident status

Ask **“Show my open PagerDuty incidents”** or **“Mere PagerDuty ke open incidents dikhao”** in personal web or Expo chat. `open` and `unresolved` include both triggered and acknowledged incidents. Use `triggered`, `acknowledged` or `resolved` for one state. Without a filter, the list still covers all three states.

Firecrawl confirmed that [PagerDuty List Incidents](https://docs.pagerduty.com/developer/api/reference/rest/incidents/list-incidents) accepts repeated `statuses[]` parameters. The existing [Corsair reader](../src/server/plugins/cloud-read.ts) applies the filter before the six-row limit, validates all six and shows up to five numbers and states. An empty reply covers only the connection’s default time window. [Grok Bot documents incident triggers](https://docs.grok.com/grok-bot/routine-triggers). Hedwigs checks on request. Watching for changes and paging past five matches remain open.

**27 December 2026 verification.** Three [chat regressions](../tests/assistant.integration.ts) failed before the handler forwarded and verified the filter. After the fix, 559 [parser](../src/lib/cloud-request.test.ts) and [provider](../src/server/plugins/cloud-read.test.ts) tests and 86 selected chat and key tests passed on synthetic data. The mock returned two open incidents behind six newer resolved ones. Both appeared in one read. Mixed actions made no request. Duplicate numbers and out-of-scope states invalidated the whole page.

In a separate paired probe, success meant showing **both** open incidents in one reply. Each pair used the same ten records, with zero to eight newer resolved incidents. Half the pairs placed both targets in the first five. After one warm-up per request type, 20 English and 20 Hinglish pairs alternated request order through the real chat POST, fresh conversations, local PostgreSQL and mocked HTTP.

| Request | Both found | Median | p95 | Mock GETs | Model calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recent incidents | 20/40 | 11.4 ms | 15.8 ms | 40 | 0 |
| Open incidents | 40/40 | 11.8 ms | 16.8 ms | 40 | 0 |

These timings include reading the response body. The fixture measures first-page visibility under controlled ordering. Live latency and cross-product performance remain unmeasured.

### Granola note titles

[Grok Bot’s use cases](https://docs.grok.com/grok-bot/use-cases) describe finding action items in Granola notes and drafting a Slack post. Hedwigs now covers the first step, finding recent meetings in a personal chat. Ask **“Show my Granola notes”** or **“Granola ke notes dikhao”** on web or Expo. No workspace, Telegram, WhatsApp or background access.

Firecrawl checked [key scopes](https://docs.granola.ai/help-center/sharing/integrations/granola-api) and [List Notes](https://docs.granola.ai/api-reference/list-notes). The first request makes one GET to `/v1/notes?page_size=5`. Results are newest first by creation time, limited to summarized notes visible to the key. Personal notes include direct shares and shared private folders. The key format cannot prove its permissions. Use [personal setup](local_development.md#personal-cloud-keys) with deletion disabled.

The adapter drops owner data, note IDs and cursors. Null titles show “Untitled note”. The shared label filter hides unsafe or unsupported punctuation. A deleted note, duplicate ID, oversized page or malformed continuation fails the read. A partial list never triggers another request. A pasted key on an explicit Granola request prompts rotation without echoing it or calling the reader. The original user message remains in chat history. Never paste keys into chat.

**Verification on 27 December.** 326 [parser](../src/lib/cloud-request.test.ts) and [adapter](../src/server/plugins/cloud-read.test.ts) tests passed across the readers. A fresh loopback database passed 47 focused [chat](../tests/assistant.integration.ts) and [encrypted key](../tests/cloud-keys.integration.ts) cases plus the timing probe. These include English web and Hinglish Expo, mixed actions, empty results, account revocation, denial outside personal chat and exclusion from later model context.

| Personal chat POST through final text | Correct five labels | Median | p95 | Mock GETs | Model calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Granola | 40/40 | 16.87 ms | 23.18 ms | 40 | 0 |
| Sentry | 40/40 | 17.33 ms | 28.61 ms | 40 | 0 |

The local probe used `readerFixture` with both accounts, routing each list through its real adapter with a synthetic key and mocked fetch. After one warm-up each, 40 paired rounds alternated English and Hinglish with balanced provider order and fresh conversations. Each checked the heading, five ordered labels, absence of private fixture fields and a single GET. This measures local chat routing and parsing. Live latency, key decryption time, device rendering and comparative Grok Bot performance remain unmeasured.

**Connection form.** After reviewing [component consistency](https://x.com/LimestoneHQ/status/2129625428126322803) and [visual hierarchy](https://x.com/Sujay__Raj/status/2136447337807429837) on X, we reused the existing card, keyboard flow and masked input. Chromium verified desktop and 320 px layouts, submission and clearing on reopen. The named Notebook import uses the installed MIT-licensed [Phosphor React 2.1.10](https://github.com/phosphor-icons/react/releases/tag/v2.1.10) with [tree shaking](https://github.com/phosphor-icons/react#usage). A minified Vite build of just `cloudMeta` and its icons with React external grew from 7,112 to 7,734 gzip bytes over `fd1db5f`. No new dependency.

#### Next five Granola titles · 28 December 2026

When five titles arrive with more results and a nonempty cursor, send **“Show the next 5 Granola notes”** or **“Agle 5 Granola notes dikhao”** as the next message in that personal chat within 15 minutes. The [chat handler](../src/server/agent/cloud-reader.ts) binds the offer to the user, chat, prior exchange and current connection. A different chat, intervening turn, key rotation, expiry or replay stops before the next GET. A failed read consumes the offer.

Firecrawl rechecked [List Notes](https://docs.granola.ai/api-reference/list-notes) and [Grok Bot’s meeting workflow](https://docs.grok.com/grok-bot/use-cases). The [reader](../src/server/plugins/cloud-read.ts) uses one bounded GET with `page_size=10` and compares a digest of the first five ordered IDs and titles. This avoids storing a provider cursor. If those rows changed or the response is inconsistent, start again. Only titles 6–10 can appear on page two. More results are marked partial. There is no automatic paging.

**Local evidence.** Seven new [chat cases](../tests/assistant.integration.ts) failed before the handler change. Afterward, 656 parser and adapter tests and 102 focused cloud chat and [encrypted key](../tests/cloud-keys.integration.ts) cases passed, plus a timing probe. Tests include web to Expo, a one-title final page, reordered notes, simultaneous attempts, privacy and rejection of mixed actions.

| Second chat message | Expected ordered titles | Correct | Median | p95 | Mock GETs | Model calls |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Repeat the original list | 1–5 | 40/40 | 12.02 ms | 27.04 ms | 40 | 0 |
| Ask for the next five | 6–10 | 40/40 | 13.96 ms | 29.24 ms | 40 | 0 |

The probe used fresh conversations, the same ten synthetic notes, `readerFixture`, the real Granola adapter and mocked fetch. After one warm-up per request type, 40 paired rounds balanced English, Hinglish and request order. Timing covers the second POST through final text. Live network, key decryption, device rendering and Grok Bot performance remain unmeasured.

#### Granola titles by local day

In personal web or Expo chat, ask **“Aaj ke Granola notes dikhao”** or **“Show my Granola notes from yesterday”**. The reply shows the local date, time zone and up to five titles of notes with generated summaries. The date refers to note creation. “Kal” alone asks for clarification without reading. Use **“Beete kal ke Granola notes dikhao”** for yesterday.

Firecrawl checked [Grok Bot’s day-end Granola example](https://docs.grok.com/grok-bot/use-cases) and the date-time fields in [List Notes](https://docs.granola.ai/api-reference/list-notes). The [handler](../src/server/agent/cloud-reader.ts) reuses [local reminder boundaries](../src/lib/reminder-recap.ts) in the chat’s time zone. Today runs from local midnight through the request instant. Yesterday ends just before today began.

The [Corsair reader](../src/server/plugins/cloud-read.ts) makes one GET with `page_size=8`. Granola does not specify boundary inclusivity, so `created_after` is one millisecond before the start and `created_before` is the exclusive end. The reader checks every `created_at`, discards boundary padding and rejects inconsistent pages. A mismatched or missing time range cannot fall back to recent titles. Partial results carry a warning. Dated results cannot start an unfiltered “next five” read.

**28 December 2026 verification.** Five new [chat regressions](../tests/assistant.integration.ts) failed before the handler change. Afterward, 698 parser, reader and local day unit tests passed, along with 107 focused chat and [encrypted key](../tests/cloud-keys.integration.ts) cases plus a timing probe. Coverage includes 23- and 25-hour days in New York, a Kolkata leap day, Expo device time, empty lists, missing timestamps and ambiguous requests.

| Local day requested | Correct date, zone and five ordered titles | Median | p95 | Mock GETs | Model calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Today | 40/40 | 24.71 ms | 45.74 ms | 40 | 0 |
| Yesterday | 40/40 | 26.23 ms | 43.56 ms | 40 | 0 |

The local probe timed each chat POST through final text using `readerFixture`, a fixed clock in Asia/Kolkata, ten synthetic notes, the real adapter and a mock that filtered by the supplied timestamps. After one warm-up per day, 40 pairs alternated English and Hinglish with balanced request order and fresh conversations. Live provider latency, device rendering and comparative Grok Bot performance remain unmeasured.

#### Continuing a dated Granola list

In a personal web or Expo chat, ask **“Aaj ke Granola notes dikhao”** or **“Show my Granola notes from yesterday”**. When the reply offers more, send **“Agle 5 Granola notes dikhao”** or **“Show the next 5 Granola notes”** as the next message within 15 minutes. The second page keeps the original date, time zone and cutoff even after midnight or a device change. Titles 6–10 appear at most once. Start again if verification fails.

Firecrawl rechecked [Granola List Notes](https://docs.granola.ai/api-reference/list-notes) and [Grok Bot’s daily meeting example](https://docs.grok.com/grok-bot/use-cases). The self-hosted Corsair [reader](../src/server/plugins/cloud-read.ts) requests up to 8 rows, then 13 on explicit follow-up, with identical creation filters. Each read allows for boundary padding and one extra match. After filtering, the first five ordered note IDs, full titles and creation timestamps must still match the digest for that window. The [handler](../src/server/agent/cloud-reader.ts) binds the original period, clock and time zone to the existing one-use offer. No provider cursor is saved. The offer is consumed before the second read, including on failure.

**28 December 2026 verification.** Four [adapter cases](../src/server/plugins/cloud-read.test.ts) and five [chat cases](../tests/assistant.integration.ts) failed before their respective changes. Afterward 780 parser, reader and local-day unit tests passed. A fresh loopback database passed 122 focused cases, including [encrypted key use](../tests/cloud-keys.integration.ts) and a timing probe. Tests cover leap day, daylight saving, web to Expo, edited receipts, changed filters, concurrent attempts, reordered notes and model history.

| Original request | Correct second page | Median | p95 | Max | Mock GETs per follow-up | Model calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Today | 40/40 | 16.61 ms | 26.93 ms | 128.48 ms | 1 | 0 |
| Yesterday | 40/40 | 17.39 ms | 26.20 ms | 83.98 ms | 1 | 0 |

Both groups used the same ten synthetic notes from 29 February 2028, fresh conversations, the real chat POST and reader, a mock binding and mocked HTTP. The first message arrived at 23:59 in Kolkata. Two minutes later, the second supplied New York time. Each mode had one excluded warm-up and 20 English and 20 Hinglish tasks with balanced order. The probe checked both GETs, date bounds, heading and ordered titles. Timing covers the second POST through response text only. The slowest samples remain unexplained. Live provider latency, device rendering and comparative assistant performance are unmeasured.

**Next test.** Check whether a requested title was added or removed beyond the verified first five. There is no snapshot guarantee for later rows. Summaries, action extraction, Slack drafts and automatic paging remain out of scope.

### Cloud reader recovery

On 27 December 2026 the seven personal cloud readers gained English and Hinglish guidance for failed requests. Web and Expo chat preserve the requested page and filter. Users can check the saved key after HTTP 401, check read access after 403, wait after 429 or try later after 503. A failed one-time Higgsfield recheck reminds the user to include the original UUID next time. None of these paths retry automatically, change permissions or store a new credential.

[Grok Bot’s connected apps guide](https://docs.grok.com/grok-bot/computer-and-apps) describes helping users reconnect when access ends. An HTTP status alone cannot establish expiry. Firecrawl verified the distinction between [authentication and refusal](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.5.2), [rate limits](https://www.rfc-editor.org/rfc/rfc6585.html#section-4) and [Retry-After](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3), with [Stripe](https://docs.stripe.com/api/errors) and [Cloudflare](https://developers.cloudflare.com/fundamentals/api/reference/limits/) examples.

Only an HTTP 429 or 503 can supply a delay. The reader rounds a positive delay of at most 24 hours up to whole minutes. Invalid, expired or longer hints give no countdown. Error bodies are discarded. The chat accepts only known failure codes and bounded waits after checking the connection again. Unexpected responses and changes of account keep the generic verification warning.

**Verification.** Before the fix, 20 provider and four chat regression cases failed. Afterward 317 parser, [reader](../src/server/plugins/cloud-read.test.ts) and [retry timing](../src/server/rate-limit.test.ts) tests passed. A fresh loopback database passed 44 focused checks including [web and Expo](../tests/assistant.integration.ts), [an encrypted Corsair binding](../tests/cloud-keys.integration.ts) and the timing probe. A later explicit request succeeded on that same binding after a simulated 429.

The probe timed the chat POST through response text in fresh conversations using mocked account lookup, the real readers and mocked HTTP responses. For each reader it rotated five response types over five English and five Hinglish rounds after one warm-up per response type. Success required the correct heading, arguments, item or recovery message, no private error fields and exactly one GET. The 429 case sent a 75-second wait, and the 503 case sent an invalid hint.

| HTTP response | Correct | Median | p95 | Max | Mock GETs | Model calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 200 | 70/70 | 14.04 ms | 27.11 ms | 35.44 ms | 70 | 0 |
| 401 | 70/70 | 13.86 ms | 24.52 ms | 156.94 ms | 70 | 0 |
| 403 | 70/70 | 13.81 ms | 21.78 ms | 22.88 ms | 70 | 0 |
| 429 | 70/70 | 14.35 ms | 25.98 ms | 31.27 ms | 70 | 0 |
| 503 | 70/70 | 15.45 ms | 21.67 ms | 56.54 ms | 70 | 0 |

The 401 outlier remains unexplained. Live network latency, device timing, provider-specific quota rules and comparable cross-assistant performance remain unmeasured.

### Higgsfield status recheck

On 27 December 2026 the existing self-hosted Corsair reader gained a one-time follow-up in personal web and Expo chat. Start with `Check Higgsfield status <UUID>`. When the job is `queued` or `in_progress`, ask “Recheck Higgsfield status” or “Higgsfield status dobara check karo” as the next message in that chat within 15 minutes. Later checks require the UUID again, including after a failed recheck. There is no automatic polling.

Firecrawl confirmed the [Higgsfield request status endpoint](https://docs.higgsfield.ai/docs/api-reference/requests/get-request-status) and its six states. Each check makes one GET for an existing request, verifies the response ID and omits media links. The original user message can still contain the UUID in the transcript and chat title. The assistant reply and follow-up cursor omit it, and the chat excludes these turns from model history.

The server checks the immediately preceding reply, reparses its original question and verifies a digest bound to the user, chat, question ID, job ID, reply text and current account revision. One atomic update claims the recheck before provider access. Permission checks still run before and after the read. A terminal result, intervening turn, edited job ID or reply, changed account, expired window or different conversation cannot authorize a status recheck. A direct completed result may now offer a separate [expiry question](#higgsfield-expiry-after-completion). Workspace, attachment and linked-channel restrictions are unchanged.

**Local evidence.** The first eight new chat cases failed before the handler was wired. Afterward, 263 [parser](../src/lib/cloud-request.test.ts) and [provider](../src/server/plugins/cloud-read.test.ts) tests passed. A fresh loopback database passed 38 focused checks including [web to Expo follow-ups, rejected reads and duplicate attempts during provider failure](../tests/assistant.integration.ts), [encrypted key handling](../tests/cloud-keys.integration.ts) and a timing probe.

Each mode started with an identical queued lookup in a fresh conversation. The probe timed only the second chat POST through response text, using a mocked account binding, the real reader and the same synthetic completed response. After one warm-up per mode, it alternated order across 50 English and 50 Hinglish pairs. Success required one GET for the correct UUID, only the completed status in the answer and no model call.

| Second message | Correct | Median | p95 | Max | Mock GETs | Model calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Repeat UUID | 100/100 | 19.06 ms | 28.29 ms | 35.09 ms | 100 | 0 |
| Short recheck | 100/100 | 22.83 ms | 32.81 ms | 47.74 ms | 100 | 0 |

An earlier 20-pair sample passed 40/40 with p95 of 34.48 ms for repeating the UUID and 61.66 ms for rechecking. The shorter command saves typing and adds database checks. Both local runs measured higher p95 for the recheck. Live latency, device timing and a matched comparison with other assistants remain unmeasured.

### Higgsfield status comparison

On 28 December 2026 the existing self-hosted Corsair reader gained a comparison in personal web and Expo chat. After a `queued` or `in_progress` reply, ask `Has my Higgsfield status changed?` or `Higgsfield ka status badla kya?` as the next message within 15 minutes. The original recheck commands also compare both observations. If the second status is still pending, the reply explains that another check needs the UUID.

Firecrawl confirmed the [Higgsfield GET and six states](https://docs.higgsfield.ai/docs/api-reference/requests/get-request-status). [Grok Bot app permissions](https://docs.grok.com/grok-bot/computer-and-apps), [Dots read-only access](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) informed the scope. The [chat handler](../src/server/agent/cloud-reader.ts) checks the prior reply against the existing account-bound receipt and consumes its one allowed attempt before the GET. Only the UUID goes to the status endpoint. Both the adapter and chat reject unknown states. The comparison never fetches media or requests generation.

**Local evidence.** Before the change four [parser cases](../src/lib/cloud-request.test.ts) and 15 [chat cases](../tests/assistant.integration.ts) failed. After the change 799 parser and reader checks passed. A fresh local database passed 132 selected chat and encrypted account checks plus a paired probe. Coverage includes web to Expo, all six states, a pending label changed after the original reply, account rotation, expiry, duplicate attempts and unexpected response text.

| Second turn | Correct current state | Explicit comparison | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Repeat the UUID | 48/48 | 0/48 | 48 | 10.91 ms | 17.49 ms |
| Ask whether the status changed | 48/48 | 48/48 | 48 | 12.62 ms | 15.91 ms |

The local probe timed the second chat POST through response text with the real reader, synthetic IDs, mocked account binding and fetch, and zero model calls. After two warm-ups per mode each pair used fresh conversations with the same initial and returned states. The sample crossed two pending states, six possible results, English and Hinglish, and both execution orders. Repeating the UUID requests the current state alone. The comparison saved retyping and had a higher median here.

**Limits.** Two observations cannot establish intermediate transitions or their timing. There is no background polling. Live latency, physical device timing and comparisons with other assistants remain unmeasured.

### Higgsfield completion questions

After a pending lookup in personal web or Expo chat, ask **“Is my Higgsfield request done yet?”** or **“Meri Higgsfield request complete hui kya?”** as the next message within 15 minutes. The [chat handler](../src/server/agent/cloud-reader.ts) uses the same one-time recheck tied to the original request, conversation and connected account. Only `completed` earns a yes. The reply distinguishes waiting in the queue from processing and explains `failed`, `canceled` and `nsfw` separately. It also compares the previous state. An unverifiable result gives no verdict.

On 28 December 2026 Firecrawl confirmed the [Higgsfield status GET and six values](https://docs.higgsfield.ai/docs/api-reference/requests/get-request-status). [Grok Bot app access](https://docs.grok.com/grok-bot/computer-and-apps), [Dots read permissions](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) informed the scope. The existing Corsair reader needs no new permission. The question must name the Higgsfield request. “Is it done yet?” alone cannot select a job.

**Local evidence.** Seven [parser](../src/lib/cloud-request.test.ts) and seven [chat](../tests/assistant.integration.ts) cases failed before the change. Afterward 978 focused unit and 176 selected integration checks passed. Coverage includes both languages, web to Expo, missing and spent follow-ups, mixed instructions, malformed statuses and keeping request IDs, provider errors and media links out of replies.

| Second message | Correct status and comparison | Direct completion answer | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Explicit status recheck | 48/48 | 0/48 | 48 | 21.54 ms | 35.47 ms |
| Completion question | 48/48 | 48/48 | 48 | 22.11 ms | 32.40 ms |

A temporary probe timed the second chat POST through response text, with fresh local PostgreSQL, synthetic IDs, the real adapter, mocked account access and fetch, and zero model calls. After two warm-up pairs it crossed both pending states, six results, two languages and both command orders in separate conversations. The explicit recheck only asks for a comparison. An earlier run alongside typecheck had p95 of 36.85 and 38.14 ms respectively. These runs establish no speed advantage. Live service latency, physical device timing and comparable assistant evaluations remain open. No automatic polling or media retrieval occurs.

### Higgsfield completion by request ID

In personal web or Expo chat, ask **“Is my Higgsfield request &lt;UUID&gt; done yet?”** or **“Meri Higgsfield request &lt;UUID&gt; complete hui kya?”** even after a follow-up expires. The existing Corsair reader checks that exact request once. Only `completed` gets a yes. Pending replies allow one [follow-up](#higgsfield-completion-questions) within 15 minutes for the newly supplied UUID. A malformed ID, URL or mixed instruction cannot trigger a read of the previous job. The original question contains the ID. The answer omits it and any media links.

On 29 December 2026 Firecrawl confirmed the [Higgsfield GET and six states](https://docs.higgsfield.ai/docs/api-reference/requests/get-request-status) and checked [Grok Bot app access](https://docs.grok.com/grok-bot/computer-and-apps), [Dots read-only tools](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups). No new permission, polling or generation is involved.

**Local evidence.** Five [parser cases](../src/lib/cloud-request.test.ts) and seven [chat cases](../tests/assistant.integration.ts) reproduced the gap before the fix. Afterward 1,124 focused unit and 208 selected integration checks passed, including switching jobs, rejecting malformed IDs and handling all six outcomes in both languages.

| First message with UUID | Correct status | Completion answer | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Status command | 120/120 | 0/120 | 120 | 12.74 ms | 17.86 ms |
| Completion question | 120/120 | 120/120 | 120 | 12.47 ms | 18.80 ms |

The status command only asks for the provider state. A temporary probe timed the chat POST through response text in fresh conversations on local PostgreSQL, with the real adapter, mocked account and fetch, and zero model calls. After two warm-up pairs, five rounds crossed six states, two languages and both orders, pairing identical synthetic IDs and responses. An initial two-round run also passed all 48 pairs with p95 of 21.54 and 27.55 ms respectively. The direct question adds an explanation with the same call count. Its p95 was higher in both runs. Live latency and physical device timing remain unmeasured.

### Higgsfield expiry windows

In personal web or Expo chat, ask **“Kya meri Higgsfield request &lt;UUID&gt; agle 2 ghante mein expire hogi?”** or **“Will my Higgsfield request &lt;UUID&gt; expire within 30 minutes?”** Use 1–999 whole minutes or hours. If a pending check or a completed status check offers a follow-up, you can omit the UUID once in the same chat. Ask as the next message within 15 minutes, for example **“Will my Higgsfield output links expire within 2 hours?”** That 15-minute limit governs permission to recheck. The requested window starts when Hedwigs answers.

On 30 December 2026 Firecrawl confirmed the [status response](https://docs.higgsfield.ai/docs/api-reference/requests/get-request-status) and [retention rules](https://docs.higgsfield.ai/docs/enterprise/data-retention). The [handler](../src/server/agent/cloud-reader.ts) compares the verified `expires_at` with the current instant. A future deadline exactly at the limit counts as yes. It shows the local time and UTC offset, reports elapsed deadlines separately and never estimates from a retention default. Pending requests and missing deadlines get no prediction. Invalid metadata fails verification.

The existing [self-hosted Corsair reader](../src/server/plugins/cloud-read.ts) makes one status GET. The window stays local. [Grok Bot app permissions](https://docs.grok.com/grok-bot/computer-and-apps), [Dots read-only access](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) informed this scope. Hedwigs never opens or displays an output URL, sends a notification or requests a new grant for this check. Telegram, WhatsApp and shared workspaces cannot make this personal read.

**Local verification.** Six [parser](../src/lib/cloud-request.test.ts) and four [chat](../tests/assistant.integration.ts) checks failed before implementation. Afterward 1,421 focused unit and 308 selected integration tests passed. Cases include the repeated hour in New York, a deadline 1 ms past the cutoff, a pending web request completed on Expo, a consumed follow-up, revoked access and model history exclusion.

| Question | Correct | Mock GETs | Model calls | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Within two hours on [0a988cf](https://github.com/Mayank-saraswal/jacksparrow/commit/0a988cf7e4b2817706d2b405a46f4fb698985032) | 0/96 | 0 | 0 | 9.80 ms | 15.52 ms |
| Within two hours after change | 96/96 | 96 | 0 | 13.91 ms | 27.21 ms |
| Exact expiry before change | 96/96 | 96 | 0 | 14.06 ms | 18.07 ms |
| Exact expiry after change | 96/96 | 96 | 0 | 13.98 ms | 20.90 ms |

A temporary paired probe timed the local chat POST through response text after two warm-up pairs. For each question it crossed two languages, Kolkata and New York, explicit UUID and one follow-up after completion, both question orders and six deadlines (missing, now, +1 ms, two hours ±1 ms and exactly two hours). Each follow-up used a separate initial status GET outside the measurement. Each run used fresh local PostgreSQL, synthetic conversations, a frozen clock and mock fetch. The baseline clarified every window question. Repeating in reverse build order reproduced all scores and call counts. Window questions took 14.80 ms median and 21.69 ms p95 after the change. Exact expiry took 14.08 ms median and 20.48 ms p95. These timings exclude provider network latency. A useful next test is an explicit local clock deadline such as “by 6 PM” with timezone and date ambiguity.

### Higgsfield expiry after completion

After a direct status or completion check by UUID, a `completed` reply without a deadline offers **“Mere Higgsfield output links kab expire honge?”** or **“When do my Higgsfield output links expire?”**. Ask once as the next message in the same personal web or Expo chat within 15 minutes. If the reply already showed the deadline, or the check itself was a follow-up, use the UUID again. A completed job never authorizes a status comparison, download or background poll.

On 29 December 2026 Firecrawl checked [Higgsfield's status GET](https://docs.higgsfield.ai/docs/api-reference/requests/get-request-status). The optional `expires_at` is when request data is deleted and output URLs stop working. The [handler](../src/server/agent/cloud-reader.ts) claims the existing single-use follow-up before calling the [Corsair reader](../src/server/plugins/cloud-read.ts). It checks the original job, reply, conversation and current connection. The fresh response must still match the UUID and say `completed`. Missing expiry is reported as unavailable. No link or UUID appears in the reply or follow-up token. The original user message still contains the ID. [Grok Bot app access](https://docs.grok.com/grok-bot/computer-and-apps), [Dots permissions](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) informed the scope.

**Local verification.** Six [parser](../src/lib/cloud-request.test.ts) and three [chat](../tests/assistant.integration.ts) checks failed before implementation. Afterward 1,305 focused unit and 268 selected integration tests passed. Coverage includes web to Expo, changed deadlines, account rotation, altered replies, expired windows, conflicting states, intervening turns, another chat, model history and simultaneous requests during provider failure.

| Expiry question after completion | Correct | Mock GETs | Mock model calls | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Omit UUID on [123337a](https://github.com/Mayank-saraswal/jacksparrow/commit/123337a844ddb3da099b845e77786e5b58d25d74) | 0/64 | 0 | 32 | 12.67 ms | 28.00 ms |
| Omit UUID after change | 64/64 | 64 | 0 | 14.39 ms | 21.19 ms |
| Repeat UUID before change | 64/64 | 64 | 0 | 12.86 ms | 15.86 ms |
| Repeat UUID after change | 64/64 | 64 | 0 | 12.25 ms | 19.26 ms |

A temporary probe measured only the second chat POST through response text. Each initial check used one GET. After two warm-up pairs it crossed English and Hinglish, Kolkata and Los Angeles, status and completion prompts, two expiry phrasings, future and missing dates, and both prompt orders. Each run used fresh local PostgreSQL, separate conversations, a synthetic account, the real reader and mocked HTTP. Correctness required one GET and the right local timestamp or an explicit unavailable result. Reversing build order reproduced 0/64 to 64/64 without the ID. Follow-up p95 was 20.68 ms against 17.79 ms with the ID repeated. The extra checks cost some local time. Live latency, physical devices and actual link availability remain unverified.

### Higgsfield expiry warnings

Ask **“Meri Higgsfield request &lt;UUID&gt; complete hui kya?”** or **“Check Higgsfield status &lt;UUID&gt;”** in personal web or Expo chat. For a completed job, the reply now includes the local deadline if it has passed or falls within the next 24 hours. This also works on the single follow-up after a pending check. For later dates [ask about expiry directly](#higgsfield-request-expiry).

On 29 December 2026 Firecrawl confirmed that [Higgsfield](https://docs.higgsfield.ai/docs/api-reference/requests/get-request-status) reports an optional `expires_at` for request data and output URLs after a job finishes. The 24-hour window is a Hedwigs choice measured in elapsed time. The [Corsair reader](../src/server/plugins/cloud-read.ts) verifies the request ID, discards links and diagnostics and keeps the status when an optional timestamp is absent or invalid. The [chat handler](../src/server/agent/cloud-reader.ts) validates the warning again, including the completed state. Following [Grok Bot permissions](https://docs.grok.com/grok-bot/computer-and-apps), [Dots](https://openai.com/index/introducing-dots/) and [OpenBot follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups), the warning uses only the authorized foreground read. No polling, scheduled notifications or link checks.

**Local verification.** A [reader test](../src/server/plugins/cloud-read.test.ts) and a [chat test](../tests/assistant.integration.ts) failed before the fix. Then 1,226 focused unit and 238 selected integration checks passed, including the exact cutoff and one millisecond beyond it, offsets, malformed replies, access revocation, Expo handoff and replay.

| Version | Correct status and warning decision | Required notices shown | False notices | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [10bc6ef](https://github.com/Mayank-saraswal/jacksparrow/commit/10bc6efaee4bb4ff0345a7d4f290fb2879506218) | 64/80 | 0/16 | 0/64 | 80 | 13.36 ms | 21.89 ms |
| With warning | 80/80 | 16/16 | 0/64 | 80 | 15.85 ms | 24.17 ms |

A temporary probe timed chat POST through response text after two warm-ups per version. It paired status and completion prompts in English and Hinglish across Kolkata and Los Angeles. Five completed cases used deadlines three hours ahead, two hours past, 48 hours ahead, null and malformed. The other five states included misleading dates. Both runs used fresh local PostgreSQL databases, synthetic accounts, the real reader, mocked HTTP and zero model calls. Both verified all 80 states. Local p95 rose by 2.28 ms in this sample. Live latency, actual link availability and physical devices remain unverified.

### Higgsfield request expiry

In personal web or Expo chat ask **“Meri Higgsfield request &lt;UUID&gt; kab expire hogi?”** or **“When does my Higgsfield request &lt;UUID&gt; expire?”**. After a pending status check or a [completed check offering expiry](#higgsfield-expiry-after-completion), you can omit the UUID once in the next message within 15 minutes. The answer uses the current device’s time zone and shows the GMT offset. It distinguishes a past deadline from a future one and says when no time is available.

On 29 December 2026 Firecrawl checked [Higgsfield’s request status reference](https://docs.higgsfield.ai/docs/api-reference/requests/get-request-status). Its optional `expires_at` marks deletion of request data and expiry of output URLs once a job finishes. The existing [Corsair reader](../src/server/plugins/cloud-read.ts) checks the returned UUID, ignores premature timestamps on queued or processing jobs and normalizes a dated response with an explicit offset to UTC. The [chat handler](../src/server/agent/cloud-reader.ts) checks the response shape again. For ordinary status and completion replies see [expiry warnings](#higgsfield-expiry-warnings). The same personal connection and single-use follow-up rules apply, informed by [Grok Bot](https://docs.grok.com/grok-bot/computer-and-apps), [Dots](https://openai.com/index/introducing-dots/) and [OpenBot](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups).

**Local verification.** Seven unit and four integration cases failed before implementation. Afterward 1,225 [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) checks and 236 selected [chat](../tests/assistant.integration.ts) and [connection](../tests/cloud-keys.integration.ts) checks passed. These cover omitted or null expiry, malformed dates, wrong IDs, private fields, personal scope, revocation, repeated local times across daylight saving, web to Expo handoff and replay.

| Request | Correct expiry answers | Verified states | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Expiry question on [d4c4228](https://github.com/Mayank-saraswal/jacksparrow/commit/d4c4228900700e84a0f78afd2682f1a0953b880e) | 0/48 | 0/48 | 0 | 10.60 ms | 20.16 ms |
| Status command on updated build | 0/48 | 48/48 | 48 | 17.02 ms | 28.19 ms |
| Expiry question on updated build | 48/48 | 48/48 | 48 | 16.62 ms | 29.30 ms |

The original expiry questions returned clarifications. A temporary probe paired direct status and expiry turns in both orders with fresh conversations, local PostgreSQL, the real reader, synthetic accounts, mocked HTTP and zero model calls. After two warm-up pairs, each run crossed English and Hinglish, Kolkata and Los Angeles, and six cases. Completed jobs had future, past or null deadlines. A queued job carried a premature date, an in-progress job had no date, and a failed job had an offset timestamp. The probe checked the reported state plus the localized deadline or an explicit unavailable answer. Timing covered chat POST through response text. No media URL was opened. Actual deletion, output availability, live latency and physical device behavior remain unverified.

### Neon projects by Postgres version in one region

In personal web or Expo chat, ask **“Singapore mein har Postgres version par kitne Neon projects hain?”** or **“Count my Neon projects in Singapore by PostgreSQL version”**. The reply shows the selected region, how many projects matched and the nonzero counts by major version. It omits names, IDs and other regions. An unsupported location prompts for one supported region. Combining a location with a name search remains unsupported.

On 30 December 2026 Firecrawl verified [List projects](https://neon.com/docs/reference/api/projects/list-projects), [region codes](https://neon.com/docs/introduction/regions), [pagination](https://neon.com/docs/reference/api/key-concepts#pagination) and the [Neon v2 schema](https://neon.com/api_spec/release/v2.json). The existing [Corsair reader](../src/server/plugins/cloud-read.ts) checks every row in up to two pages of 25 for the configured organization. It tallies `pg_version` only where `region_id` matches. A full final page limits the answer to the projects checked. Zero matches then means none seen so far. The [chat handler](../src/server/agent/cloud-reader.ts) verifies the region, coverage and sum before displaying a breakdown. An organization-wide report or a single-version result cannot substitute for it.

Nine unit and four integration checks failed before implementation. Afterward, 1,406 focused [parser](../src/lib/cloud-request.test.ts) and [provider](../src/server/plugins/cloud-read.test.ts) tests and 304 selected [chat](../tests/assistant.integration.ts) and [encrypted connection](../tests/cloud-keys.integration.ts) tests passed. They cover the first match on page two, malformed rows, revoked access, model history exclusion and refusals in workspaces, Telegram and WhatsApp.

| Regional distribution | Correct | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: |
| Six questions on [9f69760](https://github.com/Mayank-saraswal/jacksparrow/commit/9f69760376b807aed2d1b9c3e83df2d86ed3c779) | 96/96 | 936 | 75.83 / 71.67 ms | 98.39 / 88.62 ms |
| One breakdown on 9f69760 | 0/96 | 0 | 9.27 / 9.11 ms | 14.74 / 11.85 ms |
| Six questions after change | 96/96 | 936 | 76.93 / 79.31 ms | 126.86 / 110.90 ms |
| One breakdown after change | 96/96 | 156 | 12.23 / 12.87 ms | 21.15 / 20.32 ms |

A temporary probe timed chat POSTs through reply text, including six sequential turns for the individual counts from 14 to 19. Version 19 was synthetic and its regional availability is outside this check. After two warm-up pairs, each run crossed eight organization sizes (0, 7, 24, 25, 26, 49, 50 and 67), English and Hinglish, both task orders and three distributions of Singapore projects (mixed, only after 25, only after 50). The probe checked exact replies, GET targets and counts with a fresh local PostgreSQL database per run, fresh chats, the real reader, mocked HTTP and zero model calls. Each successful run included 72 exact totals and 24 correctly limited answers. The original breakdown returned only a clarification. Times show two runs with version order reversed. Counts and correctness were identical across repeats.

The six-question p95 rose in the first comparison. Separate six-question runs also varied (87–155 ms before, 93–169 ms after). Two additional runs alternated the same task between versions on the same filesystem with separate local databases and then reversed the order. All 192 pairs passed with equal provider calls. Median time was 75.89 ms before and 75.07 ms after. The p95 moved from 95.47 to 103.14 ms in one run and from 91.20 to 90.22 ms in the other, or 93.39 to 97.29 ms pooled. The tail increase needs monitoring. Live latency, device timing and counts beyond 50 remain unmeasured.

### Neon version count in a region

Ask **“Singapore mein mere kitne Neon projects Postgres 16 par hain?”** or **“How many of my Neon projects in Singapore use PostgreSQL 16?”** in personal web or Expo chat. A project must match both filters. For example, if Singapore runs only 17 and Oregon runs only 16, the answer for 16 in Singapore is zero after a complete read.

On 29 December 2026 Firecrawl checked [List projects](https://api-docs.neon.tech/reference/listprojects), the [Neon v2 schema](https://neon.com/api_spec/release/v2.json), [regions](https://neon.com/docs/introduction/regions) and [pagination](https://neon.com/docs/reference/api/key-concepts#pagination). The existing self-hosted Corsair [reader](../src/server/plugins/cloud-read.ts) checks the configured organization, distinct project IDs, `region_id` and integer `pg_version` across up to two pages of 25. Both filters apply locally to each verified row. Every row counts toward coverage. A full last page yields a lower bound or a statement that no match appeared among the projects checked. A [reply](../src/server/agent/cloud-reader.ts) must match both requested filters and omits project names, IDs and unrelated regions and versions.

**Local verification.** Nine unit and six integration cases failed before implementation. Afterward 1,351 focused [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) tests and 283 selected [chat](../tests/assistant.integration.ts) and [encrypted connection](../tests/cloud-keys.integration.ts) tests passed. Cases include disjoint matches, a first match on page two, single-filter results for a combined question, malformed rows, revoked access, linked channels, workspaces and later model history. Permission references include [Grok Bot](https://docs.grok.com/grok-bot/computer-and-apps), [Dots](https://openai.com/index/introducing-dots/) and [OpenBot](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups).

| Personal chat question | Correct | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: |
| PostgreSQL 16 on `8acff7f` | 144/144 | 234 | 20.92 / 21.74 ms | 31.40 / 36.97 ms |
| PostgreSQL 16 after | 144/144 | 234 | 19.87 / 17.37 ms | 36.26 / 25.59 ms |
| Singapore on `8acff7f` | 144/144 | 234 | 21.29 / 22.43 ms | 33.33 / 41.52 ms |
| Singapore after | 144/144 | 234 | 20.04 / 17.42 ms | 29.84 / 24.94 ms |
| Both on `8acff7f` (clarification) | 0/144 | 0 | 15.10 / 16.73 ms | 24.41 / 28.09 ms |
| Both after | 144/144 | 234 | 20.45 / 17.69 ms | 32.18 / 25.37 ms |

A temporary probe timed each chat POST through the reply with a fresh local test database per run, synthetic projects, mocked Neon and zero model calls. The first pair ran baseline then change, the second in reverse order. Times show the two runs in that order. Success and read counts were identical across repeats. After two warm-up triplets, each mode covered eight organization sizes (0, 7, 24, 25, 26, 49, 50, 67), two languages, three prompt rotations and three match patterns (every third project starting at the first, only after 25 or only after 50). The other rows matched just one filter. Scoring checked the full answer, request count and GET targets.

Each combined run after the change gave 108 exact answers and 36 limited to the first 50. Answering required more work than clarifying. Version-only p95 rose in the first pair and fell in the second. Local timings do not predict live latency. The reader still stops after two pages, and mixed regions or multiple versions need separate questions.

### Neon project count for one Postgres version

Ask **“Mere kitne Neon projects Postgres 16 par hain?”** or **“How many of my Neon projects use PostgreSQL 16?”** in personal web or Expo chat. The reply shows just the requested major version and count. The [parser](../src/lib/cloud-request.ts) accepts majors 14–19 and asks for clarification on minor versions, multiple versions, ambiguous regions or actions. Workspaces and linked chats cannot read the personal account.

On 29 December 2026 Firecrawl checked [List projects](https://api-docs.neon.tech/reference/listprojects), [pagination](https://neon.com/docs/reference/api/key-concepts#pagination) and the [Neon v2 schema](https://neon.com/api_spec/release/v2.json). The existing [Corsair reader](../src/server/plugins/cloud-read.ts) checks each project's organization, ID, region and integer `pg_version` on [up to two pages](#neon-counts-across-two-pages). The [chat handler](../src/server/agent/cloud-reader.ts) verifies the requested major, matches and coverage before replying. A complete read can establish zero. With incomplete coverage it reports a lower bound or says no match appeared among the first 25 or 50 projects. The permission model draws on [Grok Bot](https://docs.grok.com/grok-bot/computer-and-apps), [Dots](https://openai.com/index/introducing-dots/) and [OpenBot's personal scope](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups).

**Local verification.** Nine unit and five integration cases failed before implementation. After fixing an extra field in the regional response, 1,298 focused [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) tests and 256 selected [chat](../tests/assistant.integration.ts) and [account](../tests/cloud-keys.integration.ts) tests passed. They cover a match only on page two, missing versions, mismatched results, revoked access and model history.

| Chat task | Correct | Mock GETs | Replies mentioning PostgreSQL 17 | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| PostgreSQL 16 count on [b0ca696](https://github.com/Mayank-saraswal/jacksparrow/commit/b0ca696f5dc9a8615f160d500b0edc4bc3b7d75a) | 0/64 | 0 | 0 | 9.76 ms | 15.02 ms |
| PostgreSQL 16 count after change | 64/64 | 104 | 0 | 14.19 ms | 20.16 ms |
| Full breakdown before change | 64/64 | 104 | 56 | 13.78 ms | 17.91 ms |
| Full breakdown after change | 64/64 | 104 | 56 | 14.54 ms | 19.83 ms |

A temporary probe timed chat POST through response text with the real reader, mocked HTTP, fresh local PostgreSQL, a new conversation per turn and zero model calls. After two warm-up pairs, both prompt orders and both languages covered 0, 7, 24, 25, 26, 49, 50 and 67 projects. Every third project used version 16 starting at the first, or only projects beyond the read limit used it. The original direct questions elicited clarifications. Reversing build order reproduced 64/64 direct answers with 104 GETs, 14.24 ms median and 21.18 ms p95. Breakdown p95 was 21.07 ms after and 21.58 ms before in the repeat. Exact totals beyond the limit, live latency and physical devices remain unverified.

### Neon project count for one region

In personal web or Expo chat ask **“Singapore mein mere kitne Neon projects hain?”** or **“Count my Neon projects in aws-ap-southeast-1”**. The answer identifies the selected region and reports its count. Names, IDs and other regions stay out of the reply. The [parser](../src/lib/cloud-request.ts) accepts the eight documented AWS locations and their region codes. Use the exact code for a deprecated Azure region. A location cannot be combined with a project search, another region or an action.

On 29 December 2026 Firecrawl checked [Neon regions](https://neon.com/docs/introduction/regions), [List projects](https://api-docs.neon.tech/reference/listprojects) and [pagination](https://neon.com/docs/reference/api/key-concepts#pagination). The existing [Corsair reader](../src/server/plugins/cloud-read.ts) checks the configured organization and compares each verified project’s region locally. It reads [up to two pages](#neon-counts-across-two-pages). The [chat handler](../src/server/agent/cloud-reader.ts) checks the region, count and pagination evidence again. A complete result can establish zero. With incomplete coverage, a positive count is a lower bound and no match means only that none appeared among the first 25 or 50 projects. The personal read follows [Grok Bot app permissions](https://docs.grok.com/grok-bot/computer-and-apps), [Dots](https://openai.com/index/introducing-dots/) and [OpenBot follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups).

**Local verification.** Ten unit and four integration cases failed before implementation. Afterward 1,264 focused [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) checks and 246 selected [chat](../tests/assistant.integration.ts) and [connection](../tests/cloud-keys.integration.ts) checks passed. Cases included matches only on page two, no matching region in a partial read, mixed filters, wrong organization, mismatched region, revoked access, linked chats, Expo and model history.

| Personal chat task | Correct | Mock GETs | Replies showing another region | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Singapore count on [d6446ca](https://github.com/Mayank-saraswal/jacksparrow/commit/d6446ca45e39e3fc2fea64dae8a0f07cba147ffa) | 0/64 | 0 | 0 | 12.98 ms | 19.41 ms |
| Singapore count after change | 64/64 | 104 | 0 | 17.25 ms | 26.70 ms |
| Regional breakdown before change | 64/64 | 104 | 56 | 18.03 ms | 29.95 ms |
| Regional breakdown after change | 64/64 | 104 | 56 | 17.46 ms | 36.09 ms |

A temporary probe paired both prompts in alternating order after two warm-up pairs. English and Hinglish requests covered 0, 7, 24, 25, 26, 49, 50 and 67 projects. Singapore matches were interspersed or appeared only beyond the 50-project limit. The original Singapore requests returned clarifications. Both versions used fresh local PostgreSQL, a fresh conversation per turn, synthetic accounts, mocked HTTP, the real reader and zero model calls. Timing covered chat POST through response text. The breakdown’s p95 rose by about 6 ms in this sample. A repeat in reverse version order measured 36.48 ms after and 37.34 ms before, so the difference did not repeat consistently. The second Singapore run again passed 64/64 with 104 GETs, 19.43 ms median and 31.17 ms p95. Live latency, accounts and physical devices remain unverified.

### Neon counts across two pages

In personal web or Expo chat, ask **“Mere kitne Neon projects hain?”** or **“Count my Neon projects matching "Orchid API" by Postgres version”**. Totals and breakdowns by region or PostgreSQL version now check up to 50 projects in the connected organization, with or without a name or ID filter. The change only affects counts. Lists keep their separate five-item pages.

On 29 December 2026 Firecrawl checked [List projects](https://api-docs.neon.tech/reference/listprojects) and [Neon pagination](https://neon.com/docs/reference/api/key-concepts#pagination). Neon can send a cursor even at the end. After 25 verified rows with a cursor, the [Corsair reader](../src/server/plugins/cloud-read.ts) makes one more GET to the same endpoint with the same organization, search and six-second deadline. It checks both pages for duplicate IDs, unavailable records and scope mismatches. An empty second page must repeat the cursor. A nonempty one must advance it. Failed verification withholds the count. The [chat handler](../src/server/agent/cloud-reader.ts) accepts an exact 25 only with evidence of a second page. The personal read boundary follows [Grok Bot](https://docs.grok.com/grok-bot/computer-and-apps), [Dots](https://openai.com/index/introducing-dots/) and [OpenBot](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups).

| Visible projects matching the request | Reply |
| --- | --- |
| 0–24 | Exact total in one read |
| 25–49 with valid pagination | Exact total in two reads |
| 50 or more | “At least 50” or “Kam se kam 50”. Breakdowns cover the first 50. |
| Full first page without a cursor | Lower bound of 25 |

**Local verification.** Eight unit and two integration cases reproduced the gap on `f72f8ce`. Then 1,185 focused unit checks including [reader tests](../src/server/plugins/cloud-read.test.ts) and 221 selected [chat](../tests/assistant.integration.ts) and [encrypted account](../tests/cloud-keys.integration.ts) checks passed. Coverage includes a 429 on the second request, cursor encoding, invalid continuation metadata, duplicate projects, revoked permissions and mixed requests.

| Chat POST sample | Exact answers | Correct lower bounds | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| One page | 36/108 | 72/108 | 108 | 19.74 ms | 29.88 ms |
| Up to two pages | 84/108 | 24/108 | 180 | 21.10 ms | 32.40 ms |

A temporary probe ran the same cases before and after the change on separate fresh loopback databases. After six warm-ups per run, it crossed nine sizes (0, 12, 24, 25, 26, 36, 49, 50, 67), both languages and all six count modes. Each request started a fresh conversation using the real reader, a mocked binding and mocked HTTP. The probe checked the full reply and requested URLs. Both runs made zero model calls. Timings include the response body and exclude live network and device latency.

**Limits.** The two reads do not share a database snapshot. Concurrent changes can shift results without producing a duplicate. Each response is capped at 128 KiB. Exact counts above 49 and live performance remain open. The earlier one-page measurements below describe the implementation at the time of each test.

### Matching Neon projects by Postgres version

Ask **Count my Neon projects matching “Orchid API” by Postgres version** or **Mere Neon projects mein “Orchid API” ka Postgres version wise count batao** in personal web or Expo chat. The existing Corsair reader returns the matching total and counts by major version. Use a non-sensitive name or ID fragment. The question stays in the transcript and Neon receives the filter in the GET URL. Replies omit the filter, project names, IDs and regions.

On 29 December 2026 Firecrawl verified [Neon organization scope, partial matches and incomplete results](https://api-docs.neon.tech/reference/listprojects), [integer versions 14–19](https://neon.com/api_spec/release/v2.json) and [pagination](https://neon.com/docs/reference/api/key-concepts#pagination). The [reader](../src/server/plugins/cloud-read.ts) checks the organization, unique IDs, filter and version for every row. The [chat handler](../src/server/agent/cloud-reader.ts) verifies the filter digest and total even for zero matches. The [two-page limit](#neon-counts-across-two-pages) applies to matches. The feature uses the same personal read permission reviewed against [Grok Bot](https://docs.grok.com/grok-bot/computer-and-apps), [Dots](https://openai.com/index/introducing-dots/) and [OpenBot](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups). It cannot list names through a follow-up or upgrade a project.

**Local verification.** Ten unit and five integration cases reproduced the gap before implementation. Afterward 1,140 focused [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) checks and 211 selected [chat](../tests/assistant.integration.ts) and [encrypted account](../tests/cloud-keys.integration.ts) checks passed. Coverage includes a mismatched 25th row, duplicate or unavailable projects, permission changes, mixed instructions and exclusion from model history.

| Recover the exact distribution for a name fragment | Complete | Mock GETs | Names shown | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Tally matching names from the version list and next five if offered | 84/120 | 204 | 888 | 73.02 ms | 400.36 ms |
| Ask for matching counts by version | 120/120 | 120 | 0 | 36.24 ms | 337.88 ms |

A temporary probe timed chat POST through response text in fresh conversations on local PostgreSQL, with the real reader, mocked account and fetch, and zero model calls. After two warm-up pairs, three rounds crossed 0, 1, 2, 3, 4, 6, 7, 8, 11 and 24 name matches, two languages and both orders. Each pair shared three unrelated projects before the matches and a matching project outside the organization. The list stopped after ten rows. The last three sizes therefore lacked some matches. The initial 40 pairs yielded 28 and 40 complete tasks respectively, with p95 of 143.05 and 169.26 ms. The latency ranking varied. Live latency and physical device timing remain open.

### Neon project counts by Postgres version

Ask **“Har Postgres version par kitne Neon projects hain?”** or **“Count my Neon projects by Postgres version”** in personal web or Expo chat. The existing [Corsair reader](../src/server/plugins/cloud-read.ts) groups visible projects in the saved organization by major version. The reply gives a total and the most common versions first. It omits project names, IDs and regions. No upgrade or follow-up read runs.

Firecrawl checked the [organization filter and incomplete results](https://api-docs.neon.tech/reference/listprojects), [project examples](https://neon.com/docs/manage/projects/) and [pagination](https://neon.com/docs/reference/api/key-concepts#pagination). Neon can return a cursor on the last page. One GET establishes an exact count for 0–24 projects. A full page with a cursor triggers [one more read](#neon-counts-across-two-pages). The [v2 schema](https://neon.com/api_spec/release/v2.json) specifies integer versions 14–19. A missing version, duplicate ID, wrong organization or unavailable project invalidates the read. The [chat handler](../src/server/agent/cloud-reader.ts) checks the version labels and sum before displaying counts.

**28 December 2026 verification.** Ten unit checks and three integration cases failed before implementation. Afterward, 1,057 [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) checks and 191 selected [chat](../tests/assistant.integration.ts) and [encrypted account](../tests/cloud-keys.integration.ts) cases passed. These cover zero, 24 and 25 projects, invalid responses, unsupported filters, workspace and linked-chat exclusions, and model history.

| Recover the exact distribution by major version | Complete | Names shown | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Tally the project list and next five when offered | 28/40 | 248 | 64 | 23.8 ms | 27.1 ms |
| Request counts by version | 40/40 | 0 | 40 | 13.0 ms | 16.1 ms |

After two warm-up pairs, a local probe crossed 0, 1, 3, 5, 6, 7, 10, 11, 18 and 24 projects with both languages and both request orders. Each task used a fresh conversation, local PostgreSQL, identical synthetic records, mocked HTTP and zero model calls. Timings sum chat POST through response text. The list stopped at ten, leaving three sizes incomplete. Live latency and comparable evaluations against other assistants remain open.

### Neon Postgres versions

In personal web or Expo chat, ask **“Mere Neon projects ke Postgres versions batao”** or **“Show my Neon projects with Postgres versions”**. Each row shows the project, region and PostgreSQL major version. When offered, use **“Agle 5 Neon projects dikhao”** as the next message within 15 minutes, even after switching devices. This covers up to ten projects. Name filters, patch versions and upgrades are outside this read.

Firecrawl checked Neon’s [list endpoint](https://api-docs.neon.tech/reference/listprojects), [organization scope](https://neon.com/docs/manage/orgs-api) and [project examples](https://neon.com/docs/manage/projects/). The [v2 schema](https://neon.com/api_spec/release/v2.json) defines `ProjectListItem.pg_version` as an integer from 14 through 19. The existing [Corsair reader](../src/server/plugins/cloud-read.ts) checks every row, including the undisplayed sixth project. The [chat handler](../src/server/agent/cloud-reader.ts) keeps the version request bound to the original reply. A changed version anywhere in the first six invalidates page two.

**28 December 2026 verification.** Before implementation, 16 unit and three integration checks failed. Afterward, 1,039 [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) checks and 187 selected [chat](../tests/assistant.integration.ts) and [encrypted account](../tests/cloud-keys.integration.ts) cases passed. Cases include missing or duplicate IDs, malformed versions, edited questions, replay and non-personal chats.

| Local chat task | Correct lists | Correct major versions displayed | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Names and regions | 40/40 | 0 requested | 60 | 37.0 ms | 68.7 ms |
| Names, regions and versions | 40/40 | 220/220 | 60 | 32.8 ms | 59.6 ms |

After two warm-up pairs, a local probe crossed 1–10 projects with both languages and both request orders. It compared every displayed line with its fixture and summed chat POST through response text across one or two pages per conversation. Each arm used fresh conversations on local PostgreSQL, identical mock HTTP records and zero model calls. The extra field cost no additional reads. Timing variation cannot establish a speed advantage. Live Neon latency and comparisons with other assistants remain unmeasured.

### Neon project count

Ask **“How many Neon projects do I have?”** or **“Mere kitne Neon projects hain?”** in personal web or Expo chat. The existing self-hosted Corsair reader checks the connected organization. The reply gives just the visible total, including zero. A lower bound means the [reader reached its limit](#neon-counts-across-two-pages). The count cannot start a list continuation.

Firecrawl verified the [organization filter and partial responses](https://api-docs.neon.tech/reference/listprojects) and [Neon pagination rule](https://neon.com/docs/reference/api/key-concepts#pagination). A cursor can be present on the final page. The [reader](../src/server/plugins/cloud-read.ts) checks up to two pages of 25. Neon still sends project records. Only the count and coverage information leave the adapter on success. Missing or duplicate IDs, a different organization or unavailable projects invalidate the count. Requests with extra actions or unsupported filters never start a read. [Grok Bot](https://docs.grok.com/grok-bot/computer-and-apps), [Dots](https://openai.com/index/introducing-dots/) and [OpenBot](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) informed the personal permission boundary.

**28 December 2026 verification.** Before implementation, 12 focused unit checks and five integration cases failed. Then 862 [parser](../src/lib/cloud-request.test.ts) and [adapter](../src/server/plugins/cloud-read.test.ts) checks and 144 selected [chat](../tests/assistant.integration.ts) and [encrypted account](../tests/cloud-keys.integration.ts) cases passed. Coverage includes account revocation, workspace and linked-chat exclusions, rejection of regional and named results and model history exclusion.

| Read the visible total or lower bound | Correct | Region labels shown | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Ask for a regional breakdown | 40/40 | 96 | 40 | 15.3 ms | 49.7 ms |
| Ask for the total alone | 40/40 | 0 | 40 | 15.7 ms | 24.5 ms |

The local probe timed the chat POST through response text using fresh PostgreSQL, the real reader, mocked account and fetch, and no model calls. After two warm-up pairs, each size (0, 1, 2, 5, 6, 10, 19, 24, 25 and 36) ran in both languages and both command orders. Neither command printed names. Latency varied across runs. The 128 KiB response limit still applies. Live performance and cross-assistant comparisons remain unmeasured.

### Counting matching Neon projects

In personal web or Expo chat, ask **“Count my Neon projects matching "Orchid API"”** or **“Mere kitne Neon projects "Orchid API" se match karte hain?”**. The existing self-hosted Corsair reader returns a count without listing project names, IDs or regions. The [quoted search rules](#neon-project-search) apply. Use a non-sensitive label or ID fragment. The original question remains in the chat and Neon receives the filter in the GET query.

On 28 December 2026 Firecrawl confirmed [partial name or ID matching and incomplete responses](https://api-docs.neon.tech/reference/listprojects) and [Neon pagination](https://neon.com/docs/reference/api/key-concepts#pagination). A final page may still have a cursor. The [reader](../src/server/plugins/cloud-read.ts) checks [up to 50 matches](#neon-counts-across-two-pages) in the saved organization. A shorter complete page gives the exact visible count, including zero. Unavailable projects, duplicate IDs, an unexpected organization or an unrelated row invalidate the count.

The [chat handler](../src/server/agent/cloud-reader.ts) checks a digest of the requested filter. An unfiltered total, a different search, a regional breakdown or a list cannot answer this question. No list continuation, extra permission or background read is granted. Product references include [Grok Bot connected apps](https://docs.grok.com/grok-bot/computer-and-apps), [Dots permissions](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups).

**Local verification.** Initially 11 unit and four integration cases failed. The final [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) suites passed 890 checks, including the last-row mismatch in the shared invalid-response cases. All 153 selected [chat](../tests/assistant.integration.ts) and [encrypted account](../tests/cloud-keys.integration.ts) cases passed. Tests cover revocation, linked chats, workspaces, suppression from model history and 24 matches followed by one unrelated record.

| Request | Correct | Median | p95 | Mock GETs | Model calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| All visible projects | 40/40 | 13.41 ms | 19.41 ms | 40 | 0 |
| Matching projects | 40/40 | 13.68 ms | 19.16 ms | 40 | 0 |

A temporary local probe timed the chat POST through response text with fresh PostgreSQL, synthetic accounts, the real reader and mocked fetch. After two warm-up pairs, both languages and both command orders covered 0, 1, 2, 5, 6, 10, 19, 24, 25 and 36 matches plus three unrelated projects per organization. Each answer and scoped GET had to match exactly. Live service latency, physical devices and comparative assistant performance remain unmeasured.

### Matching Neon projects by region

In personal web or Expo chat, ask **Count my Neon projects matching “Orchid API” by region** or **Mere Neon projects mein “Orchid API” ka region wise count batao**. Use a non-sensitive name or ID fragment. Neon receives the search in the URL and the question remains in the transcript. The reply shows only the matching total and regional counts. It grants no list continuation.

Firecrawl verified [Neon search](https://api-docs.neon.tech/reference/listprojects), [organization scope](https://neon.com/docs/manage/orgs-api), [region codes](https://neon.com/docs/introduction/regions) and [pagination](https://neon.com/docs/reference/api/key-concepts#pagination). The existing [Corsair reader](../src/server/plugins/cloud-read.ts) checks each project against the selected organization and filter. The [chat handler](../src/server/agent/cloud-reader.ts) checks that the counts sum to the total and match the original search, even for zero results. Two full pages give counts for the [first 50 matches](#neon-counts-across-two-pages). A cursor alone cannot prove another result exists. Permission scope follows the same personal boundaries reviewed against [Grok Bot](https://docs.grok.com/grok-bot/computer-and-apps), [Dots](https://openai.com/index/introducing-dots/) and [OpenBot](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups).

**28 December 2026 verification.** Ten unit and two selected integration checks failed on the previous implementation. After the change, 960 focused [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) tests and 169 selected [chat](../tests/assistant.integration.ts) and [encrypted key](../tests/cloud-keys.integration.ts) checks passed. These include a name and ID match in one request, an unrelated 25th project, mixed actions, changed permissions and suppressed model history.

| Recover the full regional distribution of search matches | Correct | Mock GETs | Names shown | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Search and request the next five if offered | 32/40 | 64 | 240 | 33.9 ms | 66.3 ms |
| Ask for matching counts by region | 40/40 | 40 | 0 | 21.9 ms | 37.0 ms |

After two warm-up pairs, a local probe crossed 0, 1, 3, 5, 6, 7, 8, 10, 11 and 24 matches with both languages and request orders. Each fixture included three unrelated projects and a match in another organization. Success required every matching row or the exact sorted distribution. The list stopped at ten, leaving the 11- and 24-match cases incomplete. Timings sum chat POST through response text for each task with fresh conversations, PostgreSQL, mocked HTTP and zero model calls. Live latency and cross-assistant performance remain unmeasured.

### Neon project counts by region

On 28 December 2026 the existing Neon reader gained a private breakdown for personal web and Expo chat. Ask `Count my Neon projects by region` or `Mere Neon projects ka region wise count batao`. The reply shows the visible total and region codes ordered by count, then by code. It omits names, IDs and provider cursors. For the total alone, use the [Neon project count](#neon-project-count).

Firecrawl checked [organization scope](https://neon.com/docs/manage/orgs-api), [list projects](https://api-docs.neon.tech/reference/listprojects), [pagination](https://neon.com/docs/reference/api/key-concepts#pagination) and [region codes](https://neon.com/docs/introduction/regions). As with [Grok Bot connections](https://docs.grok.com/grok-bot/computer-and-apps), access depends on the connected account. Self-hosted Corsair reads [up to two pages](#neon-counts-across-two-pages) in the saved organization. Neon can return a cursor even on the last page. A short page gives an exact total. Two full pages yield “at least 50” and a breakdown of those 50. Unknown regions, missing or duplicate IDs, wrong organizations and unavailable projects invalidate the breakdown.

**Local verification.** Three chat regressions failed before the handler change. Then 784 [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) tests passed. A fresh loopback database passed 125 selected [chat](../tests/assistant.integration.ts) and [encrypted account](../tests/cloud-keys.integration.ts) checks plus the paired probe. Cases include zero, 24 and 25 projects, mixed requests, workspace refusal, inconsistent totals and a named list returned in place of counts.

| Recover the regional distribution | Correct | GETs | Names displayed | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| List and request the next five if needed | 40/40 | 60 | 220 | 22.86 ms | 39.68 ms |
| Ask for counts by region | 40/40 | 40 | 0 | 15.01 ms | 24.90 ms |

The probe timed the local chat POST through response text, including any second turn. It used the real reader with mocked account binding and fetch, with zero model calls. After two warm-ups per mode, 40 pairs balanced order and language in fresh chats over the same 1–10 synthetic projects across three regions. The list check required all expected names and regions in order. The count check required the exact totals and sorted rows.

**Remaining gaps.** Exact counts for 50 or more projects need additional pagination. The existing response size limit can also prevent a read. These timings exclude live provider and device latency. They do not measure model quality.

### Next five Neon projects

On 27 December 2026 the self-hosted Corsair reader gained one follow-up in personal web and Expo chat. Ask `Show my Neon projects` or `Mere Neon projects mein "Orchid" dhoondo`. When offered, use `Agle 5 Neon projects dikhao` or `Show the next 5 Neon projects` as the next message in the same chat within 15 minutes. The search and saved organization carry over. A separate list starts fresh.

Firecrawl checked [Neon list projects](https://api-docs.neon.tech/reference/listprojects) and [organization selection](https://neon.com/docs/manage/orgs-api), with [Grok Bot connections](https://docs.grok.com/grok-bot/computer-and-apps), [Dots permissions](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) as scope references. Neon accepts a limit from 1 to 400. Hedwigs fetches six rows to show five. Using the provider's next batch directly could skip row six. The explicit follow-up fetches up to eleven with one GET, checks the IDs, complete names, regions and order of the first six against a saved digest, then shows rows six through ten. Row eleven prompts a narrower search. Missing identity or organization evidence prevents continuation. Duplicate IDs, unavailable projects, a changed prefix or mismatched filters withhold the next page.

The [chat handler](../src/server/agent/cloud-reader.ts) binds the digest to the user, conversation, question ID, filter, answer and connected account revision. It consumes the follow-up atomically before the read, including on failure. The stored marker contains no raw IDs, project names, search term or provider cursor. The normal search still sends the term to Neon in the URL. The reader keeps provider results out of model history.

**Verification.** Nine new chat cases failed before handler integration. 472 focused [parser](../src/lib/cloud-request.test.ts) and [provider](../src/server/plugins/cloud-read.test.ts) cases then passed. A fresh local database passed 72 selected [chat](../tests/assistant.integration.ts) and [encrypted binding](../tests/cloud-keys.integration.ts) cases plus the probe. Coverage includes web to Expo, bilingual searches, expiry, intervening turns, changed accounts, edited searches and concurrent attempts during a failed read.

| Find a project in positions 6–10 after the same search | Correct | Follow-up GETs | Rows shown | Median | p95 | Max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Search again using its full name | 40/40 | 40 | 40 | 15.38 ms | 27.11 ms | 29.62 ms |
| Ask for the next five | 40/40 | 40 | 200 | 18.80 ms | 24.35 ms | 54.77 ms |

The local probe used the real chat POST and reader, mocked account binding and the same eleven synthetic projects. After one warm-up per mode it balanced order and language across 40 pairs in fresh conversations. Each started with one GET for “Orchid”. Timings cover only the second POST through response text. Checks required the target name and region, correct order, one follow-up GET in the saved organization, no private fields and zero model calls. The continuation lets users browse without knowing the next name. It had higher median latency here.

**Remaining gaps.** Only one extra page is supported. Larger result sets still require a narrower search. There is no snapshot guarantee beyond the verified prefix. Test longer pagination, live list ordering and physical device latency separately. No comparative model score was measured.

### Neon project search

On 27 December 2026 the existing personal Neon reader gained search. For partial results without a verified continuation, web and Expo chat suggest how to narrow the search. Ask `Find my Neon projects matching "Orchid API"` or `Mere Neon projects mein "Orchid API" dhoondo`. A fresh question without a filter lists projects as before. A search with no matches gets its own reply.

Firecrawl confirmed [partial name or ID search](https://api-docs.neon.tech/reference/listprojects) and [organization scope](https://neon.com/docs/manage/orgs-api). The self-hosted Corsair reader sends one GET with the quoted text as `search` and the saved organization as `org_id`. Only use project labels or IDs here. The filter travels in a query string. Both parsers limit it to 2–48 ASCII letters, digits, internal single spaces, underscores and hyphens, and reject common credential markers. A complete search treats other app names inside the quotes as text. In a regression test, “OneDrive API” previously triggered a Microsoft clarification.

The reader checks every returned project, including the sixth, for the saved organization and a case-insensitive substring in its name or ID. Unavailable projects, missing organization evidence or unrelated rows withhold the whole search result. Chat shows at most five names and regions. The sixth signals more results without relying on the provider's cursor. No new plugin, permission, workspace, messaging or background access.

**Local verification.** The [parser](../src/lib/cloud-request.test.ts) and [provider](../src/server/plugins/cloud-read.test.ts) suites passed 208 tests. A fresh loopback database passed 26 focused checks including [web and Expo chat](../tests/assistant.integration.ts), [encrypted Corsair bindings](../tests/cloud-keys.integration.ts) and a timing probe. The probe used the chat POST through response text, mocked account lookup, the real Neon reader and a mocked GET over 12 projects. After one warm-up each, the two modes alternated order with 10 English and 10 Hinglish fresh conversations each. Success required the correct five names (1–5 or 7–11), heading, partial-list notice, scoped GET, no private fields and no model call.

| Request | Correct | Median | p95 | Max | Mock GETs per turn | Model calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Plain list | 20/20 | 11.56 ms | 12.66 ms | 14.67 ms | 1 | 0 |
| Search | 20/20 | 11.65 ms | 12.92 ms | 17.99 ms | 1 | 0 |

The sample measures local routing. Real network and device latency, provider matching semantics, names outside the supported alphabet, cursor paging and a comparable Grok Bot evaluation remain open.

### Stable Supabase project pages

Ask **“Show my Supabase projects”** or **“Mere Mumbai wale Supabase projects ka status dikhao”** in personal web or Expo chat. Follow the suggested page request. For the same set of projects, each project now keeps its position even if Supabase changes the response order. Projects with the same display name stay separate. Status remains opt-in.

On 29 December 2026 Firecrawl checked [List all projects](https://supabase.com/docs/reference/api/v1-list-all-projects) and [regions](https://supabase.com/docs/guides/platform/regions). The endpoint requires a 20-letter lowercase `ref` on each row and deprecates `id`. The [Corsair reader](../src/server/plugins/cloud-read.ts) checks for missing, invalid or repeated references before filtering. It withholds pages when a Link header suggests an incomplete response. Every page still costs one `projects_read` GET. The reader applies the existing region and status filters, sorts locally by reference and returns at most five rows without the reference or database metadata.

Five unit and two web-to-Expo tests failed before the fix. Afterward 1,279 focused parser and [provider tests](../src/server/plugins/cloud-read.test.ts) and 252 selected [chat](../tests/assistant.integration.ts) and [connection checks](../tests/cloud-keys.integration.ts) passed. The regression continues a web list on Expo after reversing the provider response.

| Collect every matching row once | Correct | Missing rows | Repeated rows | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Same order on [54a6424](https://github.com/Mayank-saraswal/jacksparrow/commit/54a642471365d14d692757ebff92607214307995) | 64/64 | 0 | 0 | 168 | 30.54 ms | 50.37 ms |
| Same order after fix | 64/64 | 0 | 0 | 168 | 29.81 ms | 50.53 ms |
| Reverse order on even pages on 54a6424 | 8/64 | 168 | 168 | 168 | 29.98 ms | 56.32 ms |
| Reverse order on even pages after fix | 64/64 | 0 | 0 | 168 | 30.32 ms | 48.41 ms |

A temporary probe followed the actual next-page prompts and summed chat POST time through response text. After two warm-up pairs, it alternated task order across English and Hinglish, all regions and Mumbai, plain and status lists and 6, 7, 9, 10, 11, 12, 15 or 16 visible projects. Each task started a fresh conversation. Runs used fresh local PostgreSQL, the real reader, mocked account bindings and HTTP, and zero model calls. A repeat in reverse version order again gave 8/64 before and 64/64 after on reordered data with 168 GETs each. Median time rose from 29.55 to 31.15 ms in that repeat. Live latency remains unmeasured.

Each page is a fresh read. Additions, removals and changes to permissions or filter membership can still shift page boundaries. Snapshot consistency across such changes remains open.

### Show projects after a Supabase count

In personal web or Expo chat, ask **“Mumbai mein mere kitne Supabase projects unhealthy ya failed hain?”**. After a positive count, send **“Wahi Supabase projects dikhao”** or **“Show those Supabase projects”** as the very next message within 15 minutes. The count alone displays no names. The follow-up checks the connection again and lists up to five matches, with statuses only for a status filter. Larger lists offer a separate numbered request with the same filters.

On 29 December 2026 Firecrawl checked the [Supabase changelog](https://supabase.com/changelog) and [List all projects](https://supabase.com/docs/reference/api/v1-list-all-projects). The existing self-hosted Corsair [reader](../src/server/plugins/cloud-read.ts) makes one `projects_read` GET per turn. It compares the filters and all sorted project references via a digest. A reordered response is fine. Even one replaced project beyond the first page invalidates the list. The comparison covers membership. Names and other displayed fields come from the latest read. The 128 KiB cap remains.

The [chat handler](../src/server/agent/cloud-reader.ts) binds the one-use follow-up to the owner, conversation, request, answer, filters and connection. The private cursor contains no raw names or project references. An unrelated turn, expired reply, edited scope or changed account stops the follow-up before provider access. The handler claims the request before the GET, including when verification fails. An empty count offers no follow-up. Design references include [Grok Bot app permissions](https://docs.grok.com/grok-bot/computer-and-apps), [Dots permissions](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups).

**Local verification.** On `3257cca` the short follow-up got a clarification in every trial. After implementation 1,334 focused [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) tests and 279 selected [application](../tests/assistant.integration.ts) and [encrypted binding](../tests/cloud-keys.integration.ts) tests passed. Coverage includes web to Expo, same-count replacements, a repeated request, concurrent attempts with a mismatched result, account rotation, stale context and exclusion from later model prompts.

| Count and display the first matching page | Correct | Mock GETs | Mean characters in second prompt | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Repeat full scope on `3257cca` | 80/80 | 160 | 42.5 | 21.93 ms | 30.75 ms |
| Repeat full scope after | 80/80 | 160 | 42.5 | 24.90 ms | 37.36 ms |
| Short follow-up on `3257cca` | 0/80 | 80 | 28.5 | 19.66 ms | 37.27 ms |
| Short follow-up after | 80/80 | 160 | 28.5 | 28.17 ms | 43.58 ms |

The temporary probe timed both chat POSTs through response text in a fresh conversation with local PostgreSQL, mocked HTTP, the real reader and zero model calls. After two warm-up pairs, both task orders and both languages covered 1, 3, 5, 6 and 10 matches, all projects or Mumbai unhealthy/failed, with stable or reversed ordering. The probe checked total, first five matches in order, status visibility, page guidance and GETs. Repeating in reverse build order reproduced all success and call counts. Updated medians were 24.27 ms for repeating the filters and 25.92 ms for the follow-up. The shorter prompt saved 14 characters on average across these examples and added local verification time. Live latency, physical devices and membership stability on subsequent numbered pages remain unverified.

### Direct Supabase project counts

In personal web or Expo chat, ask **“Mumbai mein mere kitne Supabase projects unhealthy ya failed hain?”** or **“How many of my Supabase projects in Mumbai are unhealthy or failed?”**. For a total without names, try “Mere kitne Supabase projects hain?” or “Count my Supabase projects”. Choose a specific region, one [project state](#supabase-status-filter), [failed operations](#supabase-projects-with-failed-operations) or [unhealthy or failed](#unhealthy-or-failed-supabase-projects). A verified zero means no visible matches. An incomplete response cannot establish zero.

On 29 December 2026 Firecrawl checked [List all projects](https://supabase.com/docs/reference/api/v1-list-all-projects), [primary regions](https://supabase.com/docs/guides/platform/regions), [Grok Bot app access](https://docs.grok.com/grok-bot/computer-and-apps), [Dots permissions](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups). The existing [Corsair reader](../src/server/plugins/cloud-read.ts) makes one `projects_read` GET, verifies the full list and passes the matching total, filter and region to [chat](../src/server/agent/cloud-reader.ts), plus a digest for positive results. Chat rechecks both filters. Names require a separate explicit request.

**Local verification.** Before the change, 12 [unit](../src/lib/cloud-request.test.ts) and three [chat](../tests/assistant.integration.ts) cases failed. Afterward 1,213 focused parser and [reader](../src/server/plugins/cloud-read.test.ts) checks and 231 selected chat and [encrypted connection](../tests/cloud-keys.integration.ts) checks passed. They include duplicate references, all 17 provider states, invalid regions, mixed actions, revoked access, wrong scope, workspace and linked chat restrictions and later model history.

| Find the unhealthy or failed total | Correct totals | Mock GETs | Status rows shown | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Direct question on [62a520e](https://github.com/Mayank-saraswal/jacksparrow/commit/62a520e593c6be8f2fb7efc83c679a085f19ca5b) | 0/40 | 0 | 0 | 13.45 ms | 19.20 ms |
| Status summary with external addition on the updated build | 40/40 | 40 | 272 | 16.15 ms | 23.10 ms |
| Direct question on the updated build | 40/40 | 40 | 0 | 16.10 ms | 32.00 ms |

A temporary probe repeated the same questions and fixtures before and after the change. The original direct requests returned clarifications. Each run used two warm-up pairs followed by 0, 1, 3, 6 or 10 matches among 12 Mumbai projects, plus four matches elsewhere. Both languages and scopes (Mumbai or all) ran in both orders. Each path used a fresh conversation, local PostgreSQL, mocked HTTP, the real reader and zero model calls. Timing covered the chat POST through response text, excluding external addition. The direct answer eliminated manual addition and had higher p95 than the summary in this sample. Live latency, lists beyond 128 KiB and service-level health remain unverified.

### Supabase projects with failed operations

In personal web or Expo chat, ask **“Har region mein kitne failed operations wale Supabase projects hain?”** or **“Count my Supabase projects with failed operations by region”**. Counts omit names. Ask **“Mere Mumbai wale Supabase projects mein failed operations dikhao”** or **“Show my Supabase projects with failed operations in Mumbai”** for names and exact states. Omit the region to check all visible projects.

Firecrawl checked the [Supabase changelog](https://supabase.com/changelog), [project list](https://supabase.com/docs/reference/api/v1-list-all-projects), [Grok Bot connected apps](https://docs.grok.com/grok-bot/computer-and-apps), [Dots](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups). The existing self-hosted [Corsair reader](../src/server/plugins/cloud-read.ts) checks current `INIT_FAILED`, `RESTORE_FAILED` and `PAUSE_FAILED` states with one Projects Read GET per turn. An ambiguous “failed projects” request asks for clarification without reading. The [chat handler](../src/server/agent/cloud-reader.ts) rejects unrelated or unhealthy rows, preserves language and scope across pages and suggests the narrower filter when a status summary shows failures without unhealthy projects.

**Local verification on 29 December 2026.** Eight unit and four integration cases failed on the earlier behavior. After implementation, 1,176 [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) tests and 220 selected [chat](../tests/assistant.integration.ts) and [encrypted connection](../tests/cloud-keys.integration.ts) tests passed. Coverage includes all 17 states, reversed provider order, mixed actions, revoked access, linked chats, workspaces and model history.

| Find every project in a failed state | Correct sets | Mock GETs | Unrelated names shown | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Read combined pages and select failures | 40/40 | 124 | 340 | 56.91 ms | 147.00 ms |
| Ask for failed operations | 40/40 | 52 | 0 | 21.04 ms | 50.48 ms |

After two warm-up pairs the local chat POST probe crossed five Mumbai failure counts (0, 1, 3, 5, 8), two scopes (Mumbai or all regions), two languages and both execution orders. Each 20-project fixture also had eight unhealthy projects in Mumbai and two failures and one unhealthy project elsewhere. Both paths recovered the same 176 matches with zero model calls. Each task used a fresh conversation and summed time through response text across all pages, with loopback PostgreSQL and mocked HTTP.

Each read sees the latest project list, capped at 128 KiB. Changes between pages can shift results. This checks current states only. Historical failures, cause, live latency and comparative assistant performance remain unverified.

### Supabase project counts by region

Ask **“Har region mein kitne unhealthy ya failed Supabase projects hain?”** or **“Count my Supabase projects by region”** in personal web or Expo chat. For a single state, try “Count my INACTIVE Supabase projects by region”. The reply shows the total and matching regions ranked by count, breaking ties by code. It suggests a separate request for names in the first region with the same filter. Only sending that request starts another read.

Firecrawl confirmed the [Supabase list endpoint](https://supabase.com/docs/reference/api/v1-list-all-projects) and [specific regions](https://supabase.com/docs/guides/platform/regions). The existing [Corsair reader](../src/server/plugins/cloud-read.ts) uses one Projects Read GET. It validates every reference, region and state before filtering, rejects repeated references and incomplete lists, and returns counts without names or IDs. The [chat handler](../src/server/agent/cloud-reader.ts) verifies the status filter and total even on empty results. [Grok Bot connections](https://docs.grok.com/grok-bot/computer-and-apps), [Dots permissions](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) informed the scope.

**28 December 2026 verification.** Nine unit and four integration tests failed before implementation. After updating the encrypted-key test to include its new GET, 943 focused [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) tests and 166 selected [chat](../tests/assistant.integration.ts) and [key](../tests/cloud-keys.integration.ts) tests passed. Cases include all 17 states, wrong scopes, permission changes, mixed actions and a bilingual follow-up through page two after the provider reversed its order.

| Recover counts of unhealthy or failed projects by region | Correct | GETs | Names shown | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Read all matching pages | 40/40 | 68 | 248 | 31.5 ms | 81.2 ms |
| Request counts directly | 40/40 | 40 | 0 | 17.6 ms | 37.7 ms |

After two warm-up pairs, each 20-project fixture had 0, 1, 2, 3, 5, 6, 9, 10, 11 or 15 matches across three regions. Each size ran in both languages and both request orders. The probe checked every list row or the exact sorted counts and summed chat POST time through response text across all pages. Fresh conversations, local PostgreSQL, mocked HTTP and zero model calls applied to both paths.

The provider still sends the full project list, subject to the 128 KiB response limit. Project states alone cannot confirm a regional outage. Live latency, changing data between requests and comparable cross-assistant performance remain unmeasured.

### Unhealthy or failed Supabase projects

In personal web or Expo chat, ask **“Show my unhealthy or failed Supabase projects in Mumbai”** or **“Mere Mumbai wale unhealthy ya failed Supabase projects dikhao”**. Omit the region to check all visible projects. When a summary includes both unhealthy projects and failed operations, it suggests this combined filter. Names remain private until the user asks for them. Each explicit page preserves the filter, language and selected region.

Firecrawl verified the [project list](https://supabase.com/docs/reference/api/v1-list-all-projects) and [service health endpoint](https://supabase.com/docs/reference/api/v1-get-services-health). The [Corsair reader](../src/server/plugins/cloud-read.ts) uses only Projects Read. It checks the full response, then selects `ACTIVE_UNHEALTHY`, `INIT_FAILED`, `RESTORE_FAILED` and `PAUSE_FAILED`. The [chat handler](../src/server/agent/cloud-reader.ts) checks each returned row again. Inactive, unknown and transitioning projects stay out. Project states alone cannot establish an outage. [Grok Bot](https://docs.grok.com/grok-bot/computer-and-apps), [Dots](https://openai.com/index/introducing-dots/) and [OpenBot](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) informed the personal permission boundary.

**28 December 2026 verification.** Five unit checks and four selected integration cases failed before implementation. The updated code passed 873 focused [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) tests and 149 [chat](../tests/assistant.integration.ts) and [encrypted account](../tests/cloud-keys.integration.ts) checks. Cases include all 17 provider states, a failure on page two after reversed provider order, mixed actions, malformed lists and permission changes.

| Find all matching rows starting with a summary | Correct | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: |
| Ask for each affected state separately | 40/40 | 176 | 89.1 ms | 141.9 ms |
| Follow the combined prompt | 40/40 | 104 | 51.4 ms | 88.7 ms |

Both paths returned the same 216 rows with no extras and zero model calls. After two warm-up pairs, the probe crossed five Mumbai match counts (1, 2, 4, 6, 9) with two scope choices (Mumbai or all regions), two languages and both execution orders. Each 20-project fixture had two additional matches outside Mumbai. Each task used a fresh conversation and summed chat POST through response text for the summary and all required pages. The isolated run used local PostgreSQL, the real reader and mocked account and HTTP. Live latency and changes between page requests remain unmeasured.

### Supabase status filter

Ask `Show my unhealthy Supabase projects in Mumbai` or `Mere Mumbai wale unhealthy Supabase projects dikhao` in personal web or Expo chat. For another state use the exact code, such as `Show my Supabase projects with status RESTORING`. A summary with `ACTIVE_UNHEALTHY` and no failed operations suggests a separate request for those names. Only an explicit follow-up triggers the read. Next-page prompts keep the selected status, region and language. An empty first page reports no matches, even if the earlier summary counted some.

Firecrawl checked Supabase’s [list endpoint](https://supabase.com/docs/reference/api/v1-list-all-projects) and [specific regions](https://supabase.com/docs/guides/platform/regions). The existing self-hosted Corsair [reader](../src/server/plugins/cloud-read.ts) uses one GET with `projects_read` per page. It validates the full list and unique project references, filters by region and one of 17 exact states, then sorts by reference before taking five entries. References stay private. An invalid row or a pagination link withholds the result. `UNKNOWN` remains distinct. Project state alone cannot establish a service outage.

**Local verification on 27 December 2026.** On `c81f466`, the new provider test and three chat regressions failed. After implementation, 536 [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) tests passed. A fresh loopback database passed 82 selected integration checks including the timing probe, [personal web and Expo chat](../tests/assistant.integration.ts), [encrypted account routing](../tests/cloud-keys.integration.ts), revoked access, hidden labels, and mixed actions. An invalid numeric page now suggests a valid page with the same status and region without making a read.

| Collect all ACTIVE_UNHEALTHY projects | Correct | Mock GETs | Names shown | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Read full status pages | 32/32 | 96 | 480 | 43.10 ms | 59.39 ms |
| Request the exact state | 32/32 | 48 | 160 | 19.83 ms | 45.21 ms |

The paired probe used the chat POST and real reader with a mocked binding and provider. Every GET returned the same 20 synthetic projects, seven unhealthy, including three of ten in Mumbai. After one warm-up per path, tasks balanced English, Hinglish, region scope and execution order. Each began in a fresh conversation and followed the generated page prompts. Time sums POST through response text for all pages in one task. Checks required the expected rows, one GET per turn, no model calls and no provider-private fields.

**Ordering and limits.** An earlier in-memory simulation of 5,040 reorderings of seven regional rows on the second read found the exact six matches 840 times in provider order and 5,040 times when sorted by unique reference. The app regression reverses the provider response between pages. Each page still reads the full visible list. Additions, removals or status changes can shift page boundaries. A future check could detect a changed result set between reads. Live network latency, device performance and comparisons with other assistants remain unmeasured.

### Supabase status summary

On 27 December 2026 the existing self-hosted Corsair reader gained a count by project status. Ask `Summarize my Supabase project statuses` in personal web or Expo chat. Try `Mere Mumbai wale Supabase projects ka status summary dikhao` for one region. The reply shows the visible total and one count for each reported state, with `ACTIVE_UNHEALTHY` first when present and `ACTIVE_HEALTHY` last. For a nonempty result it suggests a separate names-and-status request in the same language and region. The summary itself includes no names, identifiers or database hosts.

Firecrawl checked [List all projects](https://supabase.com/docs/reference/api/v1-list-all-projects), [specific regions](https://supabase.com/docs/guides/platform/regions) and [service health](https://supabase.com/docs/reference/api/v1-get-services-health). One fixed GET with `projects_read` supplies the full list. These are project states reported by Supabase. Service probes require `project_admin_read` and stay outside this read. [Grok Bot briefings](https://docs.grok.com/grok-bot/use-cases), [Dots app permissions](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) informed the short personal answer and explicit follow-up.

The [reader](../src/server/plugins/cloud-read.ts) validates the entire bounded list before filtering. Duplicate names count separately when references differ. Duplicate or missing references, a pagination link, unrecognized regions or unknown enum values withhold the summary. The documented `UNKNOWN` state retains its own count. The [chat handler](../src/server/agent/cloud-reader.ts) checks the region and sum again, rejects extra fields or a page of names and keeps an empty region at zero. No background job or expanded permissions.

**Verification.** The empty-region [chat regression](../tests/assistant.integration.ts) initially returned a verification error. With summary handling in place, 498 focused [parser](../src/lib/cloud-request.test.ts) and [provider](../src/server/plugins/cloud-read.test.ts) tests passed. A fresh loopback database passed 76 selected integration tests including [encrypted key routing](../tests/cloud-keys.integration.ts), web and Expo, malformed results, mixed actions, revocation and personal access checks, plus the timing probe.

| Count every status | Correct | Mock GETs | Project names shown | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Collect five-row pages | 32/32 | 96 | 480 | 40.42 ms | 73.21 ms |
| Request the summary | 32/32 | 32 | 0 | 14.78 ms | 26.02 ms |

The probe used the chat POST and real reader with a mocked binding and the same 20 synthetic projects per GET. Half the tasks covered both regions and half selected Mumbai with ten matches. After one warm-up per mode, 32 pairs balanced English, Hinglish, region scope and order. Each task began in a new conversation and summed POST-to-response-text time across all its turns. Checks required exact counts, no model calls, one GET per turn and no provider-private fields. Fewer turns explain the local saving. Every GET still downloads the full visible list.

**Remaining gaps.** Arbitrary state combinations remain unsupported. The 128 KiB response limit still applies. Live network latency, device timing and comparative assistant performance remain unmeasured.

### Supabase project status by name

On 27 December 2026 the self-hosted Corsair reader gained an exact lookup in personal web and Expo chat. Try `Check my Supabase project "Orchid API" status` or `Mumbai wale Supabase project "Orchid API" ka status dikhao`. Quote the full name, 2–48 characters after Unicode normalization. The reader ignores ASCII case and allows internal single spaces, hyphens and intraword underscores. It rejects credential markers, mixed actions and paging. A quoted app name such as “OneDrive API” stays inside the Supabase request.

Firecrawl checked the [Supabase list endpoint](https://supabase.com/docs/reference/api/v1-list-all-projects), [single-project endpoint](https://supabase.com/docs/reference/api/v1-get-project), [regions](https://supabase.com/docs/guides/platform/regions) and public [Grok Bot](https://docs.grok.com/grok-bot/computer-and-apps) and [Dots](https://openai.com/index/introducing-dots/) app access guidance. The list already includes name, region and status with `projects_read`. Fetching by reference would require `project_admin_read`. The existing connector uses one fixed GET. Neither the name nor the region goes in the URL. The reader checks the complete bounded list before selecting the project. Only a unique match shows its name, region and status. Duplicates prompt for a region or, within one region, the exact project ref. No match stays empty.

**Verification.** Two [chat regressions](../tests/assistant.integration.ts) initially failed when the handler treated a name request as a list. The corrected path checks the returned name, region, status and row count again before display. 447 focused [parser](../src/lib/cloud-request.test.ts) and [adapter](../src/server/plugins/cloud-read.test.ts) tests passed, including duplicates beyond the first five rows. 62 selected integration tests passed on a fresh local database, covering [encrypted account isolation](../tests/cloud-keys.integration.ts), same-name projects across organizations, empty and incomplete results, disconnection and refusals outside personal chat.

| Find one known project's status | Correct | Mock GETs | Rows shown | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Page until the name appears | 40/40 | 100 | 500 | 39.30 ms | 65.77 ms |
| Request the exact name | 40/40 | 40 | 40 | 14.55 ms | 20.66 ms |

The local probe used the chat POST, `readerFixture`, the real reader and an identical synthetic 20-project response per GET. Each target was requested in English and Hinglish. After one warm-up per mode, paired tasks alternated the starting mode in balanced blocks. Each started a new conversation and summed POST-to-text time until the exact name, region and status appeared. Checks required one GET per turn, no private fields and zero model calls. Each GET still downloads the full visible list. Fewer chat turns explain the difference.

#### Supabase projects with Devanagari names

In personal web or Expo chat, try `Mumbai wale Supabase project "मुंबई ऐप" ka status dikhao` or `Check my Supabase project "क़िला API" status`. Each word can use ASCII letters or Devanagari. Separate scripts with a space, hyphen or underscore. The [parser](../src/lib/cloud-request.ts) checks the original alphabet, requires marks to follow a letter and limits a letter to three marks. Invisible joiners, directional controls, mixed-script words and credential markers fail before a read. Neon search stays ASCII-only.

Firecrawl checked the [Supabase project list](https://supabase.com/docs/reference/api/v1-list-all-projects), [Grok Bot app permissions](https://docs.grok.com/grok-bot/computer-and-apps), [Unicode normalization](https://www.unicode.org/reports/tr15/) and [Devanagari modifier marks](https://www.unicode.org/versions/Unicode16.0.0/core-spec/chapter-12/). The [reader](../src/server/plugins/cloud-read.ts) and [reply check](../src/server/agent/cloud-reader.ts) use NFC for comparison. For example, `क़िला` and `क़िला` match. Removing the nukta produces a different name, `किला`. The reply preserves the provider's spelling. Equivalent duplicates still require a region or a narrower connection.

**28 December 2026 verification.** Five unit cases and the web-to-Expo regression failed before the change. Afterward, 704 parser and reader tests passed, plus 108 focused [chat](../tests/assistant.integration.ts) and [encrypted binding](../tests/cloud-keys.integration.ts) cases and a timing probe. These include regional duplicates, mismatched replies, mixed actions and exclusion from later model context.

| Exact project lookup in Mumbai | Correct single result | Mock GETs | Model calls | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| ASCII | 40/40 | 40 | 0 | 12.43 ms | 17.88 ms |
| Devanagari with ASCII suffix | 40/40 | 40 | 0 | 12.63 ms | 21.54 ms |

The local probe used `readerFixture`, the real adapter and one identical ten-project response with near matches. After a warm-up per name, 40 pairs balanced English and Hinglish prompts and request order in fresh chats. Each POST was timed through final text and checked for one fixed GET, the expected original label, region and status, and absence of unrelated fields.

For same-region duplicates or names outside this alphabet, use the project ref below.

### Supabase project status recheck

In personal web or Expo chat, first [check a project by ref](#supabase-project-status-by-reference). After a verified match, ask **“Mere Supabase project ka status badla kya?”** or **“Has my Supabase project status changed?”** as the next message within 15 minutes. The reply shows the latest region and status, then names the previous status if it changed. For example, a project that finished restoring can show `ap-south-1 · ACTIVE_HEALTHY` followed by “Pichhli baar RESTORING tha.” This compares two observations. Changes between them can go unseen.

On 30 December 2026 Firecrawl confirmed that [List all projects](https://supabase.com/docs/reference/api/v1-list-all-projects) includes the stable `ref` and `status` under `projects_read`. The [single-project endpoint](https://supabase.com/docs/reference/api/v1-get-project) requires `project_admin_read` on a fine-grained token. The existing [Corsair reader](../src/server/plugins/cloud-read.ts) makes one list GET per check and matches the full ref locally. A missing project means it is no longer visible through that connection. A failed read or wrong ref gives no comparison.

The [chat handler](../src/server/agent/cloud-reader.ts) binds the original ref, status and reply to the user, conversation, message and connected account. Its single-use receipt contains the status and a digest, leaving the ref in the original question. The handler claims the receipt before the read, even if access is subsequently revoked. Project names, counts and lists cannot grant this recheck. Shared workspaces, Telegram and WhatsApp cannot use it. The scope follows [Grok Bot app permissions](https://docs.grok.com/grok-bot/computer-and-apps), [Dots read access](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups).

**Local verification.** Six [parser](../src/lib/cloud-request.test.ts) and eleven [chat](../tests/assistant.integration.ts) tests failed before implementation. After the change, 1,434 focused unit and 320 selected integration checks passed. Coverage includes web to Expo, identical names in the same region, changed and unchanged statuses, expired and edited replies, rotated accounts, concurrent attempts, access loss and exclusion from later model prompts.

| Second question | Correct | Mock GETs | Model calls | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Short follow-up on [f8d8255](https://github.com/Mayank-saraswal/jacksparrow/commit/f8d825529827dde43e120b71c5a5eafd2aef259d) | 0/96 | 0 | 0 | 8.56 ms | 14.39 ms |
| Short follow-up after change | 96/96 | 96 | 0 | 13.01 ms | 24.95 ms |
| Repeat ref before change | 96/96 | 96 | 0 | 10.81 ms | 19.51 ms |
| Repeat ref after change | 96/96 | 96 | 0 | 11.62 ms | 19.92 ms |

A temporary probe timed the second chat POST through response text after two warm-up pairs. Each conversation started with one additional status GET. It varied both turns’ languages independently, three starting statuses, changed or unchanged results, list order and which task ran first. Repeating the ref required the correct current status. The short question also required an accurate comparison and never repeated the 20-letter ref. The baseline asked for clarification on every short question. Reversing build order reproduced the scores and call counts. After the change the repeat run took 12.79 ms median and 18.46 ms p95 for the follow-up, compared with 11.04 ms and 16.19 ms for repeating the ref. Each run used fresh local PostgreSQL and mocked HTTP. Live latency and physical devices remain untested. This check runs only when asked.

### Supabase project status by reference

In personal web or Expo chat, ask `Check my Supabase project ref abcdefghijklmnopqrst status` or `Supabase project ref abcdefghijklmnopqrst ka status batao`. Replace the example with the 20 lowercase letters of the project ref from your dashboard. Never paste an API key. The original message can retain the ref in chat history and the conversation title. The answer shows region and project status and offers a single recheck. These turns stay out of subsequent model prompts.

Firecrawl checked [List all projects](https://supabase.com/docs/reference/api/v1-list-all-projects), [Get a project](https://supabase.com/docs/reference/api/v1-get-project) and [Grok Bot app permissions](https://docs.grok.com/grok-bot/computer-and-apps). The existing self-hosted Corsair reader keeps the fine-grained `projects_read` grant. The single-project endpoint requires `project_admin_read` with a fine-grained token. One fixed GET retrieves the visible project list, and the [reader](../src/server/plugins/cloud-read.ts) matches the full `ref` locally. The deprecated `id` field cannot select a project.

The [chat handler](../src/server/agent/cloud-reader.ts) suggests the reference command when a region leaves duplicate names. It verifies that the reader returned the requested ref before showing either a result or a no-match message. Malformed rows, duplicate refs, incomplete lists and mismatched responses withhold the result. There is no fallback to another project or a list of names.

**28 December 2026 verification.** One reader test and two chat tests failed before implementation. Afterward, 724 [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) tests passed. A fresh loopback database passed 111 focused [chat](../tests/assistant.integration.ts) and [encrypted key](../tests/cloud-keys.integration.ts) cases plus the timing probe. This includes web to Expo, revocation during a read, mixed requests and denial in workspaces, attachment turns, Telegram and WhatsApp.

| Find the requested status | Correct | Mock GETs | Model calls | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Unique name | 40/40 | 40 | 0 | 10.14 ms | 14.79 ms |
| Ref with unique name | 40/40 | 40 | 0 | 10.01 ms | 12.47 ms |
| Ref with duplicate name and region | 40/40 | 40 | 0 | 9.79 ms | 16.20 ms |

The local probe timed each POST through final text using `supabaseListFixture`, the real adapter and ten synthetic Mumbai projects. After one warm-up per mode, 40 rounds rotated the target through all positions, balanced English and Hinglish and alternated the order of the first two modes in pairs. The third check then gave a different-status neighbor the target's name. Each request started a fresh conversation. These measurements exclude live network and device latency.

**Remaining gap.** A user without the ref still needs the dashboard for same-region duplicates. Test a private, explicit selection method that can distinguish organizations without putting identifiers into the transcript. The 128 KiB list limit still applies. Comparative Grok Bot performance is unmeasured.

### Supabase region filter

On 27 December 2026 the existing self-hosted Corsair reader gained a region filter for personal web and Expo chat. Try **“Show my Supabase projects in Mumbai”** or **“Mere Mumbai wale Supabase projects ka status page 2 dikhao”**. The reader accepts the 17 [specific region codes](https://supabase.com/docs/guides/platform/regions#specific-regions) plus Mumbai (`ap-south-1`), Singapore (`ap-southeast-1`) and Frankfurt (`eu-central-1`). A broad location such as Europe, multiple regions or a mixed action asks for clarification without a read. Next-page prompts keep the code, language and status selection. An independent list request clears the filter.

Firecrawl checked the [Supabase changelog](https://supabase.com/changelog), [list](https://supabase.com/docs/reference/api/v1-list-all-projects) and [single-project](https://supabase.com/docs/reference/api/v1-get-project) endpoints and [Grok Bot account connections](https://docs.grok.com/grok-bot/computer-and-apps). One fixed GET with `projects_read` returns the accessible list. The server validates the full response, sorts exact region matches [by project reference](#stable-supabase-project-pages) and then takes five rows per page. The region stays out of the provider URL. The token still determines which projects the server can read. No admin grant, query against project databases or new registration is involved.

**Verification.** Two new [chat regressions](../tests/assistant.integration.ts) failed before the handler passed the region through. Empty replies lost the scope and mismatched results could be shown. The handler now checks each row’s region and requested fields before showing the page. All 411 focused [parser](../src/lib/cloud-request.test.ts) and [adapter](../src/server/plugins/cloud-read.test.ts) cases passed. A fresh local database passed 58 selected chat and [encrypted key](../tests/cloud-keys.integration.ts) cases plus a timing probe. They cover English web and Hinglish Expo, malformed results, empty lists, revoked or ambiguous accounts and denial in workspaces, linked messengers and attachment turns.

| Collect all five statuses in one region | Correct | Mock GETs | Rows shown | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Read all four pages | 32/32 | 128 | 640 | 64.59 ms | 223.53 ms |
| Request the region | 32/32 | 32 | 160 | 16.06 ms | 29.81 ms |

The probe used `readerFixture`, the actual chat POST and reader, a mocked account binding and one identical 20-row synthetic response per GET. Rows alternated across four regions. After one warm-up per mode, 32 paired tasks balanced order, target region and language. Each task began in a fresh conversation and summed POST-to-text time across its turns. Checks required every expected name and status in order, correct pagination, no provider-private fields and zero model calls. The savings reflect fewer turns in this fixture. Each GET still downloads the entire list.

**Remaining gaps.** Live latency and device performance are unmeasured. Lists over 128 KiB are withheld. For projects with the same name, see [exact status lookup](#supabase-project-status-by-name).

### Supabase project statuses

On 27 December 2026 the existing Supabase connector gained numbered pages and an explicit status request in personal web and Expo chat. “Show my Supabase projects page 2” returns names and regions for entries 6–10. “Mere Supabase projects ka status dikhao” includes each provider status. The next-page suggestion preserves both the language and the requested fields. A fresh question checks the account binding again.

Firecrawl verified that [List all projects](https://supabase.com/docs/reference/api/v1-list-all-projects) returns status with the existing `projects_read` permission. Hedwigs never calls the [single-project endpoint](https://supabase.com/docs/reference/api/v1-get-project), which requires `project_admin_read` on a fine-grained token. It validates the bounded list, takes five entries [in reference order](#stable-supabase-project-pages) and omits database hosts, identifiers and credentials. A missing or unrecognized status blocks the status result. A plain list ignores that field. The reported state comes from Supabase and does not test database connectivity.

**Local verification.** 156 [parser](../src/lib/cloud-request.test.ts) and [provider](../src/server/plugins/cloud-read.test.ts) tests passed across the cloud readers. A fresh loopback database passed 23 focused checks including [web and Expo turns](../tests/assistant.integration.ts), [encrypted Corsair bindings](../tests/cloud-keys.integration.ts) and a timing probe. The probe timed the chat POST through response text using `readerFixture`, the actual Supabase reader, mocked account binding and the same 11 synthetic projects behind a mocked GET. After one warm-up per mode, each mode used 10 English and 10 Hinglish turns with fresh conversations and alternating order. Success required the correct five names, status visibility, page-three prompt, excluded private fields and a single GET.

| Page 2 | Correct | Median | p95 | Max | Mock GETs | Model calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Names and regions | 20/20 | 22.7 ms | 37.0 ms | 58.5 ms | 20 | 0 |
| With project status | 20/20 | 22.6 ms | 29.2 ms | 113.1 ms | 20 | 0 |

These samples cover local routing and response handling. Live latency and device performance are unmeasured. Every page reads the full list again. Changes to the set of projects can shift page boundaries. The reader withholds responses over 128 KiB. The [region filter](#supabase-region-filter) now narrows the results locally. Background monitoring remains open.

### Cloudflare zone counts

In personal web or Expo chat, ask **“How many of my Cloudflare zones are pending?”**, **“Mere kitne Cloudflare zones pending hain?”** or **“Count my Cloudflare zones”**. The existing self-hosted Corsair reader uses Zone Read. Choose one of `initializing`, `pending`, `active` or `moved`, or omit the filter. A positive answer offers a separate first-page request with the same filter. No names or account details appear in the count.

Firecrawl checked [Cloudflare List Zones](https://developers.cloudflare.com/api/resources/zones/methods/list/) and [Grok Bot app permissions](https://docs.grok.com/grok-bot/computer-and-apps). Cloudflare describes `total_count` as the total without search parameters. The [reader](../src/server/plugins/cloud-read.ts) treats that as an upper bound for status filters, including five-row lists. One count GET requests up to 50 matches. If the page fills and the last match cannot be confirmed, the reply says “At least 50” or “Kam se kam 50”. An unfiltered count can use a consistent provider total beyond 50.

**27 December 2026 verification.** Three [chat cases](../tests/assistant.integration.ts) failed before the handler distinguished counts from pages. After the fix, 602 [parser](../src/lib/cloud-request.test.ts) and [adapter](../src/server/plugins/cloud-read.test.ts) tests and 90 focused chat and [encrypted binding](../tests/cloud-keys.integration.ts) cases passed. Two pending zones among 91 returned two. A zero stayed zero. Duplicate IDs, mismatched status, contradictory metadata and name lists passed off as counts produced no total.

| Count pending zones | Correct | Mock GETs | Names displayed | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Count rows across five-item pages | 40/40 | 108 | 424 | 32.0 ms | 76.8 ms |
| Ask for the count | 40/40 | 40 | 0 | 12.0 ms | 21.6 ms |

The local probe used the same 91-zone account size with 0, 1, 5, 6, 8, 10, 12, 17, 21 or 26 matches. After one warm-up per mode it balanced order over 20 English and 20 Hinglish pairs in fresh conversations. Both modes used the updated chat POST, reader, local PostgreSQL and mocked HTTP with zero model calls. Timings sum POST through response text per task, excluding typing. The list probe checked each name in order and followed the suggested page until complete.

**Limits.** Counts require page metadata and distinct 32-hex zone IDs within the 128 KiB response cap. Exact filtered counts beyond 50, network and device latency and cross-assistant comparisons remain unverified.

### Cloudflare zones by status

In personal web or Expo chat, ask **“Count my Cloudflare zones by status”** or **“Mere Cloudflare zones ka status wise count batao”**. One read through the existing self-hosted Corsair connection groups visible zones into `initializing`, `pending`, `active` and `moved`. A complete reply includes the total and zero counts. When more zones may exist, the reply covers only the first 50 in name order, omits empty groups and suggests [checking a single status](#cloudflare-zone-counts). The response contains no domain names, account details or zone IDs.

On 28 December 2026 Firecrawl verified [Cloudflare List Zones](https://developers.cloudflare.com/api/resources/zones/methods/list/) and [zone status meanings](https://developers.cloudflare.com/dns/zone-setups/reference/domain-status/). The endpoint supports Zone Read and up to 50 rows per page. The [reader](../src/server/plugins/cloud-read.ts) checks page metadata, distinct IDs and each status. It never infers unseen statuses from the overall total. The [chat handler](../src/server/agent/cloud-reader.ts) requires all four counts to sum to the checked rows. The personal scope follows the same boundaries as other cloud readers. References include [Grok Bot connected apps](https://docs.grok.com/grok-bot/computer-and-apps), [Dots permissions](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups).

**Local verification.** Before implementation, 12 unit and five integration cases failed. Then 910 focused [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) checks and 157 selected [application](../tests/assistant.integration.ts) and [encrypted connection](../tests/cloud-keys.integration.ts) cases passed. Coverage includes an empty account, exactly 50 zones, 50 of 91 visible on page one, missing totals, unexpected continuations, inconsistent results, revoked access, workspace and linked-chat refusal, and exclusion from model history.

| Get counts for all four statuses | Correct | Mock GETs | Median | p95 | Model calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Four separate status questions | 40/40 | 160 | 51.14 ms | 71.20 ms | 0 |
| One breakdown | 40/40 | 40 | 14.02 ms | 22.40 ms | 0 |

A temporary probe timed the chat POST through response text, summing the four sequential turns for the first method. It used fresh local PostgreSQL, the real reader, mocked account access and synthetic provider responses. After two warm-up pairs, both languages and both command orders covered 0, 1, 2, 3, 4, 5, 11, 23, 49 and 50 zones. Each answer, GET and absence of private fields was checked. These timings exclude live network latency, device rendering and user input. Exact breakdowns above 50 need verified pagination. The 128 KiB response limit still applies.

### Cloudflare count for one status in one account

In personal web or Expo chat ask `Count pending Cloudflare zones in account <ID>` or `Cloudflare account <ID> mein kitne zones pending hain?`. Replace `<ID>` with the 32-hex account ID. Never paste a key. The original message and chat title may include the ID. The answer omits IDs and domains. If 60 active zones sort before two pending ones, a first-page breakdown misses both pending zones. The direct question finds both in one read.

On 29 December 2026 Firecrawl checked [List Zones](https://developers.cloudflare.com/api/resources/zones/methods/list/) and [zone statuses](https://developers.cloudflare.com/dns/zone-setups/reference/domain-status/). The existing self-hosted Corsair [reader](../src/server/plugins/cloud-read.ts) uses Zone Read with `account.id`, one of `initializing`, `pending`, `active` or `moved`, and `match=all`. It checks distinct zone IDs, both filters on every row and pagination. The unfiltered `total_count` only bounds the result. The [chat handler](../src/server/agent/cloud-reader.ts) rechecks the account and status and offers no wider list. Empty means no matching zone is visible to this connection. If the last page is uncertain at 50, the answer says “At least 50” or “Kam se kam 50”. Permission references include [Grok Bot](https://docs.grok.com/grok-bot/computer-and-apps), [Dots](https://openai.com/index/introducing-dots/) and [OpenBot](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups).

**Local verification.** Before implementation 11 unit and five integration cases failed. Afterward 1,323 focused [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) tests and 271 selected [chat](../tests/assistant.integration.ts) and [encrypted connection](../tests/cloud-keys.integration.ts) cases passed. These include mixed scopes, bad metadata, ambiguous commands, revoked access, workspace and linked-channel refusals and model history.

| Question | Correct | Complete | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Account breakdown on `3c3d34e` | 128/128 | 48 | 128 | 15.58 ms | 27.50 ms |
| Account breakdown after | 128/128 | 48 | 128 | 14.14 ms | 22.66 ms |
| Single status in account on `3c3d34e` | 0/128 | 0 | 0 | 12.00 ms | 21.87 ms |
| Single status in account after | 128/128 | 112 | 128 | 13.82 ms | 22.09 ms |

A temporary probe timed chat POST through response text with fresh local PostgreSQL, synthetic data, mocked Cloudflare HTTP and zero model calls. After two warm-up pairs, both prompt orders and languages covered all four statuses. Counts of other zones followed by matches were (0,0), (55,0), (3,2), (60,2), (8,49), (0,50), (70,50) and (60,55). Correct includes appropriately qualified partial answers. Complete includes visible empty results. The baseline asked for clarification on every direct question. Repeating in reverse build order preserved all counts. Direct median/p95 were 10.64/19.15 ms before and 13.96/29.62 ms after, so the extra read can cost time. The 128 KiB cap remains. Exact counts beyond 50, live network and physical device behavior remain unverified.

### Cloudflare status counts for one account

In personal web or Expo chat ask `Count my Cloudflare zones by status in account <ID>` or `Cloudflare account <ID> mein zones ka status wise count batao`. Use the [32-character account ID](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/). Never paste a key. The original message and chat title may contain the ID. Replies and later model prompts omit it.

On 28 December 2026 Firecrawl confirmed [List Zones](https://developers.cloudflare.com/api/resources/zones/methods/list/) accepts `account.id` and Zone Read. The existing Corsair [reader](../src/server/plugins/cloud-read.ts) sends one GET. It verifies every row against the selected account, checks distinct zone IDs and counts the four statuses. Cloudflare defines `total_count` across unfiltered results. The reader uses it only to check bounds. The [chat handler](../src/server/agent/cloud-reader.ts) rechecks the account binding. A missing or different account withholds the breakdown. An empty page means no matching zone is visible. A partial page reports only the first 50 and suggests asking about one status with an account ID placeholder.

**Local verification.** Before implementation 13 unit and two integration cases failed. Afterward 994 [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) checks and 179 selected [chat](../tests/assistant.integration.ts) and [encrypted connection](../tests/cloud-keys.integration.ts) cases passed. Examples include mixed accounts, invalid filters, an empty result, 50 rows with and without continuation, mixed actions and linked-channel and workspace refusals.

| Count statuses in one account | Correct | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: |
| Look up each known domain and tally | 40/40 | 152 | 65.81 ms | 204.52 ms |
| Ask for the account breakdown | 40/40 | 40 | 23.20 ms | 35.70 ms |

A temporary probe timed chat POSTs through response text on fresh local PostgreSQL with the real adapter, synthetic bindings, mocked HTTP and zero model calls. After two warm-up pairs the same 1, 2, 3, 5 and 8 zone fixtures covered both account IDs, both languages and both execution orders. The baseline summed sequential checks for an already known inventory. The probe checked every URL and answer and tallied individual replies outside chat. Live latency, physical device timing, account selection without typing an ID and complete counts beyond 50 remain open.

### Cloudflare zone setup in one read

In personal web or Expo chat ask **“Cloudflare zone orchid.test ka status, pause state aur nameservers batao”** or **“Show my Cloudflare zone status, pause state and nameservers for orchid.test”**. Commas are optional. An active zone can still be paused. A pending zone gets a reminder to compare its assigned nameservers with the registrar. The answer cannot confirm live delegation or traffic routing.

On 30 December 2026 Firecrawl checked Cloudflare’s [List Zones](https://developers.cloudflare.com/api/resources/zones/methods/list/), [zone status](https://developers.cloudflare.com/dns/zone-setups/reference/domain-status/), [pause behavior](https://developers.cloudflare.com/fundamentals/manage-domains/pause-cloudflare/) and [nameservers](https://developers.cloudflare.com/dns/nameservers/). The existing [Corsair reader](../src/server/plugins/cloud-read.ts) uses one Zone Read GET. The [chat handler](../src/server/agent/cloud-reader.ts) requires a recognized status, an explicit pause flag and a [supported assignment](#cloudflare-assigned-nameservers) from one matching full zone. If multiple accounts match, Hedwigs gives an example with an account ID placeholder that keeps all three fields. A partial or mismatched reply reveals none of them. Only a verified empty response means no match.

[Grok Bot connections](https://docs.grok.com/grok-bot/computer-and-apps), [Dots permissions](https://openai.com/index/introducing-dots/) and [OpenBot personal scope](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) informed the access checks. Shared workspaces, Telegram and WhatsApp cannot use the personal read. No DNS records or settings change.

**Local verification.** Seven unit and five integration cases failed before implementation. Then 1,460 focused [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) tests and 335 selected [chat](../tests/assistant.integration.ts) and [encrypted key](../tests/cloud-keys.integration.ts) checks passed. Coverage includes account ambiguity, malformed fields, mixed actions, revocation and model history exclusion.

| Task | Correct | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: |
| Combined on [7d67f30](https://github.com/Mayank-saraswal/jacksparrow/commit/7d67f308deb35f37225ccdd4091b043d3fe98308) | 0/256 | 0 | 9.45 ms | 17.78 ms |
| Separate on 7d67f30 | 256/256 | 512 | 24.28 ms | 39.89 ms |
| Separate after change | 256/256 | 512 | 29.24 ms | 61.54 ms |
| Combined after change | 256/256 | 256 | 14.11 ms | 28.59 ms |

A temporary probe timed chat POST through response text, including both sequential requests for the separate task. It checked all three values, the delegation caveat and the exact GETs. After two warm-up pairs it varied four statuses, both pause values, standard and advanced assignments, English and Hinglish, ASCII and Devanagari, explicit and implicit account selection and both task orders. Each run used fresh conversations, fresh local PostgreSQL, the real reader, mocked HTTP and zero model calls. The original combined request returned a clarification. Reversing build order reproduced the scores and call counts. The combined request then took 14.04 ms median and 28.40 ms p95. Live latency and physical devices remain unmeasured.

### Cloudflare zone status and assigned nameservers

In personal web or Expo chat ask **“Cloudflare zone orchid.test ka status aur nameservers batao”** or **“Show my Cloudflare zone status and nameservers for orchid.test”**. A pending zone gets a reminder to compare the assignment with the registrar. If several accounts contain the zone, the reply gives an example that keeps both fields and asks for an account ID. Neither account IDs nor previous nameservers appear in the answer.

On 29 December 2026 Firecrawl verified [List Zones](https://developers.cloudflare.com/api/resources/zones/methods/list/), [zone status](https://developers.cloudflare.com/dns/zone-setups/reference/domain-status/) and [Grok Bot app permissions](https://docs.grok.com/grok-bot/computer-and-apps). The existing [Corsair reader](../src/server/plugins/cloud-read.ts) gets both values from one full zone in a single Zone Read GET. The [chat handler](../src/server/agent/cloud-reader.ts) checks both values and the requested scope together. Only an empty verified result means no match. A pending status can mean verification is still in progress. Hedwigs cannot confirm registrar delegation or whether traffic is proxied. The [same assignment limits](#cloudflare-assigned-nameservers) apply.

Seven unit and four integration cases failed before implementation. After the change, 1,276 focused [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) tests and 250 selected [chat](../tests/assistant.integration.ts) and [encrypted connection](../tests/cloud-keys.integration.ts) checks passed. These include incomplete pairs, mixed actions, account ambiguity, revocation, personal chat restrictions and exclusion from model history.

| Local task | Correct | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: |
| Combined question on [e38012c](https://github.com/Mayank-saraswal/jacksparrow/commit/e38012cf38b60c9c220912bdb730a58d2b4835b1) | 0/64 | 0 | 10.42 ms | 17.44 ms |
| Two questions on e38012c | 64/64 | 128 | 27.20 ms | 39.26 ms |
| Two questions after change | 64/64 | 128 | 36.98 ms | 51.46 ms |
| Combined question after change | 64/64 | 64 | 17.89 ms | 29.47 ms |

A temporary probe timed each chat POST through response text and summed both turns for separate requests. After two warm-up pairs it alternated task order across English and Hinglish, ASCII and Devanagari, explicit and implicit account selection, standard and advanced assignments and active and pending zones. Each run used fresh local PostgreSQL, fresh conversations, the real reader, mocked HTTP and zero model calls. The original combined question returned no assignment. Two-turn timings varied. In reverse version order the two-turn p95 was 52.80 ms after and 65.41 ms before. The combined request again passed 64/64 with 64 GETs, 18.41 ms median and 45.46 ms p95. The call savings repeated. Live latency and physical device performance remain unmeasured.

### Cloudflare assigned nameservers

In personal web or Expo chat ask **“Show my Cloudflare nameservers for orchid.test”** or **“Cloudflare zone मुंबई.test ke nameservers batao”**. If a domain appears in several accounts, ask `Cloudflare account <ID> mein zone orchid.test ke nameservers batao`. Use the 32-character account ID. Never paste a token. The reply omits account IDs and distinguishes Cloudflare’s assignment from the registrar’s current delegation.

On 29 December 2026 Firecrawl checked [List Zones](https://developers.cloudflare.com/api/resources/zones/methods/list/), [Cloudflare nameservers](https://developers.cloudflare.com/dns/nameservers/) and [advanced nameservers](https://developers.cloudflare.com/dns/foundation-dns/advanced-nameservers/). The existing [Corsair reader](../src/server/plugins/cloud-read.ts) makes one exact Zone Read request. For a full zone it checks `name_servers` for two distinct standard hosts or three Foundation DNS hosts covering com, net and org. Only alphabetic server labels are supported. A missing or invalid set, a custom setup or a scope mismatch withholds the result. An empty verified response reports no matching zone. Previous nameservers, DNS records and verification keys are excluded. The [chat handler](../src/server/agent/cloud-reader.ts) checks the domain, account scope and server set again. The personal read follows the access boundaries described by [Grok Bot](https://docs.grok.com/grok-bot/computer-and-apps), [Dots](https://openai.com/index/introducing-dots/) and [OpenBot](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups).

**Local verification.** Ten unit and two chat cases failed before implementation. Then 1,244 focused [parser](../src/lib/cloud-request.test.ts) and [provider](../src/server/plugins/cloud-read.test.ts) checks and 242 selected [chat](../tests/assistant.integration.ts) and [connection](../tests/cloud-keys.integration.ts) checks passed. Coverage includes ambiguous accounts, mixed actions, URL rejection, revocation, workspace and linked-channel restrictions, Expo and model history.

| Personal chat task | Correct | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: |
| Nameservers on [9105186](https://github.com/Mayank-saraswal/jacksparrow/commit/9105186fca5b33851cc591e8cb0a49dc13078c88) | 0/64 | 0 | 11.81 ms | 14.79 ms |
| Nameservers after change | 64/64 | 64 | 15.85 ms | 23.54 ms |
| Zone status before change | 64/64 | 64 | 15.50 ms | 21.56 ms |
| Zone status after change | 64/64 | 64 | 15.58 ms | 22.29 ms |

A temporary probe paired status and nameserver questions in both orders after two warm-up pairs, with English and Hinglish, ASCII and Devanagari, optional account IDs, pending and active zones, and both assignment types. Timing covered chat POST through response text with fresh conversations, local PostgreSQL, the real reader, mocked HTTP and zero model calls. The earlier nameserver questions returned no assignment. Neither the registrar nor the requested domain was contacted. Custom nameservers, actual DNS delegation, live latency and physical devices remain unverified.

### Cloudflare zone status and pause state

In a personal web or Expo chat, ask **“Cloudflare zone orchid.test ka status aur pause state batao”** or **“Show my Cloudflare zone status and pause state for orchid.test”**. An `active` zone can still be paused. If the domain appears in several accounts, the reply asks for an account ID and keeps both fields in the example. Use `Show Cloudflare status and pause state for orchid.test in account <ID>`. Never paste an API key into chat.

On 30 December 2026 Firecrawl checked Cloudflare’s [List Zones](https://developers.cloudflare.com/api/resources/zones/methods/list/), [zone status](https://developers.cloudflare.com/dns/zone-setups/reference/domain-status/) and [pause behavior](https://developers.cloudflare.com/fundamentals/manage-domains/pause-cloudflare/). The existing [Corsair reader](../src/server/plugins/cloud-read.ts) uses one Zone Read GET. The same exact zone and account must supply a known status and an explicit boolean. The [chat handler](../src/server/agent/cloud-reader.ts) withholds incomplete pairs and omits account IDs. Only a verified empty result means no match. This check cannot change a zone or confirm traffic routing.

Six unit and five integration cases failed on the original implementation. After the change, 1,391 focused [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) tests and 301 selected [chat](../tests/assistant.integration.ts) and [encrypted connection](../tests/cloud-keys.integration.ts) tests passed. Coverage includes duplicate domains, partial responses, mixed actions, revoked access, model history exclusion and refusal in workspaces, Telegram and WhatsApp.

| Local task | Correct | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: |
| Combined question on [e4211a6](https://github.com/Mayank-saraswal/jacksparrow/commit/e4211a6f4f6743783dac6653f9edc8dc3a5cf005) | 0/128 | 0 | 14.30 ms | 20.31 ms |
| Separate questions on e4211a6 | 128/128 | 256 | 35.64 ms | 52.57 ms |
| Separate questions after change | 128/128 | 256 | 34.16 ms | 52.79 ms |
| Combined question after change | 128/128 | 128 | 17.29 ms | 23.72 ms |

A temporary probe timed chat POSTs through response text, including both sequential requests for the separate questions. It checked both answers and every GET against the same synthetic fixtures, with fresh conversations, fresh local PostgreSQL per run, the real adapter, mocked HTTP and zero model calls. After two warm-up pairs, it varied all four statuses, both pause values, English and Hinglish, ASCII and Devanagari, optional account selection and both task orders. The original combined question returned a clarification. Reversing version order reproduced 128/128 combined successes after the change (17.60 ms median, 25.90 ms p95) and 0/128 before. Live latency and physical-device behavior remain unmeasured.

### Cloudflare zone pause check

In personal web or Expo chat ask **“Is Cloudflare paused for orchid.test?”** or **“Kya मुंबई.test par Cloudflare paused hai?”**. When the domain appears in multiple accounts, ask `Cloudflare account <ID> mein zone orchid.test paused hai kya?` with the 32-character account ID. Keep API keys out of chat. The account ID stays in the original question. Replies omit it.

Firecrawl checked [List Zones](https://developers.cloudflare.com/api/resources/zones/methods/list/) and [Pause Cloudflare](https://developers.cloudflare.com/fundamentals/manage-domains/pause-cloudflare/). Cloudflare reports the zone status and the optional `paused` flag separately. A paused zone uses Cloudflare for DNS only. A false flag cannot establish proxy coverage for individual records. The existing [Corsair reader](../src/server/plugins/cloud-read.ts) uses Zone Read and one filtered GET per question. It requires matching domains, verified accounts and explicit booleans. The [chat handler](../src/server/agent/cloud-reader.ts) distinguishes no match from missing evidence and never pauses or resumes a zone.

**29 December 2026 verification.** Before implementation, 20 unit and three integration checks failed. Afterward, 1,082 [parser](../src/lib/cloud-request.test.ts) and [provider](../src/server/plugins/cloud-read.test.ts) checks and 194 selected [chat](../tests/assistant.integration.ts) and [encrypted account](../tests/cloud-keys.integration.ts) cases passed. Coverage includes mixed actions, wrong accounts, missing flags, linked chats, workspaces and model history.

| Check a domain shared across two accounts | Correct | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: |
| Ask about the domain, then specify the account | 40/40 | 80 | 21.5 ms | 28.5 ms |
| Include the account in the first question | 40/40 | 40 | 11.2 ms | 13.7 ms |

After two warm-up pairs, a local probe crossed five domains, both account choices, both languages and both execution orders. Both zones were active with opposite pause flags. Timings sum chat POST through response text in fresh conversations with local PostgreSQL, the real reader, mock HTTP and zero model calls. Live latency, individual DNS record checks and comparisons with other assistants remain open.

### Counting paused Cloudflare zones

Ask **“Mere kitne Cloudflare zones paused hain?”** or **“How many of my Cloudflare zones are paused?”** in a personal web or Expo chat. For one account, ask `Cloudflare account <ID> mein kitne zones paused hain?` or `Count paused Cloudflare zones in account <ID>`. The 32-character ID stays in the original question. Keep keys out of chat. The answer omits domains and IDs. A partial count of zero covers only the first 50 zones in name order.

Firecrawl checked [List Zones](https://developers.cloudflare.com/api/resources/zones/methods/list/) and [Pause Cloudflare](https://developers.cloudflare.com/fundamentals/manage-domains/pause-cloudflare/) on 29 December 2026. A paused zone uses Cloudflare for DNS only. The [existing Corsair reader](../src/server/plugins/cloud-read.ts) makes one Zone Read request, checks distinct zone IDs, pagination and any requested account, and requires an explicit boolean for each pause flag. An active zone can still be paused. The [chat handler](../src/server/agent/cloud-reader.ts) rejects a different account or an impossible count. No settings change. Personal access follows the boundaries discussed under [personal cloud readers](#personal-cloud-readers).

Before implementation 13 unit and five integration cases failed. Then 1,100 focused [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) cases and 199 selected [chat](../tests/assistant.integration.ts) and [connection](../tests/cloud-keys.integration.ts) checks passed. Tests include missing flags, duplicate rows, an empty result, partial pages, revoked access, mixed actions, model history and refusal in workspaces and linked chats.

| Count paused zones | Correct | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: |
| Check each known domain and tally | 40/40 | 152 | 44.4 ms | 118.0 ms |
| Ask for one count | 40/40 | 40 | 13.8 ms | 19.5 ms |

A temporary probe timed chat POSTs through response text on fresh local PostgreSQL using the real adapter, synthetic accounts and mocked HTTP. After two warm-up pairs, both languages, both execution orders and both account scopes covered 1, 2, 3, 5 and 8 zones. For the baseline the probe summed sequential turns and tallied known domains outside chat. It checked the GET URLs, answer counts and absence of private identifiers. Model calls were zero. Live latency, large responses over the 128 KiB limit and exact totals beyond the first page remain unmeasured.

### Listing paused Cloudflare zones

In personal web or Expo chat, ask **“Which of my Cloudflare zones are paused?”** or **“Mere kaun se Cloudflare zones paused hain?”**. To limit the read to one account use `Cloudflare account <ID> mein kaun se zones paused hain?`. The original question can contain the account ID. Keep keys out of chat. A [count request](#counting-paused-cloudflare-zones) still omits names.

On 29 December 2026 Firecrawl verified [List Zones](https://developers.cloudflare.com/api/resources/zones/methods/list/) and [Pause Cloudflare](https://developers.cloudflare.com/fundamentals/manage-domains/pause-cloudflare/). Even an active zone can be paused. The existing [Corsair reader](../src/server/plugins/cloud-read.ts) makes one Zone Read GET in name order and checks up to 50 zones. It verifies pause flags, distinct IDs and domain names, page metadata and any selected account before returning up to five paused names. The [chat handler](../src/server/agent/cloud-reader.ts) checks scope and list size and marks partial coverage even when zero zones on that page are paused. No DNS records are fetched and no settings change. Access stays personal, following the boundaries reviewed against [Grok Bot](https://docs.grok.com/grok-bot/computer-and-apps), [Dots](https://openai.com/index/introducing-dots/) and [OpenBot](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups).

**Local verification.** Seven unit and six integration cases failed before implementation. Then 1,156 focused [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) checks and 216 selected [chat](../tests/assistant.integration.ts) and [encrypted account](../tests/cloud-keys.integration.ts) checks passed. They cover an invalid 50th zone, mismatched scope, repeated domains, mixed actions, revocation, workspace and linked chat restrictions and omission from later model prompts.

| Identify the paused domains | Correct sets | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: |
| Check each known domain | 40/40 | 152 | 73.81 ms | 199.19 ms |
| Ask for the list | 40/40 | 40 | 21.51 ms | 35.85 ms |

After two warm-up pairs a temporary probe crossed 1, 2, 3, 5 and 8 active zones with both languages, both account scopes and both execution orders. Each pair used the same synthetic inventory with zero to four paused zones. The baseline required known domains and summed sequential chat POSTs through response text. Both paths used fresh conversations, local PostgreSQL, the real adapter, mocked HTTP and zero model calls. The probe verified the returned names and each GET. Live latency and device timing remain open.

For a repeated domain, narrow the read to one account. The existing label formatter may shorten or hide a name. If the reader finds more than five paused zones, you can request [one more page](#next-five-paused-cloudflare-zones).

### Next five paused Cloudflare zones

After asking for paused names in personal web or Expo chat, send **“Agle 5 paused Cloudflare zones dikhao”** or **“Show the next 5 paused Cloudflare zones”** as the next message in the same chat within 15 minutes. The reply shows positions 6 through 10 when available. A count alone does not start a list. No new plugin or permission is required.

On 29 December 2026 Firecrawl rechecked Cloudflare’s [List Zones](https://developers.cloudflare.com/api/resources/zones/methods/list/) and [pause behavior](https://developers.cloudflare.com/fundamentals/manage-domains/pause-cloudflare/). The [reader](../src/server/plugins/cloud-read.ts) repeats the original name-ordered Zone Read GET once on request, including any account filter. It verifies the same coverage and ordered IDs, names, statuses and pause flags for up to 50 zones. The [chat handler](../src/server/agent/cloud-reader.ts) binds the one-time continuation to the user, chat, original turn, scope, answer and connection. A changed list requires a fresh request. The reader never follows a provider link or changes DNS. Names beyond ten, zones outside the first 50 and live service latency remain outside this check.

**Local verification.** Three focused unit cases and eight integration cases failed before implementation. The [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) suites then passed 1,190 checks. The [chat](../tests/assistant.integration.ts) and [encrypted connection](../tests/cloud-keys.integration.ts) suites passed 228 selected checks, including web to Expo, replay, edits, expiry, connection rotation, account isolation, count-only requests and exclusion from subsequent model prompts.

| Find all 6–10 paused names | Correct ordered lists | Mock GETs | Median | p95 |
| --- | ---: | ---: | ---: | ---: |
| First five, then check known domains after the fifth match individually | 40/40 | 200 | 114.39 ms | 230.72 ms |
| First five, then one follow-up | 40/40 | 80 | 56.87 ms | 111.23 ms |

A temporary probe on fresh local PostgreSQL used the same build, real reader and mocked HTTP for both paths. After two warm-up pairs it crossed 8–12 name-ordered active zones (all paused except positions 4 and 7) with English and Hinglish, both execution orders and both account scopes. Scoped fixtures included an extra paused zone in another account. Each path used a fresh conversation and summed sequential chat POSTs through response text. The probe checked the ordered names, scope, every GET and zero model calls. The baseline assumed a known domain inventory. These timings exclude device and provider network latency.

### Cloudflare exact zone lookup

On 27 December 2026 the existing self-hosted Corsair reader gained a direct status check in personal web and Expo chat. Ask **“Check my Cloudflare zone orchid.test”** or **“Cloudflare zone orchid.test ka status batao”**. No new registration or permission is required.

Firecrawl checked [Cloudflare List Zones](https://developers.cloudflare.com/api/resources/zones/methods/list/) and [Grok Bot account connections](https://docs.grok.com/grok-bot/computer-and-apps). The Cloudflare API accepts Zone Read and defaults the `name` filter to equality. The reader sends one GET with the lowercase domain to the fixed Cloudflare endpoint. It never contacts the named site. The connector checks the full returned name and status before shortening the display label. Empty results describe only what this connection can see. Duplicate names, a different zone, missing status or inconsistent pagination withhold the result. There is no unfiltered retry or DNS record lookup.

**Regression evidence.** Four [chat tests](../tests/assistant.integration.ts) initially failed with the new parser and the previous chat handler. The handler omitted the name, used the list heading and could display unrelated results. After wiring the lookup, 375 [parser](../src/lib/cloud-request.test.ts) and [provider](../src/server/plugins/cloud-read.test.ts) tests passed. A fresh loopback database passed all 54 selected chat and [encrypted key](../tests/cloud-keys.integration.ts) cases. These cover app names inside domains, English web and Hinglish Expo, later model context, account revocation, ambiguous bindings, mixed actions and refusal on Telegram, WhatsApp, workspace and attachment turns.

| Find a named zone’s status | Correct | Mock GETs | Zone labels displayed | Median | p95 | Max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Follow pages until found | 40/40 | 100 | 500 | 31.72 ms | 56.28 ms | 60.61 ms |
| Ask for the exact zone | 40/40 | 40 | 40 | 11.98 ms | 18.16 ms | 62.63 ms |

The local probe used `readerFixture`, the real chat POST and Cloudflare adapter, mock account binding and mocked fetch. Both modes searched the same 20 sorted synthetic zones once in each language after one warm-up per mode. Paired runs balanced order and started fresh conversations. The list used five rows per page. The probe summed POST-to-text time per task and checked each GET, target name and status. Both modes made zero model calls. This measures local handling with a fixed distribution of target positions. It excludes user think time, live Cloudflare latency and device rendering.

### Cloudflare zone status by account

When the same domain appears under distinct verified accounts, personal web and Expo chat now ask for an account ID. The reply lists neither account. Ask `Check my Cloudflare zone orchid.test in account <ID>` or `Cloudflare account <ID> mein zone orchid.test ka status batao`. Use the 32 hexadecimal characters from [Copy account ID](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/). Never paste an API key. Include the domain and ID together on each check.

Firecrawl verified [List Zones](https://developers.cloudflare.com/api/resources/zones/methods/list/) and [Grok Bot app access](https://docs.grok.com/grok-bot/computer-and-apps). The existing self-hosted Corsair [reader](../src/server/plugins/cloud-read.ts) uses Zone Read and one GET per turn with `name` and `account.id` together under the default `match=all`. Cloudflare receives both filters in the query string. The original text can appear in history and the chat title. The [chat handler](../src/server/agent/cloud-reader.ts) verifies both filters again before displaying the status or a no-match message. Neither selector appears in the scoped answer or later model prompts. Missing evidence, a wrong account, repeated rows, incomplete pages or changed access withhold the result. There is no automatic retry.

**28 December 2026 verification.** Before wiring the handler, two [chat tests](../tests/assistant.integration.ts) failed. A third reproduced the missing duplicate-account prompt. After the changes, 759 [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) cases passed. A fresh loopback database passed 116 focused cases including [encrypted bindings](../tests/cloud-keys.integration.ts) and the timing probe. Checks cover account changes, malformed IDs, mixed actions, web to Expo, model history and linked-channel refusals.

| Find one account’s zone status | Correct | Mock GETs | Model calls | Median | p95 | Max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Domain first, then domain with account ID | 40/40 | 80 | 0 | 20.01 ms | 34.60 ms | 53.74 ms |
| Domain with account ID immediately | 40/40 | 40 | 0 | 10.62 ms | 12.70 ms | 40.66 ms |

The local probe ran the real chat POST and adapter with mocked HTTP and a synthetic binding. Two accounts held the same domain with different statuses. Each mode used 20 English and 20 Hinglish tasks, balanced account choice and run order, fresh conversations and one excluded warm-up. Timings sum POST to response text for each task, excluding typing. Both paths checked every request and the exact answer. An earlier paired run during lint also passed 80/80, with p95 of 40.93 ms and 15.84 ms respectively. These measurements exclude live network and device latency and provide no cross-assistant comparison.

**Remaining gaps.** Test account selection without an identifier in the transcript. Zone status alone cannot establish website health.

### Cloudflare zones in Devanagari

On 28 December 2026 the existing personal Cloudflare reader gained direct Devanagari input on web and Expo. Try `Cloudflare zone मुंबई.test ka status batao` or `Check my Cloudflare zone दिल्ली.भारत`. The [parser](../src/lib/cloud-request.ts) checks each label before conversion. The reader sends one exact ASCII name filter, such as `xn--i1bm1ig9g.test`, through self-hosted Corsair. After verifying a match, chat uses the normalized spelling from the question. An explicit account lookup keeps the account ID filter and returns only the status. No DNS records or named sites are queried.

Firecrawl checked [List Zones and Zone Read](https://developers.cloudflare.com/api/resources/zones/methods/list/), [Cloudflare’s Punycode representation](https://developers.cloudflare.com/api/resources/dns/subresources/records/methods/list/), [WHATWG domain conversion](https://url.spec.whatwg.org/#concept-domain-to-ascii) and [Unicode IDNA processing](https://www.unicode.org/reports/tr46/). The personal scope follows the existing [Grok Bot](https://docs.grok.com/grok-bot/computer-and-apps), [Dots](https://openai.com/index/introducing-dots/) and [OpenBot](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) references. The server uses the built-in URL parser and rechecks the encoded DNS lengths.

**Local evidence.** Five [parser](../src/lib/cloud-request.test.ts) and three [chat](../tests/assistant.integration.ts) cases failed before implementation. Then 822 parser and reader checks passed. A fresh local database passed 135 selected chat and encrypted account checks plus the paired probe. The real adapter accepted equivalent `क़िला` and `क़िला` spellings and withheld a mismatched `किला` result. Tests also covered mixed scripts in one label, invisible characters, invalid lengths, extra actions, account rotation, workspace and linked-channel refusal.

| Input for the same zone | Correct | Mock GETs | Median | p95 | Max |
| --- | ---: | ---: | ---: | ---: | ---: |
| Punycode | 40/40 | 40 | 12.53 ms | 21.39 ms | 22.91 ms |
| Devanagari | 40/40 | 40 | 12.14 ms | 17.02 ms | 30.03 ms |

After two warm-ups per mode, the probe timed the local chat POST through response text in fresh conversations. It balanced English, Hinglish and execution order across ten synthetic `.test` zones. Both modes used identical mock responses in each pair, the real reader, mocked account binding and zero model calls. Each trial checked the exact GET and reply. The sample measures local handling only.

**Limits.** Each non-ASCII label accepts Devanagari letters with up to three marks per letter. Use ASCII dots between labels. Other scripts, joiners and digits within Devanagari labels remain outside this input path. Live provider behaviour and physical device timing remain unverified.

### Cloudflare zone status filters

On 27 December 2026 the existing self-hosted Corsair reader gained a status filter for personal web and Expo chat. Ask “Mere pending Cloudflare zones dikhao” to find zones awaiting activation. A page prompt such as “Show my pending Cloudflare zones page 2” keeps the filter. A new plain list starts unfiltered. Two statuses together prompt a choice without accessing the account.

Firecrawl confirmed that [List Zones](https://developers.cloudflare.com/api/resources/zones/methods/list/) accepts `initializing`, `pending`, `active` and `moved` with the existing Zone Read permission. Hedwigs sends a single GET with the filter and page, then checks every returned status. Missing or different statuses withhold the entire filtered page. An empty match list never triggers a broader read. The account binding is checked before and after the call. No DNS record access, updates, background work or extra permissions were added.

**Evidence.** The new page-two chat regression first failed because the reply omitted the filter. After the fix, 242 [parser](../src/lib/cloud-request.test.ts) and [provider](../src/server/plugins/cloud-read.test.ts) tests passed. On a fresh local database, 28 focused checks passed including [web and Expo chat](../tests/assistant.integration.ts), [encrypted Corsair bindings](../tests/cloud-keys.integration.ts) and a timing probe.

The probe timed the chat POST through response text using a mocked account binding, the actual reader and a mocked Cloudflare response over 24 numbered zones with alternating statuses. After one warm-up per mode it alternated order across 10 English and 10 Hinglish fresh conversations per mode. Success required one correctly scoped GET, five correct names and statuses, the page heading and matching third-page prompt, no private account fields and zero model calls.

| Page 2 | Correct | Median | p95 | Max | Mock GETs | Model calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All zones (6–10) | 20/20 | 14.14 ms | 25.33 ms | 47.62 ms | 20 | 0 |
| Pending (12, 14, 16, 18, 20) | 20/20 | 14.00 ms | 23.90 ms | 25.86 ms | 20 | 0 |

These small local samples leave live provider and device latency unmeasured. Each page is a fresh read, so status changes can shift results. See the [subsequent exact zone test](#cloudflare-exact-zone-lookup). Comparable cross-assistant evaluation remains open.

### Cloudflare zone pages

On 27 December 2026 we extended the existing Cloudflare reader. The catalog then contained **35** plugins. Ask “Show my Cloudflare zones page 2” or “Cloudflare ke zones ka page 2 dikhao” in personal web or Expo chat. The reply names the page and suggests the next request if more zones may be available. Each message requires its own permission check. A bare “next” never authorizes a Cloudflare read.

Firecrawl verified [List Zones](https://developers.cloudflare.com/api/zones/methods/list/) accepts Zone Read, ascending name order and a minimum page size of five. Matching the fetch size to the five displayed rows keeps zone six visible on page two. Hedwigs bounds explicit pages to 1–9999. It withholds a mismatched page, missing page number after the first page or contradictory totals. A full page without totals gets a tentative continuation hint. Zone changes between requests can shift results because each page is a fresh view.

**Local evidence.** 118 [parser](../src/lib/cloud-request.test.ts) and [reader](../src/server/plugins/cloud-read.test.ts) cases passed across the seven cloud apps. A focused run on a fresh loopback database passed 20 checks including [web and Expo](../tests/assistant.integration.ts), [encrypted Corsair bindings](../tests/cloud-keys.integration.ts) and a timing probe. The probe timed the chat POST through response text with one warm-up per page, 20 fresh conversations per page, equal English and Hinglish turns, alternating page order and one synthetic label per reply. It checked the requested page, label, next-page hint and call arguments.

| Local sample | Correct | Median | p95 | Maximum | Mock reads | Model calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Default page | 20/20 | 17.3 ms | 23.2 ms | 30.1 ms | 20 | 0 |
| Explicit page 2 | 20/20 | 15.9 ms | 20.7 ms | 23.5 ms | 20 | 0 |

An earlier 40/40 run concurrent with typechecking had a 271.5 ms page-two outlier. These small samples measure local chat routing with mocked bindings and list calls. Live Cloudflare latency, device performance, stable snapshots and comparisons with other assistants remain unmeasured.

## Developer connections

On 26 December 2026 Firecrawl checked [Grok Bot apps](https://docs.grok.com/grok-bot/apps) and the providers below. Hedwigs then registered 28 connectors, including three personal [self-hosted Corsair readers](local_development.md#self-hosted-corsair-developer-readers). Registration alone does not connect a provider. These examples cover reads only.

| Personal chat example | Result |
| --- | --- |
| “Mere GitHub repos dikhao” | [Owned repositories](https://docs.github.com/en/rest/repos/repos#list-repositories-for-the-authenticated-user) visible to the GitHub App, with visibility and last update. The public release watcher stays separate. |
| “Show my Vercel deployments” | [Recent deployments](https://vercel.com/docs/rest-api/deployments/list-deployments) with project, state and creation time for the connected installation. A canceled state alone cannot explain the cause. |
| “Mere Railway projects dikhao” | Names of [projects shared at consent](https://docs.railway.com/integrations/oauth/fetching-workspaces-or-projects). Partial GraphQL failures withhold the list. |

**Local verification.** 74 focused unit cases and 11 [chat](../tests/assistant.integration.ts) and [OAuth](../tests/connectors.integration.ts) cases passed, including existing Microsoft regressions. With synthetic inputs and a new loopback database, the developer-only setup command first registered GitHub and then added Railway and Vercel without removing GitHub or creating any user accounts. Tests exercised real Corsair encrypted storage, mocked provider exchanges, web and Expo chat, rejected mixed actions, revoked access and private-channel boundaries. No live OAuth or deployment was exercised. Next evaluate expiration, refresh and revocation with separately authorized test installations.

The [Connectors screen](../src/app/(app)/integrations/_components/integrations-list.tsx) reuses existing cards. [Keyboard access and disabled states](https://x.com/hooeem/status/2135683811614564405) informed the desktop and mobile checks, including 320 px. The three local SVGs from [Simple Icons 16.41.0](https://github.com/simple-icons/simple-icons/releases/tag/16.41.0) total 1,727 bytes under CC0. No new client dependency.

### Choosing a GitHub repository by position

In a personal web or Expo chat, ask **“Mere GitHub ke private repos dikhao”**, then **“Doosra GitHub repo dikhao”** or **“Show the second GitHub repo”**. Choose first through fifth on the most recent page as your next message within 15 minutes. After [next five](#next-five-github-repositories), second means the seventh result overall. A short page supports only its visible rows. The choice works once, even if you switch devices.

On 26 December 2026 Firecrawl checked [repository renames](https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository), [repository metadata](https://docs.github.com/en/rest/repos/repos#get-a-repository) and [GitHub App user access](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app). GitHub can redirect an old name or reassign it to a different repository. Hedwigs binds the displayed order to the account and reply using digests. The [self-hosted Corsair reader](../src/server/plugins/github-pull.ts) rechecks the selected name, owner ID, repository ID, visibility and current access before returning fresh details. It never sorts the list again to decide which item you meant.

**Evidence.** Seven [chat cases](../tests/assistant.integration.ts) failed before routing was connected. All nine selection cases then passed within 87 developer chat and connector tests using mocked providers and fresh local PostgreSQL. The web to Expo flow verified short, full and second pages across a database reconnect. An edited reply, missing row, expired choice or changed account triggered no detail call. Renames and replacements withheld details, and the next model prompt omitted the exchange. All 550 focused unit tests passed. Live installations and physical devices remain unverified.

### One owned GitHub repository

Ask **“Show my GitHub repo Orbit/Tools”** or **“Mera GitHub repo Orbit/Tools dikhao”** in personal web or Expo chat. Hedwigs returns the verified name, visibility, archive status, local update time and a link to GitHub. Use the exact owner and name. A URL, clone suffix, mixed request or missing owner cannot authorize this read.

On 26 December 2026 Firecrawl checked [Get a repository](https://docs.github.com/en/rest/repos/repos#get-a-repository), [user access tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) and [installation access](https://docs.github.com/en/rest/apps/installations#list-repositories-accessible-to-the-user-access-token). Public metadata can be read anonymously. To verify the personal connection, the [self-hosted Corsair reader](../src/server/plugins/github-pull.ts) first checks the authenticated owner and active personal installation with Metadata read permission. Selected installations must also return the same numeric repository ID. The existing limits of 60 installations and 30 selected repositories apply. The reply uses a link built from the verified name and excludes descriptions, provider URLs and credentials. Metadata alone still works. With Pull requests read permission, the reply also offers [one PR check by number](#checking-a-pr-number-after-a-repository-lookup). Neither path starts a watch.

**Evidence.** Regression cases failed before implementation in the parser, provider, display and [chat](../tests/assistant.integration.ts). After correcting the device time zone and prompt assertions, 519 focused unit tests and 78 developer chat and connector tests passed with mocked providers and fresh local PostgreSQL. The selected case used four GETs and the all-repositories case used three. An ID mismatch or an account change during lookup withheld all details. Linked chats and mixed requests made no provider calls. The exchange stayed out of the next prompt. A local render check preserved nine GitHub link destinations, including trailing underscores.

The [Grok Bot app guide](https://docs.grok.com/grok-bot/computer-and-apps), [Dots](https://openai.com/index/introducing-dots/) and [OpenBot follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) informed the personal, read-only scope. No live installation or comparative evaluation was used.

### Next five GitHub repositories

After **“Mere GitHub ke private repos dikhao”**, send **“Agle 5 GitHub repos dikhao”** or **“Next five repos”** as the next message within 15 minutes. Personal web and Expo chats can switch languages and devices. The reply keeps the original account and public, private or unfiltered selection. It shows up to five more names once. Open GitHub for anything beyond ten.

[GitHub’s repository list](https://docs.github.com/en/rest/repos/repos#list-repositories-for-the-authenticated-user) supports owner and visibility filters. Its [pagination guide](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api) explains how page size controls the results. The first read requests six entries and displays five. Page two at that size would skip the sixth. Instead the [reader](../src/server/plugins/github-pull.ts) requests up to eleven on an explicit follow-up, checks ownership, unique IDs and names, order and visibility, then compares a digest of the original six before showing entries 6–10. A changed prefix requires a fresh list. The eleventh entry only signals more results. The existing response size and time limits apply.

Firecrawl checked those sources on 26 December 2026 along with [Grok Bot](https://docs.grok.com/grok-bot/computer-and-apps), [Dots](https://openai.com/index/introducing-dots/) and [OpenBot](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) for connected app permissions and personal follow-ups. The one-use limit and verification rules are Hedwigs choices.

**Evidence.** Fifteen parser cases, two reader cases and six [chat cases](../tests/assistant.integration.ts) failed before implementation. After fixes, 498 focused unit tests and 75 developer chat and connector tests passed with mocked providers and fresh local PostgreSQL. Web to Expo preserved both filters across a database reconnect. Duplicate requests made one follow-up read for the last unfiltered repo. A replaced sixth ID, expiry, account changes before or during the read and linked channels withheld names. The next model prompt omitted the exchange. No live installation was tested.

### GitHub repository visibility filters

In personal web or Expo chat, ask **“Show my public GitHub repos”** or **“Mere GitHub ke private repos dikhao”**. Both languages accept either visibility. The list shows up to five recently updated repositories you own that the connected GitHub App can read. A sixth result indicates a partial list. The heading identifies the filter even when there are no matches.

On 26 December 2026 Firecrawl checked GitHub’s [authenticated repository list](https://docs.github.com/en/rest/repos/repos#list-repositories-for-the-authenticated-user). The [reader](../src/server/plugins/github-pull.ts) combines `affiliation=owner` with one explicit `visibility` and uses existing metadata read access. It checks the visibility string and private flag on every filtered row before showing any result. Unfiltered requests still accept the private flag alone. Conflicting or unsupported visibility metadata withholds the whole page.

**Evidence.** Nine unit cases and two chat cases initially failed. The first full suite also caught an unfiltered [Corsair caller](../tests/connectors.integration.ts) that accepts partial metadata. That contract is preserved while chat still validates every row. After the fixes, 508 focused unit tests and 70 developer [chat](../tests/assistant.integration.ts) and connector cases passed with synthetic data and mocked providers on fresh local PostgreSQL. Web and Expo each sent one scoped GET. A private sixth row in a public response withheld all names. The next model prompt omitted the exchange. Linked chats, attachments, changed accounts and mixed selectors did not expose repository data.

### GitHub rate limits on repository lists

Ask **“Show my GitHub repositories”** or **“Mere GitHub repos dikhao”** in personal web or Expo chat. When GitHub limits the request, Hedwigs explains when to ask again if GitHub supplies a usable wait time. It never retries automatically or offers a PR shortcut.

On 26 December 2026 Firecrawl verified GitHub’s [owner filter](https://docs.github.com/en/rest/repos/repos#list-repositories-for-the-authenticated-user) and [rate limit headers](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#exceeding-the-rate-limit). The [shared reader](../src/server/plugins/github-pull.ts) keeps the owner filter and applies the [PR wait rules](#github-rate-limits-during-a-pr-check) to failed list requests. A successful list still requires an array. A zero remaining quota on success does not hide the result.

**Evidence.** Two reader cases and one chat case reproduced the missing guidance. Afterward, 486 focused unit tests and 67 developer [chat cases](../tests/assistant.integration.ts) passed with mocked providers and fresh local Postgres. A web 429 without timing suggested trying later. Expo showed at least two minutes for a 403 with a 90-second wait. Changing accounts during the lookup suppressed the notice. Each request made one GET, created no task or action and kept the exchange out of the next model prompt.

### GitHub pull request status

Ask **“Show my GitHub PR Orbit/Tools#42”** or **“Mere GitHub PR Orbit/Tools#42 ka status batao”** in personal web or Expo chat. Substitute your own repository and PR number. Each question checks GitHub again and shows Open, Draft, Merged or Closed without merging, plus the last change in local time. It creates no watch, review or merge.

On 26 December 2026 Firecrawl checked [Grok Bot GitHub events](https://docs.grok.com/grok-bot/routine-triggers), [Dots app controls](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups). Hedwigs uses an explicit request and the existing self-hosted Corsair account. The [reader](../src/server/plugins/github-pull.ts) checks the [authenticated user](https://docs.github.com/en/rest/users/users#get-the-authenticated-user), their [installation and repository access](https://docs.github.com/en/rest/apps/installations#list-app-installations-accessible-to-the-user-access-token), then the [pull request](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request) against its base repository. The installation must already grant Pull requests read access, even for public PRs. Metadata alone still works for listing repositories.

**Limits.** Only personal owners qualify. The reader checks [up to 60 installations](#finding-a-personal-github-app-installation) and, for selected access, [up to 30 repositories](#finding-a-selected-github-repository) in the matching installation. It withholds status if the target falls outside those pages. All GitHub API requests share six seconds, with a 128 KiB limit per response. A response needs a current HTTP date within two minutes and no positive cache age. An old PR can still have a fresh response.

**Evidence.** Before wiring the reader, the new tests reproduced a missing status and an unsupported request reaching model fallback. Afterward 355 focused parser, reader and display tests and 54 [chat integration cases](../tests/assistant.integration.ts) passed with synthetic data on fresh local Postgres. One conversation changed from Open on web to Merged on Expo. A different base repository, stale response and 403 each withheld the earlier answer. Revocation, duplicate accounts, attachments and linked chats also withheld data. Titles, bodies and fork data stayed out of the reply. The next model prompt omitted the private exchange.

### GitHub PR change counts

Ask **“Show changes for GitHub PR Orbit/Tools#42”** or **“GitHub PR Orbit/Tools#42 mein kitni files badli?”** in personal web or Expo chat. A verified PR reply includes the current totals for changed files, lines added and lines deleted. Missing or invalid counts are unavailable. GitHub must explicitly report zero for Hedwigs to show zero. **“Dobara check karo”** refreshes the totals and compares the status and [latest commit](#comparing-the-latest-pr-commit) separately.

On 26 December 2026 Firecrawl confirmed the three fields in [GitHub’s PR detail response](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request) and the [shared access of the user and app](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app). Following the personal, read-only boundaries described above, the [self-hosted Corsair reader](../src/server/plugins/github-pull.ts) uses the existing Pull requests read grant. It makes no file-list request and returns no filenames or patches.

**Evidence.** The [display test](../src/server/agent/developer-display.test.ts) and [web-to-Expo test](../tests/assistant.integration.ts) reproduced the missing counts. The duplicate-turn test caught a misplaced status label. After the fixes, 588 focused unit tests and 103 focused integration cases passed with mocked providers and fresh local PostgreSQL. The web response showed 3 files, 173 added lines and 2 deleted lines. Expo then showed zero files, unavailable additions and zero deletions while the PR stayed open. The two reads made eight GETs in total. Live account behavior and physical devices remain unverified.

### Checking a PR number after a repository lookup

In personal web or Expo chat, open [one owned repository](#one-owned-github-repository) by name or [choose it from a list](#choosing-a-github-repository-by-position). When prompted, send **“Show GitHub PR #73”** or **“GitHub PR #42 ka status batao”** with your number as the next message within 15 minutes. If the PR reply offers a [status comparison](#comparing-a-pr-after-a-number-only-lookup), you can refresh once across devices. For any further check use the full `owner/repo#number` reference. A bare number, a list alone or a linked messaging channel cannot start this lookup.

On 26 December 2026 Firecrawl checked [GitHub’s PR endpoint](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request), [app user access](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app), [Grok Bot connected apps](https://docs.grok.com/grok-bot/computer-and-apps), [Dots read-only tools](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups). The [self-hosted Corsair reader](../src/server/plugins/github-pull.ts) requires both Metadata and Pull requests read grants at lookup and again before fetching the PR. It checks the same account and installation. A changed selected ID stops the request before PR detail. For all-repository access, the response must still match the original base repository ID, owner, name and visibility.

**Evidence.** Seven [chat cases](../tests/assistant.integration.ts) failed before routing was connected. A separate retry assertion caught “Check again” reaching the model. After fixes, 567 focused unit tests and 94 chat and connector tests passed with mocked providers and fresh local PostgreSQL. Expo requested PR 73 after web displayed example 42. Missing or revoked grants, account changes, expiry and a replacement repository withheld status. At that stage, retry requested a full reference without calling GitHub. The next model prompt omitted the exchange. No live account or physical device was used.

### Comparing a PR after a number-only lookup

After **“Show GitHub PR #73”** or **“GitHub PR #42 ka status batao”**, send **“Check again”** or **“Dobara check karo”** when prompted. This must be the next message in the same personal chat within 15 minutes of the PR reply. Hedwigs compares the status and [latest commit](#comparing-the-latest-pr-commit) once. A missing initial PR ID disables the shortcut.

On 26 December 2026 Firecrawl checked [GitHub PR fields](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request), [GitHub App access](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app), [Grok Bot app controls](https://docs.grok.com/grok-bot/computer-and-apps), [Dots read-only tools](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups). The [chat handler](../src/server/agent/personal-reader.ts) verifies the prior question and reply against the same account. The self-hosted Corsair reader checks Metadata and Pull requests read access again. The comparison requires the same installation, repository, visibility and PR identity. No background polling is added.

**Evidence.** Two display cases and seven chat cases failed before implementation. After the change, 569 focused unit tests and 102 [chat](../tests/assistant.integration.ts) and connector tests passed with mocked providers and fresh local PostgreSQL. A web repository lookup by name or position led to Open on Expo, then Merged on web across reconnects. Replay made no further call. Edited replies, expiry and revoked grants prevented a new PR detail request. Hedwigs withheld the refreshed status if visibility changed or the PR ID changed or disappeared. The next model prompt omitted the exchange. No live provider or physical device was tested.

### Checking a GitHub pull request by link

In personal web or Expo chat, try **“Check PR https://github.com/Orbit/Tools/pull/42”** or **“Is PR ka status batao https://github.com/Orbit/Tools/pull/42”** with your own PR. A bare link starts no check. You can [recheck once](#rechecking-a-github-pull-request) within 15 minutes in the same conversation.

On 26 December 2026 Firecrawl verified GitHub’s [issue and PR references](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/autolinked-references-and-urls#issues-and-pull-requests) and [pull request URL](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request). The [parser](../src/lib/developer-request.ts) accepts the canonical HTTPS path, optionally with a trailing slash. It extracts only the repository and positive PR number for the existing owner and installation checks. Hedwigs never fetches the pasted URL. Query strings, fragments, extra paths and lookalike hosts are unsupported.

**Evidence.** Both linked requests initially returned a clarification. After the change, 435 focused unit tests and 65 developer [chat integration cases](../tests/assistant.integration.ts) passed with mocked providers and a fresh local database. The web to Expo recheck showed Open then Merged and kept the exchange out of the next model prompt. A different owner stopped after the account lookup. Telegram, WhatsApp and mixed merge requests had no PR access.

### GitHub rate limits during a PR check

When GitHub limits a personal PR lookup, web and Expo chat ask you to send a new status request later with the PR link. A recheck uses up the one-time shortcut even if GitHub limits it. Hedwigs never schedules a retry or repeats the previous status.

On 26 December 2026 Firecrawl verified GitHub’s [rate limit responses](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#exceeding-the-rate-limit) and [retry guidance](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api#handle-rate-limit-errors-appropriately). The [PR reader](../src/server/plugins/github-pull.ts) accepts a fresh 429 or a fresh 403 with zero remaining quota or a positive `Retry-After`. It discards the error body. Using GitHub’s response date, it rounds the longer of the retry delay and exhausted quota reset up to whole minutes. Missing waits and waits over 24 hours get general guidance. A plain 403 keeps the existing access guidance.

**Evidence.** Six unit cases and one chat case initially failed. After the change, 483 focused unit tests and 66 developer [chat cases](../tests/assistant.integration.ts) passed with mocked providers and fresh local Postgres. A web 429 stopped at the user lookup. After a new request returned Open, an Expo recheck hit a 403 with a 90-second wait and advised at least two minutes in Hinglish. Another “Check again” made no provider call. The next model prompt omitted the exchange.

### Finding a personal GitHub App installation

If the first 30 GitHub App installations belong to other accounts, Hedwigs can check a second page for the personal owner. On 26 December 2026 Firecrawl verified GitHub’s [user installation list](https://docs.github.com/en/rest/apps/installations#list-app-installations-accessible-to-the-user-access-token) and [pagination rules](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api). Both the total and the next link must support continuing. Conflicting accounts, repeated installations and denied personal grants stop the check. A verified third page prompts a limit explanation only if all 60 entries missed. Hedwigs never requests page three of the installation list.

**Evidence.** The [web regression](../tests/assistant.integration.ts) initially reported an unavailable PR for installation 31. After the fix it showed Open. A capped Hinglish recheck on Expo and a fresh English question withheld the earlier status, organization names and total. Neither offered another recheck. The [reader test](../src/server/plugins/developer-read.test.ts) reached installation 60 and repository page three within one deadline. With mocked providers and fresh local Postgres, 409 focused unit tests and 60 developer chat cases passed. GitHub can reorder results between pages, so a missed match cannot establish revocation.

### Finding a selected GitHub repository

The same question now works when the repository is on page two or three of an owner’s selected repositories. On 26 December 2026 Firecrawl checked GitHub’s [installation repository endpoint](https://docs.github.com/en/rest/apps/installations#list-repositories-accessible-to-the-user-access-token), [pagination guide](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api) and [serial request guidance](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api). The reader fetches ten rows at a time. It requires a single `rel="next"` link for the next page of the same installation on `api.github.com` before continuing. It checks the entire matching page and stops there. One lookup uses at most seven GitHub API GETs including PR detail.

**Evidence.** The new [web and Expo case](../tests/assistant.integration.ts) first returned “status unavailable” for repository 11. After the fix, web showed Open. On “Dobara check karo”, a simulated 403 on page two prevented another PR detail request and withheld the old answer. [Reader tests](../src/server/plugins/developer-read.test.ts) reached page three, stopped before page four and verified a recheck after the same repository moved pages. Duplicate IDs or names, inconsistent totals, stale responses and ambiguous or off-site continuations stopped the lookup. In total 386 focused unit tests and 67 focused integration cases passed with mocked providers and fresh local Postgres. Separate pages can change between requests. The reader verifies the selected repository ID against the PR’s base repository.

### When a GitHub PR search reaches its limit

If GitHub confirms more pages after 30 distinct selected repositories and none matched, personal web and Expo chat explain the limit and suggest checking the PR directly on GitHub. A Hinglish recheck says “GitHub PR ka status verify nahi hua. Sirf pehle 30 selected repos check hue. PR seedha GitHub par dekho.” The answer makes no claim about where the repository is or whether access changed.

On 26 December 2026 Firecrawl verified GitHub’s [installation repository list](https://docs.github.com/en/rest/apps/installations#list-repositories-accessible-to-the-user-access-token) and [next-page links](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api). Hedwigs requires a consistent total above 30 and a valid link to page four. It stops before requesting that page or PR details. A complete miss, stale response or invalid continuation still follows the existing unavailable path.

**Evidence.** With 31 synthetic repositories, the [reader](../src/server/plugins/developer-read.test.ts) initially threw and [web chat](../tests/assistant.integration.ts) suggested checking permissions. After the fix, 394 focused unit tests and 59 developer chat cases passed with mocked providers and fresh local Postgres. Repository 30 still returned a status. A capped Expo recheck consumed the shortcut and withheld the earlier Open status, names and total. The next model prompt excluded the exchange.

### Rechecking a GitHub pull request

After **“Show my GitHub PR Orbit/Tools#42”**, reply **“Dobara check karo”** or **“Check that GitHub PR again”** when prompted. The next message in that personal conversation can refresh the status once within 15 minutes, including across web and Expo. A fresh answer reports whether the status changed and, when available, compares the [latest commit](#comparing-the-latest-pr-commit). After a failed attempt or an intervening turn, ask again with the full reference.

On 26 December 2026 Firecrawl checked the public references above and GitHub’s [user authorization](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-with-a-github-app-on-behalf-of-a-user), [installation permissions](https://docs.github.com/en/rest/apps/installations#list-app-installations-accessible-to-the-user-access-token) and [PR response fields](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request). The [chat handler](../src/server/agent/personal-reader.ts) binds the original exchange to the same Corsair account and stores only timestamps and digests after the cursor tag. The [reader](../src/server/plugins/github-pull.ts) checks current access again. Changed installations or selected repository IDs stop the read before PR detail. For all-repository grants the base repository ID is checked on detail. A missing PR ID disables the shortcut. An older update, conflicting state at the same time or reversal of a merge withholds the result.

**Evidence.** Eleven [integration cases](../tests/assistant.integration.ts) first failed at the missing prompt. Another retry initially gave a Vercel hint after a GitHub check. After both fixes 370 focused unit tests and 66 focused integration cases passed on synthetic fixtures and fresh local Postgres. Web Open became Expo Merged after a database reconnect. Two simultaneous copies of one turn made one extra lookup. Expiry, account changes, revoked access and a replacement repository with the same name withheld status. The private exchange stayed out of the next model prompt. No live GitHub accounts or event subscriptions were used.

### Comparing the latest PR commit

In personal web or Expo chat, ask **“Show my GitHub PR Orbit/Tools#42”** and then **“Dobara check karo”** within 15 minutes. **“Status wahi hai · Latest commit badal gaya”** means the PR stayed in the same state and GitHub reported a different head commit. The two snapshots cannot tell how many pushes happened or whether someone rewrote history.

On 26 December 2026 Firecrawl confirmed that [GitHub PR detail](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request) supplies `head.sha`. The separate `merge_commit_sha` can describe a test merge. Following the [app access](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) and personal follow-up boundaries above, the [reader](../src/server/plugins/github-pull.ts) derives a PR-specific digest from the existing response. The [recheck](../src/server/agent/personal-reader.ts) stores it in the one-use cursor. It adds no API call, grant or background watch. Missing or invalid commit IDs on either read allow only a status comparison. Conflicting heads at the same update time withhold the result.

**Evidence.** One [provider test](../src/server/plugins/developer-read.test.ts) and three [chat cases](../tests/assistant.integration.ts) reproduced gaps before the fix. Then 594 focused unit tests and 107 focused integration tests passed with mocked providers and fresh local PostgreSQL. A web-to-Expo refresh detected a changed head while the PR stayed open. A number-only lookup detected a merge with the same head across a reconnect. Removing the digest blocked another provider call. No live accounts or physical devices were tested.

### GitHub PR merge conflicts

Ask **“Does GitHub PR Orbit/Tools#42 have merge conflicts?”** or **“Kya GitHub PR Orbit/Tools#42 mein merge conflict hai?”** in personal web or Expo chat. Open and draft PRs show GitHub’s current conflict result. If GitHub is still checking, use **“Dobara check karo”** when prompted. The [one-time recheck](#rechecking-a-github-pull-request) can return a result even when the timestamp, commit and PR status stay the same.

On 26 December 2026 Firecrawl checked [GitHub PR detail](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request), [conflict states](https://docs.github.com/en/graphql/reference/pulls#enum-mergeablestate) and [merge requirements](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/merging-a-pull-request). The [self-hosted Corsair reader](../src/server/plugins/github-pull.ts) uses the existing REST response. Only an explicit `null` means checking. Missing or malformed `mergeable` values yield an unavailable result. A conflict-free test merge can still require reviews or CI checks. Closed and merged PRs omit the conflict line.

**Evidence.** Two [chat cases](../tests/assistant.integration.ts) first failed on the missing pending message. After the fix, 619 focused unit tests and 109 focused integration cases passed with mocked providers and fresh local PostgreSQL. Web reported a pending check despite a misleading secondary field. Expo then reported either conflicts or a clear result after reconnecting. Each pair used eight GETs with no background polling. Linked Telegram and WhatsApp chats directed users to personal chat. Live accounts and physical devices remain unverified.

### GitHub PR check runs

Ask **“Show CI checks for GitHub PR Orbit/Tools#42”** or **“GitHub PR Orbit/Tools#42 ke CI checks dikhao”** in personal web or Expo chat. A PR link works too. Use just **#42** after a [verified repository lookup](#checking-a-pr-number-after-a-repository-lookup). When prompted, **“Dobara check karo”** reads the current head again. Ordinary PR questions make no checks request.

On 26 December 2026 Firecrawl confirmed [GitHub’s Checks read permission](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps#repository-permissions-for-checks), [PR head metadata](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request) and [check runs for a commit](https://docs.github.com/en/rest/checks/runs#list-check-runs-for-a-git-reference). Following the [personal read boundaries](#comparing-a-pr-after-a-number-only-lookup), the [self-hosted reader](../src/server/plugins/github-pull.ts) requires the same installation to grant Pull requests and Checks read access. It verifies the owner, PR and same-repository head before one additional GET. Forks, missing identities and changed PRs cannot trigger that GET.

**Limits.** Results cover up to ten latest GitHub check runs for the head commit. GitHub limits this endpoint to the most recent 1,000 suites. Timeouts count as failed. Cancelled, skipped, neutral, stale and action-required runs count as other. Empty, incomplete and unverifiable results have separate messages. Pagination, inconsistent totals, duplicate IDs and mismatched commits suppress counts. The summary excludes run names, logs, legacy commit statuses and merge approval.

**Evidence.** Three [provider cases](../src/server/plugins/developer-read.test.ts) and three [chat cases](../tests/assistant.integration.ts) first failed without the CI read. Two more caught incorrect retry guidance. Then 635 focused unit tests and 114 focused integration cases passed with fresh local PostgreSQL and mocked providers. Web reported one pass, one failure and one pending run. Expo found two passes on the new commit. Revocation stopped the checks request and withheld stale results. A 75-second rate limit yielded a two-minute wait. Live installations and physical devices remain unverified.

### GitHub PR commit statuses

In personal web or Expo chat, ask **“GitHub PR Orbit/Tools#42 ke commit statuses dikhao”** or **“Show commit statuses for GitHub PR Orbit/Tools#42”**. A PR link also works. Use **#42** alone only after a [verified repo lookup](#checking-a-pr-number-after-a-repository-lookup). Send **“Dobara check karo”** as the next message within 15 minutes to read the latest commit again. “PR Status” compares the open, draft, closed or merged state. The counts below it describe the current commit only.

**Access.** On 27 December 2026 Firecrawl confirmed GitHub’s [combined status endpoint](https://docs.github.com/en/rest/commits/statuses#get-the-combined-status-for-a-specific-reference), [App permissions](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps#repository-permissions-for-commit-statuses) and [PR head fields](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request). Following the [personal read boundaries](#comparing-a-pr-after-a-number-only-lookup), the [self-hosted reader](../src/server/plugins/github-pull.ts) requires Pull requests and Commit statuses read access on the same owner installation. [Check runs](#github-pr-check-runs) use a separate grant. Only an explicit status request with a verified same-repository head makes the additional GET.

**Limits.** Each context contributes its latest result. Hedwigs counts success, failure, error and pending separately for up to ten contexts. It withholds counts for partial pages, duplicate IDs or case-insensitive context names, inconsistent combined states and mismatched repository or commit identities. Empty results have their own message. Context names, URLs, descriptions and commit hashes stay out of the answer. The result cannot establish merge readiness.

**Evidence.** Before implementation, four [unit](../src/server/plugins/developer-read.test.ts) and four [chat](../tests/assistant.integration.ts) cases failed. After the changes, 651 focused unit and 120 focused integration tests passed with mocked providers and fresh loopback PostgreSQL. Web showed one of each outcome. Expo found two successes on a new commit while the PR stayed open. Grant revocation and a replaced PR stopped the status read. A missing repo and a 75-second rate limit both preserved the requested source in retry guidance. Live installations and physical devices remain unverified.

### Rechecking CI on the same GitHub commit

Ask **“Show CI checks for GitHub PR Orbit/Tools#42”** or **“GitHub PR Orbit/Tools#42 ke commit statuses dikhao”**. In the same personal chat, reply **“Dobara check karo”** or **“Check again”** within 15 minutes. If a pending check finishes while the PR stays open on the same commit, the reply can say **“PR Status wahi hai · Latest commit wahi hai”** followed by **“CI check counts badal gaye”** and the fresh counts.

**What changes.** On 27 December 2026 Firecrawl confirmed GitHub’s [PR head](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request), [latest check runs](https://docs.github.com/en/rest/checks/runs#list-check-runs-for-a-git-reference) and [combined commit status](https://docs.github.com/en/rest/commits/statuses#get-the-combined-status-for-a-specific-reference). The [personal reader](../src/server/agent/personal-reader.ts) compares the four counts for the requested source even at the same PR timestamp. It adds an optional digest to the existing one-use [PR recheck](#rechecking-a-github-pull-request). This keeps the [connected account](https://docs.grok.com/grok-bot/computer-and-apps), [read-only access](https://openai.com/index/introducing-dots/) and [personal follow-up](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) boundaries without another provider call.

**Limits.** Both reads must be complete for the same verified commit. A verified empty page counts. New commits, missing prior digests, partial results and revoked access suppress the comparison. Unchanged counts can hide individual jobs swapping outcomes. No per-job history, background monitoring or merge recommendation.

**Evidence.** Six [chat regressions](../tests/assistant.integration.ts) first failed on missing comparisons. Then 651 focused unit tests and 129 focused integration tests passed with mocked providers and fresh local PostgreSQL. Web to Expo caught a pending check becoming successful and an error becoming a failure while the combined state stayed failed. Swapped outcomes with equal counts produced “wahi hain” for both sources. Number-only PR tests covered empty, incomplete and revoked reads. Live installations and physical devices remain unverified.

### GitHub checks and commit statuses together

Ask **“Show CI checks and commit statuses for GitHub PR Orbit/Tools#42”** or **“GitHub PR Orbit/Tools#42 ke CI checks aur commit statuses dikhao”** in personal web or Expo chat. Both orders work. A PR link or a [scoped PR number](#checking-a-pr-number-after-a-repository-lookup) also works. The two lines stay separate because the same CI service can report through both APIs. “Dobara check karo” [compares each source once](#rechecking-ci-on-the-same-github-commit) for the same verified commit.

**Access and limits.** On 27 December 2026 Firecrawl confirmed GitHub’s [PR head](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request), separate read permissions for [Checks](https://docs.github.com/en/rest/checks/runs#list-check-runs-for-a-git-reference) and [Commit statuses](https://docs.github.com/en/rest/commits/statuses#get-the-combined-status-for-a-specific-reference), and [serial request and retry guidance](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api). The [self-hosted reader](../src/server/plugins/github-pull.ts) verifies one owner installation and PR, then makes at most one GET per granted source under the same six-second deadline. Each source retains its ten-result limit. A missing grant or incomplete page gets its own explanation alongside any verified result. A rate limit stops the whole read and tells you when to retry if GitHub provides a wait. Transport and authorization errors withhold the response. Counts do not establish merge readiness.

**Evidence.** Seven parser cases, nine provider and display cases and five chat cases failed before the corresponding changes. Afterward 672 focused unit and 136 focused integration tests passed with mocked providers and fresh loopback PostgreSQL. The [web-to-Expo tests](../tests/assistant.integration.ts) saw one pending check pass while commit status counts stayed unchanged. Revoking either grant skipped that endpoint. An incomplete initial checks page left the other comparison intact. Tests also covered private prompt history, linked channels, missing repository context and a 75-second rate limit. Live installations and physical devices remain unverified.

### Is the GitHub PR still failing?

Ask **“Show CI checks and commit statuses for GitHub PR Orbit/Tools#42”**, then **“Ab bhi fail ho raha hai?”** or **“Is it still failing?”** in the same personal web or Expo chat. Use the next message within 15 minutes. The [self-hosted Corsair reader](../src/server/agent/personal-reader.ts) rechecks the same account, installation and PR once. A checks-only or statuses-only question stays within that source. At least one original source must have a complete result, which may be a verified empty page. An ordinary PR or Vercel conversation gives the phrase no authority to read an app.

**How to read the answer.** On 27 December 2026 Firecrawl checked GitHub’s [check conclusions](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/about-status-checks) and [commit status rules](https://docs.github.com/en/rest/commits/statuses#get-the-combined-status-for-a-specific-reference). A verified failed or timed-out check, or a failure or error status, establishes a failure on the latest commit. A pass requires a complete, nonempty set of successes from every requested source. Otherwise the [answer](../src/server/agent/developer-display.ts) explains the uncertainty and shows each source separately. Counts cannot identify a particular failed job or establish merge readiness.

**Evidence.** Six parser cases, two display tests and six chat regressions failed before the respective fixes. Afterward 687 focused unit and 144 focused integration tests passed with mocked providers and fresh local PostgreSQL. [Web and Expo](../tests/assistant.integration.ts) covered recovery, a new commit, revoked access, partial results, an empty result after a number-only PR lookup, one-use scope and prompt privacy. Live installations and physical devices remain unverified.

### Did all requested GitHub CI results pass?

After a personal PR CI read, ask **“Kya ab sab pass ho gaye?”** or **“Did they all pass?”** as the next message within 15 minutes. Web and Expo show this suggestion when every requested source returned a complete page. The [reader](../src/server/agent/personal-reader.ts) uses the same single-use [PR scope](#is-the-github-pr-still-failing) and checks permissions again. “All” covers only the requested sources on the latest PR commit. It cannot add another source, rerun jobs or approve a merge.

**Decision rule.** On 27 December 2026 Firecrawl checked GitHub’s [latest check runs](https://docs.github.com/en/rest/checks/runs#list-check-runs-for-a-git-reference), [conclusions](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/about-status-checks) and [commit status rules](https://docs.github.com/en/rest/commits/statuses#get-the-combined-status-for-a-specific-reference). A verified failure takes priority. Otherwise an empty, incomplete or inaccessible source, or a skipped, neutral or other inconclusive check, prevents confirmation. If only successes and pending results remain, the [reply](../src/server/agent/developer-display.ts) calls out pending work. Every source must have at least one result and all must succeed to confirm a pass.

**Evidence.** Eight new [chat cases](../tests/assistant.integration.ts) failed before the reader recognized the new intent. With mocked providers and fresh local PostgreSQL, 705 focused unit and 153 integration tests passed. They cover recovery, pending checks, a partial page after a number-only lookup, revoked permissions, one-use access and prompt privacy. Ordinary PR and Vercel conversations triggered no provider reads. Live accounts and physical devices remain unverified.

### Rechecking only the original PR commit

Ask **“Show CI checks and commit statuses for GitHub PR Orbit/Tools#42”** in personal web or Expo chat. In the next message within 15 minutes ask **“Ussi commit par sab pass hue?”** or **“Is it still failing on that commit?”**. This uses the previous reply once. Ordinary [CI questions](#did-all-requested-github-ci-results-pass) still follow the latest commit.

The [personal reader](../src/server/agent/personal-reader.ts) requires a verified page for every original source. The [GitHub reader](../src/server/plugins/github-pull.ts) checks every requested grant before repository selection and verifies the installation, repository, PR and original head before either CI request. If the head changed, is missing or belongs to a fork, it stops. Each allowed read uses the verified SHA. A push after the PR lookup cannot redirect that read to another commit.

**Evidence.** On 27 December 2026 Firecrawl confirmed GitHub’s [PR head](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request), separate [Checks](https://docs.github.com/en/rest/checks/runs#list-check-runs-for-a-git-reference) and [Commit statuses](https://docs.github.com/en/rest/commits/statuses#get-the-combined-status-for-a-specific-reference) read permissions and [serial request guidance](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api). Eleven parser cases, two provider tests and five chat cases failed before the corresponding fixes. Then 734 focused unit and 162 integration tests passed with mocked providers and fresh loopback PostgreSQL. [Web-to-Expo tests](../tests/assistant.integration.ts) recorded six GETs on a matching combined request, four after a new push, two after a revoked status grant and zero after an incomplete initial page. Only the matching case reached the two CI endpoints. Live accounts and physical devices remain unverified.

### One private CI update

After a complete GitHub PR check, send **“Recheck CI on this commit in 5 minutes”** or **“Isi commit ka CI 5 minute baad check karo”** as the next message within 15 minutes. The [worker](../src/server/agent/ci-recheck.ts) can post one reply in that personal web or Expo conversation. Cancel there with **“Cancel CI recheck”** or **“CI recheck cancel karo”**. Cancellation during a read discards the late reply. Reopen the chat to see the result.

The [reader](../src/server/agent/personal-reader.ts) consumes the verified reply once with the task creation transaction. Only one check can be active per chat. The worker recovers the original request using the consent message ID and verifies the account and snapshot again. It uses the original CI sources and stops before CI if the PR head or a required permission changed. The task expires 15 minutes after its due time. A worker recovering a lost lease cannot repeat the read. The task stays out of Activity, model context and [linked delivery](../src/server/agent/goals.ts).

On 27 December 2026 Firecrawl confirmed [GitHub’s guidance on polling and serial requests](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api). This is a single delayed read through self-hosted Corsair. The design borrows account limits from [Grok Bot](https://docs.grok.com/grok-bot/computer-and-apps), read-only app access from [Dots](https://openai.com/index/introducing-dots/) and personal follow-ups from [OpenBot](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups).

**Evidence.** Before routing, three Expo cases returned the generic chat reply. With mocked providers, 751 focused unit and 175 integration tests passed on a fresh local database. Thirteen [timed CI cases](../tests/assistant.integration.ts) include consent near the deadline, cancellation before and during a read, duplicate wakes, lease recovery and private delivery with a linked Telegram account. Combined checks made six GETs on a matching head, four on a moved head, two after a revoked grant and zero on a changed account. No linked event was created.

### Private CI recheck status

Ask **“CI recheck status”** or **“CI recheck ka status batao”** in the same personal web or Expo chat. The [status lookup](../src/server/agent/ci-recheck.ts) selects the most recently scheduled check, even if an older one was cleaned up later. It gives the scheduled time in the current chat’s time zone, says when a due check is waiting or running, and confirms whether a reply arrived. A posted reply can also report a permission change. Only the original reply contains CI results.

If the worker never starts, the chat reports a missed check at the deadline even before cleanup. The [sweep](../src/inngest/jobs/assistant.ts) records expiry separately from cancellation. Older canceled records without an expiry marker still appear as canceled. Asking for status leaves the task unchanged and makes no GitHub request. The [worker reader](../src/server/agent/personal-reader.ts) requires the original scheduling command before accessing GitHub.

**Research.** On 27 December 2026 Firecrawl retrieved [Grok Bot run history](https://docs.grok.com/grok-bot/skills-routines-and-automations), [Dots read-only access](https://openai.com/index/introducing-dots/), [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups), [Inngest scheduled functions](https://www.inngest.com/docs/guides/scheduled-functions) and [GitHub’s guidance on avoiding polling](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api). Hedwigs uses the existing worker and local task state.

**Evidence.** Seven new parser cases and two integration cases failed before the changes. Then 766 focused unit and 177 integration tests passed with mocked providers and fresh loopback PostgreSQL. The 15 [timed CI cases](../tests/assistant.integration.ts) cover a missed deadline before and after cleanup, stale wakes, cancellation, lost leases, private delivery, and a status question substituted for scheduling consent. The missed check produced zero provider calls, runs or delivery events.

### When a CI update arrives between turns

In personal web or Expo chat, ask **“Woh reminder abhi bhi active hai kya?”** after a reminder confirmation, even if a delayed CI result arrived in between. A job alert clarification such as **“Pune removal”** also keeps its original posting and alert. The original 15-minute deadline still applies.

The [worker](../src/server/agent/ci-recheck.ts) marks new deliveries in server-only message metadata. The [follow-up lookup](../src/server/agent/follow-up.ts) skips only those assistant messages for these read-only flows and [explicit slot checks](#checking-a-calendar-slot-after-a-ci-update). An ordinary reply, a manual CI status question or an older unmarked result still interrupts the exchange. Actions, GitHub rechecks and “Show more” cannot use the marker to reach back to an earlier target. [Model history](../src/server/agent/context.ts) excludes marked results before selecting recent messages and the rolling summary. The chat transcript retains the result.

**Research.** On 27 December 2026 Firecrawl retrieved [Grok Bot run history](https://docs.grok.com/grok-bot/skills-routines-and-automations), [Dots background reads](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups). The lookup uses [PostgreSQL ordering](https://www.postgresql.org/docs/current/queries-order.html) and [Prisma query parameters](https://www.prisma.io/docs/orm/prisma-client/using-raw-sql/raw-queries) to keep the original message order and match the marker independently of reply text.

**Evidence.** Before the fix, Expo could not verify the reminder and the job choice fell through to generic chat. Then 47 focused [integration tests](../tests/assistant.integration.ts) passed with fresh loopback PostgreSQL and mocked providers. A real worker wake kept the original reminder unchanged and used only the six expected GitHub GETs. A manual interruption, an expired reminder reference and an attempted cancellation all stopped. Neither the private job selection nor the CI result appeared in the prompt or rolling summary.

### Checking a calendar slot after a CI update

After Hedwigs shows two slots on the web, you can ask **“Dusra slot abhi bhi free hai?”** in the same personal chat on Expo even if a scheduled GitHub CI result arrived in between. The [calendar handler](../src/server/agent/calendar-range.ts) checks just the displayed interval once. It keeps the original account, time zone, working hours checks and deadline. The update cannot extend the 15-minute window.

An explicit availability question can resume the offer. After a conflict you can also [ask for another slot](#finding-another-slot-after-a-ci-update). A hold request, “Second”, “AM” or a bare time range after the notice cannot resume it. Hedwigs asks for fresh slots and leaves a separate reminder’s own AM/PM choice available. Linked chats still require an immediate reply.

**Research.** On 27 December 2026 Firecrawl retrieved the [Google Calendar authorization guide](https://developers.google.com/workspace/calendar/api/auth) and [FreeBusy query reference](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query). The existing read uses the start and end of the chosen slot on the primary calendar. It needs no additional permission.

**Evidence.** Before the fix the Expo recheck lost the slot and “Second” reached the model. Then 43 focused [integration tests](../tests/assistant.integration.ts) passed with fresh loopback PostgreSQL and mocked providers. A real worker wake and client reconnect preserved the 9:30–10:00 AM slot. The recheck made one FreeBusy request, with no repeat read, model call, draft or booking. An identical unmarked notice, a manual status question and the original expiry all blocked the recheck.

### Finding another slot after a CI update

Suppose the second slot in a 9 AM–noon search is now busy. Even if a scheduled GitHub CI result arrives next, you can ask **“Koi aur slot batao”** in the same personal web or Expo chat. The [calendar handler](../src/server/agent/calendar-range.ts) skips only marked worker notices for this explicit request. It excludes both displayed slots and checks at most two remaining intervals within the original window and current working hours. The original account and deadline still apply.

“Find another slot after 11” asks for AM or PM. If a second notice arrives, “11 AM” alone cannot answer the old prompt. A hold also needs an immediate reply to an offer. Telegram and WhatsApp continue to require an uninterrupted exchange.

**Research.** On 27 December 2026 Firecrawl retrieved [Grok Bot run history](https://docs.grok.com/grok-bot/skills-routines-and-automations), [Dots read-only background work](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups). The search uses [Google Calendar FreeBusy bounds](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) with the existing [availability permission](https://developers.google.com/workspace/calendar/api/auth).

**Evidence.** Three new cases failed before the change. Then 80 focused [integration tests](../tests/assistant.integration.ts) passed with fresh loopback PostgreSQL and mocked providers. After a real worker wake and Expo reconnect, the replacement search read only 10 AM–noon, offered 10:00–10:30 AM and made no repeat read, model call, draft or booking. A request for 11:30 AM–2 PM stopped at noon. Unmarked interruptions and expiry blocked the search.

### When a newer message arrives during a calendar search

In personal web and Expo chats, a slow availability search can finish after a newer request. The [chat handler](../src/server/agent/runtime.ts) returns a temporary notice to the older request in English or Hinglish. It leaves the newer conversation and its follow-up options intact, even when the older read fails. A scheduled GitHub CI update can still arrive during the search. You can then ask **“Ye naya slot abhi bhi free hai?”** about the replacement.

The [save check](../src/server/agent/context.ts) runs after the provider returns. It briefly locks the personal conversation, then checks that the original request is still the sole latest interactive message before saving the reply and summary together. Only assistant messages carrying the worker’s delivery marker are ignored. A pending user message, an unmarked notice or a timestamp tie stops the save. Existing drafts and linked channel behavior are unchanged.

**Research.** On 27 December 2026 Firecrawl retrieved [Grok Bot run history](https://docs.grok.com/grok-bot/skills-routines-and-automations), [Dots background reads](https://openai.com/index/introducing-dots/), [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) and [Google FreeBusy](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query). The database check uses PostgreSQL [row locks](https://www.postgresql.org/docs/current/explicit-locking.html), a fresh [Read Committed snapshot](https://www.postgresql.org/docs/current/transaction-iso.html) and [WITH TIES](https://www.postgresql.org/docs/current/sql-select.html) to avoid picking a winner from equal timestamps.

**Evidence.** Both late-result cases failed before the fix. Then 86 focused [integration tests](../tests/assistant.integration.ts) passed with fresh loopback PostgreSQL and mocked providers. After a newer search, only its 9:30–10:00 AM slot was rechecked. In a separate case a real CI worker wake during an Expo read preserved the 10:00–10:30 AM replacement for one exact web recheck. Neither case created a draft or called the model.

**Remaining gap.** Test a slow Vercel deployment lookup that finishes after a newer project lookup. Verify that “Check again” can only refer to the newer project. Live providers and physical devices remain unverified.

### Vercel deployment state

Ask **“Show my failed Vercel deployments”** or **“Meri Vercel ki cancelled deployments dikhao”** in personal web or Expo chat after [connecting Vercel](local_development.md#self-hosted-corsair-developer-readers). The first request selects `ERROR`. The second selects `CANCELED`. The reader also understands `BLOCKED`, `BUILDING`, `INITIALIZING`, `QUEUED` and `READY` individually. A plain list still shows recent deployments across states.

Firecrawl checked [Grok Bot apps](https://docs.grok.com/grok-bot/apps) and [Vercel's list API](https://vercel.com/docs/rest-api/deployments/list-deployments) on 26 December 2026. The [reader](../src/server/plugins/developer-read.ts) sends one state with the existing installation's team when present. This finds matching entries even when the latest six deployments overall have other states. A provider error or a mismatched row, including the sixth overflow row, withholds the entire page. Hedwigs never retries without the requested filter.

**Evidence.** Two new [display tests](../src/server/agent/developer-display.test.ts) first reproduced a missed mismatch and a missing state label on empty pages. Both passed after the fix. Nine focused [chat](../tests/assistant.integration.ts) and [OAuth](../tests/connectors.integration.ts) cases passed on fresh local Postgres with mocked providers. The same conversation switched from failed on web to canceled on Expo and back to an empty failed list without leaking earlier names. Negations, multiple states, project filters and redeploy requests granted no read or draft.

### Why Vercel canceled the latest deployment

Ask **“Why was my latest Vercel deployment canceled?”** or **“Mera latest Vercel deployment cancel kyu hua?”** in personal web or Expo chat. Hedwigs checks the newest deployment visible to the connected Vercel installation across projects and branches. If a newer build is ready, you see its project, state and local creation time. A request to fix or redeploy grants no access.

For a cancellation, Hedwigs compares the [deployment detail](https://vercel.com/docs/rest-api/deployments/get-a-deployment-by-id-or-url) with the [list entry](https://vercel.com/docs/rest-api/deployments/list-deployments). Only Vercel’s exact Ignored Build Step help link triggers an explanation. Vercel [skips a build on exit code 0](https://vercel.com/docs/project-configuration/project-settings#ignored-build-step). The link identifies the step. It cannot establish which command ran, what environment values were set or whether a release is safe. An unknown link leaves the reason unverified.

**Evidence from 26 December 2026.** Firecrawl checked the Vercel references and [Grok Bot’s app access model](https://docs.grok.com/grok-bot/computer-and-apps). The [OpenAPI schema](https://openapi.vercel.sh/) describes the optional `errorLink` field. A separate read-only [deployment check](https://vercel.com/mayanks-projects-5405b8b5/jacksparrow/EutSy6YoQRDMShfTN4NWEnukdY7n) showed this marker alongside the Ignored Build Step cancellation. The [reader](../src/server/plugins/developer-read.ts) never opens that link or fetches logs.

130 focused unit cases and 11 [chat](../tests/assistant.integration.ts) and [OAuth](../tests/connectors.integration.ts) cases passed with mocked providers and fresh local Postgres. The web and Expo sequence made seven GET requests across four questions. A mismatched ID withheld all details, a later READY deployment required only one request, and provider error text stayed out of replies and model history. The [adapter tests](../src/server/plugins/developer-read.test.ts) also reject conflicting ownership, project and time evidence.

### Vercel deployments for one project

In personal web or Expo chat, name the project on each request. The same connected Vercel account can have newer deployments for other apps.

| Ask | What Hedwigs checks |
| --- | --- |
| “Show my failed Vercel deployments for project orchid-web” | The latest `ERROR` entries for `orchid-web` only. |
| “Mere project orchid-web ke Vercel deployments dikhao” | Recent deployments for that project in all states. |
| “Mere project orchid-web ka latest Vercel deployment cancel kyu hua?” | The newest deployment of that project across all branches. A READY result stops the lookup. Only a matching CANCELED result can trigger a detail read. |

On 26 December 2026 Firecrawl checked [Grok Bot app access](https://docs.grok.com/grok-bot/computer-and-apps), [Vercel project names](https://vercel.com/docs/project-configuration/general-settings#project-name) and [Vercel's list API](https://vercel.com/docs/rest-api/deployments/list-deployments). The API accepts a name in `projectId`. The [chat parser](../src/lib/developer-request.ts) accepts 1–100 lowercase ASCII letters and digits with single internal hyphens or underscores. It excludes dots, URLs and the `prj_` ID prefix to avoid ambiguous selections. An unsupported name or mixed action never authorizes a wider list.

**Local evidence.** Two [display regressions](../src/server/agent/developer-display.test.ts) reproduced the missing project on empty results and acceptance of an unrelated project. Both passed after the fix. 154 focused unit cases and 12 [chat](../tests/assistant.integration.ts) and [OAuth](../tests/connectors.integration.ts) cases passed using mocked providers and fresh local Postgres. A mismatched sixth entry withheld the entire list. A different project's cancellation triggered no detail request. The selected name stayed out of the next model prompt.

### Vercel production and preview deployments

Use one environment per request in personal web or Expo chat. Mention a project to narrow the results further. Without a project the reader looks across the connected installation.

| Example | Expected result |
| --- | --- |
| “Show my failed production Vercel deployments for project orchid-web” | Only production builds in the ERROR state for that project. |
| “Show my Vercel preview deployments” | Preview deployments across authorized projects. |
| “Mere project orchid-web ka latest preview Vercel deployment cancel kyu hua?” | Check the newest preview of that project across all states. A more recent production build cannot supply the answer. |

Firecrawl checked [Grok Bot app connections](https://docs.grok.com/grok-bot/computer-and-apps), [Vercel's environment options](https://vercel.com/docs/cli/list), the [CLI query](https://github.com/vercel/vercel/blob/1171826449869b98c484b5932583f70cace3f924/internals/cli-core/src/commands/list/index.ts#L213-L215), [list filters](https://vercel.com/docs/rest-api/deployments/list-deployments) and [deployment fields](https://vercel.com/docs/rest-api/deployments/get-a-deployment-by-id-or-url) on 26 December 2026. The [reader](../src/server/plugins/developer-read.ts) sends the requested target with the original filters. It checks each response against that target. A production build marked READY can still be waiting for promotion, so the answer leaves traffic unverified.

**Local verification.** Two [display tests](../src/server/agent/developer-display.test.ts) reproduced a missing environment on empty results and acceptance of mismatched evidence. Both passed after the change. 175 focused unit cases and 13 [chat](../tests/assistant.integration.ts) and [OAuth](../tests/connectors.integration.ts) cases passed with mocked providers and fresh local Postgres. One conversation switched from a production error list on web to a preview cancellation on Expo. A conflicting production detail then withheld the explanation. Those three requests made five provider GETs and created no draft.

**Remaining gaps.** Use the [exact deployment ID](#vercel-production-promotion) for production promotion evidence. Lists, custom environments and current traffic still need separate verification. Manual and superseded cancellations still need distinct provider evidence.

### Vercel deployments on one branch

In personal web or Expo chat, use the existing read-only Vercel connection. Include a project to distinguish branches with the same name across apps. Repeat the branch on each new question. A prompted [latest deployment recheck](#comparing-the-latest-vercel-deployment) preserves the branch.

| Ask | What Hedwigs checks |
| --- | --- |
| “Show my failed preview Vercel deployments for project orchid-web on branch feat/Fix-42” | Recent ERROR deployments on that exact branch and project in preview. |
| “Mere project orchid-web ki branch main ka latest Vercel deployment cancel kyu hua?” | The newest build on that project's main branch across states. Only CANCELED can trigger the detail lookup. |
| “Meri branch main ke Vercel deployments dikhao” | Deployments from main across projects visible to the connected installation. |

**Research via Firecrawl on 26 December 2026.** [Grok Bot app connections](https://docs.grok.com/grok-bot/computer-and-apps) are tied to the signed-in account. Vercel's [branch filter](https://vercel.com/docs/rest-api/deployments/list-deployments) can match any of six fields. The [Corsair reader](../src/server/plugins/developer-read.ts) requires at least one documented ref and exact agreement across all supplied refs on every row, including the sixth. For a cancellation it requests [Git details](https://vercel.com/docs/rest-api/deployments/get-a-deployment-by-id-or-url) on the same deployment and checks the branch again. It never widens the query or opens logs.

**Local verification.** Before the fix, five new unit cases and a [web and Expo conversation](../tests/assistant.integration.ts) reproduced missing support or unchecked branch data. The final focused run passed 292 unit and 19 integration cases with mocked providers, synthetic accounts and a fresh local PostgreSQL database. Four turns made six deployment GETs. A newer `feat/fix-42` could not supply evidence for `feat/Fix-42`. A READY result on main stopped the lookup. Conflicting detail metadata withheld the explanation. No draft or task was created and the next model prompt omitted these reads. A separate regression verified that `feat/onedrive` selects only Vercel while a mixed app request grants no read.

**Limits.** The [parser](../src/lib/developer-request.ts) accepts a subset of [Git branch names](https://git-scm.com/docs/git-check-ref-format) up to 100 ASCII characters. Use letters or digits at both ends of each slash-separated component. Internal dots, hyphens and underscores are supported with restrictions. No live installation or physical device was tested.

### Vercel deployments for a commit

In personal web or Expo chat, replace `<SHA>` with the full 40-character Git commit ID. One commit can appear on several branches. Add the branch to check a particular deployment history.

| Ask | What Hedwigs checks |
| --- | --- |
| “Show my Vercel deployments for project orchid-web for commit <SHA>” | Matching builds across branches, with a branch label where verified and displayable. |
| “Mere project orchid-web ke commit <SHA> ka latest Vercel deployment cancel kyu hua?” | Newest matching deployment across states. READY ends the lookup even if an older deployment was canceled. |
| “Why was my latest preview Vercel deployment for project orchid-web on branch feat/Fix-42 for commit <SHA> canceled?” | Only a matching CANCELED deployment can trigger a detail check for the Ignored Build Step. |

**Research via Firecrawl on 26 December 2026.** [Grok Bot's connected apps](https://docs.grok.com/grok-bot/computer-and-apps) use account permissions. Hedwigs reuses the existing personal self-hosted Corsair connection. [Git](https://git-scm.com/docs/gitrevisions) allows abbreviations when unique. Hedwigs requires the full ID because a deployment page cannot establish that uniqueness. Vercel's [list filter](https://vercel.com/docs/rest-api/deployments/list-deployments) matches any of six SHA fields. The [reader](../src/server/plugins/developer-read.ts) requires agreement across all supplied SHA fields on every row and the [cancellation detail](https://vercel.com/docs/rest-api/deployments/get-a-deployment-by-id-or-url). It compares branch names case-sensitively, including names omitted from display. It never fetches build logs or retries with wider filters.

**Local verification.** Four unit and two integration cases initially failed on the missing commit support. Review also reproduced a conflicting hidden branch and an incorrect OneDrive clarification for a short SHA on `feat/onedrive`. The final focused run passed 310 unit and 21 integration cases with mocked providers and fresh local PostgreSQL. In [four web and Expo turns](../tests/assistant.integration.ts), six GETs distinguished READY on main from CANCELED on feat/Fix-42 for the same commit. A conflicting detail withheld the answer. No draft or task was created. The next model prompt omitted the commit and results.

**Limits.** Multiple deployments can share a branch and commit. Use a [deployment ID](#one-vercel-deployment-by-id) to distinguish them. No live OAuth account or physical device was tested.

### One Vercel deployment by ID

In personal web or Expo chat, replace the example ID with the full case-sensitive `dpl_` ID from Vercel. Include a project name for an extra check.

| Ask | What Hedwigs checks |
| --- | --- |
| “Show my Vercel deployment dpl_Ready for project orchid-web” | Project, build state and creation time for that ID, even if a newer deployment exists. READY alone cannot verify production traffic. |
| “Mera Vercel deployment dpl_Old ka status batao” | The same lookup without a project filter, still restricted to the connected owner. |
| “Mere project orchid-web ka Vercel deployment dpl_Old cancel kyu hua?” | A CANCELED build gets an explanation only when the detail links to Vercel's Ignored Build Step. Other causes stay unverified. |

**Research on 26 December 2026.** Firecrawl retrieved [Grok Bot's account-bound apps](https://docs.grok.com/grok-bot/computer-and-apps), Vercel's [installation tokens](https://vercel.com/docs/integrations/create-integration/short-lived-access-tokens), [team scope](https://vercel.com/docs/integrations/create-integration/vercel-api-integrations) and [deployment lookup](https://vercel.com/docs/rest-api/deployments/get-a-deployment-by-id-or-url). Vercel's [OpenAPI schema](https://openapi.vercel.sh/) shows that a public response can include team and project objects. The [self-hosted Corsair reader](../src/server/plugins/developer-read.ts) requires the owner response with a project ID and an owner ID matching the installation's team or personal user. It makes one detail GET per authorized lookup. It never opens deployment URLs or logs, retries with a broader list, or redeploys.

**Local verification.** Four unit and two integration cases reproduced missing support. The [web and Expo regression](../tests/assistant.integration.ts) distinguished two builds with the same project, branch and commit. Four valid lookups and four rejected responses made eight exact GETs. Mismatched ID, project, owner and HTTP 403 withheld details. An unsupported ID question made no read. No task or draft was created, and the next model prompt omitted the IDs and results. The test checks the device and web time zones independently. The final focused run passed 346 unit and 23 integration cases with synthetic accounts, mocked providers and fresh local PostgreSQL.

**Limits.** No live OAuth installation or physical phone was exercised. The reader requires the actual deployment ID.

### Vercel production promotion

In personal web or Expo chat, replace the example ID with the exact deployment ID. Ask “Was my Vercel deployment dpl_Ready for project orchid-web promoted to production?” or “Kya mera Vercel deployment dpl_Old production pe promote hua hai?” The existing self-hosted Corsair connection reads one deployment. Commands to promote a build make no request.

| Vercel evidence | What the answer establishes |
| --- | --- |
| STAGED | The ready build is waiting for production traffic. |
| ROLLING | Vercel reports a partial rollout. No percentage is inferred. |
| PROMOTED | Vercel promoted the build at some point. A newer build may have taken over. |
| No verified stage | The build state is shown. Promotion remains unverified. |

**Research on 26 December 2026.** Firecrawl retrieved [Grok Bot's account-bound apps](https://docs.grok.com/grok-bot/computer-and-apps), the [Vercel deployment API](https://vercel.com/docs/rest-api/deployments/get-a-deployment-by-id-or-url), [staged deployments](https://vercel.com/docs/deployments/promoting-a-deployment) and [rolling releases](https://vercel.com/docs/rolling-releases). The [Vercel OpenAPI schema](https://openapi.vercel.sh/) documents that `readySubstate` can remain PROMOTED after another deployment takes production. The [reader](../src/server/plugins/developer-read.ts) checks the owner, ID and project before accepting the three documented values on a READY production deployment without a custom environment. Lists and aliases cannot supply this evidence.

**Local verification.** Three unit cases and a [web and Expo conversation](../tests/assistant.integration.ts) first reproduced missing stage information. A follow-up regression covered BUILDING and CANCELED answers. The final focused run passed 358 unit and 24 integration cases using synthetic accounts, mocked providers and fresh local PostgreSQL. Four questions made four detail GETs. Two builds of one commit showed different stages. Rechecking the older build without evidence cleared the earlier promotion claim. The next model prompt excluded deployment details. No task, draft or provider write was created.

**Remaining gap.** Current production traffic needs separate evidence, even after a [fresh status check](#rechecking-a-vercel-deployment).

### Rechecking a Vercel deployment

Ask “Show my Vercel deployment dpl_Ready for project orchid-web” with your ID and project in personal web or Expo chat. After a successful answer, reply “Check again” or “Dobara check karo” as your next message within 15 minutes. You can switch devices in the same conversation. After that, ask with the ID again. Lists and latest-build questions cannot select an ID for you.

**Research on 26 December 2026.** Firecrawl retrieved the [Grok Bot connected account guide](https://docs.grok.com/grok-bot/computer-and-apps), [Dots app permissions](https://openai.com/index/introducing-dots/), [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) and [Vercel deployment lookup](https://vercel.com/docs/rest-api/deployments/get-a-deployment-by-id-or-url). Vercel can return a reduced view to a non-owner. Hedwigs requires a fresh owner-verified result through self-hosted Corsair.

**Design.** The [personal reader](../src/server/agent/personal-reader.ts) stores a timestamp and a digest in the existing private reply cursor. It checks the preceding request ID, question, answer and account binding, then claims the cursor once. It reparses the original user question to preserve case, project and promotion intent. The current turn supplies the language and time zone. The [permission gate](../src/server/agent/policy.ts) checks the account before and after the read. An unsuccessful refresh cannot reuse the earlier answer.

**Local verification.** Eight [integration cases](../tests/assistant.integration.ts) initially reproduced missing rechecks. Further tests caught a cursor left in place after use and a GitHub repository named Vercel being mistaken for a deployment. The final focused run passed 294 unit and 32 integration cases using synthetic accounts, a fresh local PostgreSQL database and mocked providers. Two lookups and two cross-device refreshes made four detail GETs. STAGED advanced to PROMOTED and a separate ROLLING result lost its stage when the new response lacked evidence. Duplicate processing of one turn made just one refresh GET. Tests covered both clocks, edited questions and replies, changed accounts, disconnects, revocation during a read, HTTP 403, attachments, private scope and model history. No tasks, drafts or provider writes were created.

**Limits.** No live OAuth or physical phone was exercised. Rechecks do not poll in the background.

### Comparing the latest Vercel deployment

Ask “Show my latest preview Vercel deployment for project orchid-web on branch main” or “Mere project orchid-web ki branch main ka latest preview Vercel deployment dikhao”. When prompted, send “Check again” or “Dobara check karo” as the next message in the same personal web or Expo chat within 15 minutes.

The [reader](../src/server/agent/personal-reader.ts) repeats the latest lookup once with the original project and any branch, environment and full commit filters. “Check the same Vercel deployment again” requires an [exact ID](#one-vercel-deployment-by-id) because the latest build may have changed.

| Fresh evidence in the same project | Reply |
| --- | --- |
| Same deployment ID and creation time | Same deployment, with its current status |
| Different ID created later | Newer deployment |
| Different ID created earlier or at the same millisecond | Different deployment |
| Owner, project ID or connection changed, result disappeared, or one ID has conflicting creation times | Withhold the comparison and prior status |

**Research on 26 December 2026.** Firecrawl retrieved [Grok Bot account access](https://docs.grok.com/grok-bot/computer-and-apps), [Dots permissions](https://openai.com/index/introducing-dots/), [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups), and Vercel’s [list](https://vercel.com/docs/rest-api/deployments/list-deployments) and [detail](https://vercel.com/docs/rest-api/deployments/get-a-deployment-by-id-or-url) APIs. The [Vercel schema](https://openapi.vercel.sh/) identifies `uid` and `id` as aliases. The self-hosted Corsair [adapter](../src/server/plugins/developer-read.ts) derives private digests for the owner and project together and for the deployment separately. A cancellation must match its detail record. The cursor contains only digests and timestamps.

**Local evidence.** Eight [integration cases](../tests/assistant.integration.ts) first reproduced the missing recheck. The final focused run passed 314 unit and 45 integration cases with mocked providers and fresh local PostgreSQL. Four web and Expo turns made four filtered list GETs and one cancellation detail GET. A build advanced from BUILDING to READY. When a newer build appeared on the same commit, the reply omitted the previous cancellation reason. Tests also covered changed branch case, edited timestamps, switched accounts, missing identity, empty results, consumed cursors and model history. No task, draft or provider write was created.

**Remaining gap.** This comparison cannot verify current production traffic. A separate test should check whether a deployment still serves the requested production domain after a later promotion, including missing or conflicting domain evidence. No live installation or physical phone was tested.

## Microsoft read-only connectors

On 26 December 2026 Firecrawl retrieved Grok Bot’s [connected app guide](https://docs.grok.com/grok-bot/computer-and-apps), [use cases](https://docs.grok.com/grok-bot/use-cases) and [trigger reference](https://docs.grok.com/grok-bot/routine-triggers). They describe examples and some account requirements. They do not give an exhaustive, versioned catalog. Matching an app name does not establish matching capabilities.

| Public examples | Hedwigs coverage and remaining work |
| --- | --- |
| Gmail, Google Calendar, Drive, Docs, Sheets, Slides, Outlook mail, Slack, Teams, Asana, Linear and Notion | Already registered. Check provider grants, plan and UI availability independently. A registered connector may still need setup. |
| OneDrive, Outlook Calendar, Microsoft Power BI | Three new personal readers. See the exact operations below. Power BI needs a work or school account. Report rendering, document contents and calendar edits are outside these grants. |
| GitHub, Sentry and PagerDuty events | The public release watcher and personal [PR recheck](#rechecking-a-github-pull-request) are separate. PR checks explain the [installation](#finding-a-personal-github-app-installation), [selected repository](#when-a-github-pr-search-reaches-its-limit) and [rate limits](#github-rate-limits-during-a-pr-check). [Explicit PR links](#checking-a-github-pull-request-by-link), [repository wait guidance](#github-rate-limits-on-repository-lists) and [visibility filters](#github-repository-visibility-filters) work in English and Hinglish. [Next five](#next-five-github-repositories) preserves the original account and filter. [Exact repository lookup](#one-owned-github-repository) checks personal ownership and links to GitHub. [Choose a displayed repository](#choosing-a-github-repository-by-position) once by position. [PR by number](#checking-a-pr-number-after-a-repository-lookup) requires a fresh grant check. [Compare the status once](#comparing-a-pr-after-a-number-only-lookup) with both grants rechecked. [PR change counts](#github-pr-change-counts) distinguish missing values from zero. [Latest commit comparison](#comparing-the-latest-pr-commit) can detect a different head while a PR stays open. [Merge conflict checks](#github-pr-merge-conflicts) distinguish pending and unavailable results. [PR check runs](#github-pr-check-runs) require separate Checks read access. [Commit statuses](#github-pr-commit-statuses) require a separate read grant. [Same-commit rechecks](#rechecking-ci-on-the-same-github-commit) compare each source independently, including [combined requests](#github-checks-and-commit-statuses-together). [Still failing?](#is-the-github-pr-still-failing) checks the latest commit once. [Did they all pass?](#did-all-requested-github-ci-results-pass) distinguishes pending results from missing evidence. [Original commit only](#rechecking-only-the-original-pr-commit) stops before CI if the head or a required grant changes. [One private CI update](#one-private-ci-update) supports explicit consent and cancellation. [Private status](#private-ci-recheck-status) distinguishes waiting and missed updates. [Interleaved CI updates](#when-a-ci-update-arrives-between-turns) preserve reminder status, job alert selections and [explicit calendar rechecks](#checking-a-calendar-slot-after-a-ci-update). No PR event subscription. |
| Stripe, Sentry and PagerDuty | [Personal cloud readers](#personal-cloud-readers) support active product names, product status by ID, organization names and incident states from a list or by number. Event triggers remain open. |
| X, BigQuery, Databricks Genie and Vanta | Separate provider decisions remain. Check reconnection, paid API requirements, query cost, tenant administration and regional restrictions before adding these services. |

**Try in a personal web or Expo conversation** after [connecting each account](local_development.md#personal-microsoft-readers) on the web. The app shows at most five entries and flags a partial page. Each question checks only the named app.

| Example | Operation and requested data permission |
| --- | --- |
| “Meri OneDrive files dikhao” | [List children](https://learn.microsoft.com/en-us/graph/api/driveitem-list-children?view=graph-rest-1.0) in the root of the signed-in user’s drive, including folder labels. `Files.Read` allows more than the names the reader actually requests. |
| “Show my Outlook calendar” | [Calendar view](https://learn.microsoft.com/en-us/graph/api/user-list-calendarview?view=graph-rest-1.0) on the primary calendar over the next 24 hours, including ongoing events. Show subjects and local times, skip canceled entries. `Calendars.ReadBasic`. |
| “Mere Power BI workspaces dikhao” | [List workspaces](https://learn.microsoft.com/en-us/rest/api/power-bi/groups/get-groups) visible to the signed-in user. Display names only. `Workspace.Read.All` on the [Power BI resource](https://learn.microsoft.com/en-us/power-bi/developer/embedded/troubleshoot-rest-api). |

**Local evidence.** 90 focused unit cases passed across [request handling](../src/lib/microsoft-request.test.ts), [display](../src/server/agent/microsoft-display.test.ts) and [provider transport](../src/server/plugins/microsoft-read.test.ts). A regression for “Show my Outlook calendar for tomorrow” first reached the general model stub. Unsupported windows and mixed requests now get a clarification without an app read. All six focused integration cases passed on a fresh local database. The [OAuth fixture](../tests/connectors.integration.ts) used real Corsair state, callbacks and tenant storage with simulated Microsoft responses, then checked the three reads after all accounts were connected. [Chat tests](../tests/assistant.integration.ts) exercised web and Expo, grant changes, account ambiguity, personal scope and exclusion from later prompts. Live consent, tenant policies, physical phones and provider availability remain unverified.

The [Connectors screen](../src/app/(app)/integrations/_components/integrations-list.tsx) retains the existing card layout. [Design engineering notes on X](https://x.com/hooeem/status/2135683811614564405) prompted checks for named controls and disabled states. No new client library was added. The existing [Motion 12.40.0](https://github.com/motiondivision/motion/blob/v12.40.0/CHANGELOG.md) dependency is MIT licensed. The three local icons total 758 bytes before compression. Desktop and mobile Chromium fixtures checked connected, disconnected and setup-required states, including a 320 px viewport.

## Calendar behavior

The [local scheduler](../src/lib/routine.ts) distinguishes calendar times from elapsed-hour intervals. If a DST transition removes a time, the scheduler skips that occurrence. A repeated hour is used once. The [calendar writer](../src/lib/calendar-file.ts) follows [RFC 5545](https://www.rfc-editor.org/rfc/rfc5545.html) for UTC event times, escaping, line folding and display alarms. Only the displayed dates are exported. Importing a file is a user action. The app has no delivery receipt for calendar alarms.

## Recurring reminders after downtime

On 23 December 2026 we reviewed the [Grok Bot trigger reference](https://docs.grok.com/grok-bot/routine-triggers), which describes delayed scheduled runs, and [RFC 5545 §3.3.10](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.3.10), which excludes nonexistent local times. Hedwigs chooses to deliver only a due occurrence from the current local day. That freshness rule is our product decision.

Before the fix, a worker that still held Friday’s pending wake skipped Monday’s reminder too. The [worker](../src/inngest/jobs/assistant.ts) now checks the saved time zone, cadence and earliest unprocessed wake. It commits at most one current notice and the next future wake together. Recovery costs the same bounded calendar scan regardless of the length of the outage. This applies to local calendar reminders. Elapsed-hour intervals and one-time reminders keep their existing behavior.

| Synthetic check | Result |
|---|---|
| Chat scheduled the same weekday reminder twice. PostgreSQL disconnected on Friday and reconnected Monday at 08:16 in Kolkata. Two workers raced and a third retried. | Before the fix, zero events. After the fix, one 08:15 reminder in chat and one event, with Tuesday at 08:15 scheduled next. Cancellation blocked Tuesday’s run. |
| “Roz shaam 6 baje yaad dilana ki walk” through WhatsApp, with a three-day gap | No events at 17:59. At 18:00 two delivery attempts produced one mocked send to the selected link. |
| Weekend, Monday before the slot, Kolkata midnight, and New York clock changes | The [calendar tests](../src/lib/routine.test.ts) skipped invalid times and weekends and selected one occurrence for the repeated hour. |

The [integration cases](../tests/assistant.integration.ts) use a controlled clock and isolated PostgreSQL. They exercise application entry points with mocked delivery. Live Inngest latency, provider receipts and device delivery remain unmeasured.

## Unread reminder recap

Ask “Which reminders did I miss?” or “Mere kaun se reminders miss ho gaye?” for the last 24 hours. “Which reminders did I miss yesterday?” and “Aaj kaun se reminders miss hue?” use local dates. The times are when Hedwigs recorded the notices. The answer shows the six most recent qualifying reminders. Open Activity to mark individual items read.

**Research on 25 December 2026.** Firecrawl retrieved the public [Grok Bot briefing examples](https://docs.grok.com/grok-bot/use-cases). These motivated a short catch-up, with unread Activity records as the evidence available here. [Prisma 6 relation filters](https://www.prisma.io/docs/orm/v6/prisma-client/queries/filtering-and-sorting) and [PostgreSQL guidance on ordering with LIMIT](https://www.postgresql.org/docs/current/queries-limit.html) informed the query. Filtering before the limit prevents unrelated notices from obscuring a reminder. [Local date formatting and GMT offsets](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat/DateTimeFormat) distinguish two occurrences of the same clock time. The web client supports [GFM code spans](https://github.github.com/gfm/#code-spans), so the formatter flattens line breaks and replaces embedded backticks before quoting a reminder.

**Scope.** The [runtime](../src/server/agent/runtime.ts) accepts a whole, attachment-free question. In personal web and Expo chat the [recap](../src/server/agent/reminder-recap.ts) reads the signed-in owner’s unread reminder events. Canceled and paused tasks, unrelated alerts and future events are excluded. Telegram and WhatsApp can recap only events already sent to the same currently selected link. The worker resolves that link server-side. An organization session or an unselected chat gets directions to private chat. A recap saves a chat reply without clearing Activity, resending a reminder, creating an automation or querying a model. The [context builder](../src/server/agent/context.ts) excludes that temporary reply from subsequent prompts and summaries.

**Evidence.** Before implementation three [application tests](../tests/assistant.integration.ts) reached the mock model instead of returning recorded reminders. The full suite then passed 160 integration cases on fresh local PostgreSQL with mocked providers, including six recap scenarios. The [parser and date suite](../src/lib/reminder-recap.test.ts) passed 17 inputs and boundary checks.

| Scenario | Observed result |
|---|---|
| Worker reconnect, duplicate wake, web and Expo | The two wakes created one reminder. Reading it twice left the event unchanged. A foreign read acknowledgment had no effect. The owner’s Mark read cleared the next recap. |
| Telegram and WhatsApp workers | A queued reminder stayed hidden. Mock delivery made it visible only on the selected chat. Another chat on the same platform, switching the preference and opting out all withheld the old content. |
| Day boundaries | Both 1:30 AM notices on a 25-hour New York day appeared with distinct offsets. A rolling 24-hour question produced a different set. Spring forward, the new year in Kolkata and a skipped midnight in São Paulo were checked separately. |
| Filtering and isolation | Eight tied notices produced the same six rows twice, with an overflow hint. Newer ineligible records did not crowd them out. Organization sessions and a different user could not read the personal recap. |
| Overnight, unavailable or untrusted input | With automatic chat previews off, an explicit query at 00:15 included a 00:05 notice. Embedded instructions triggered no action. A failed query reported uncertainty. An attachment alone did not trigger a recap. |

**Remaining limits.** Unread means the Activity item is unacknowledged. Hedwigs cannot infer absence, provider read receipts or whether the person acted. The recap covers generated reminders only, so it cannot reconstruct a skipped wake. Device delivery and live latency remain unmeasured.

## Quiet hours for linked notifications

In personal web or Expo chat, say **“Quiet hours 22:00 se 07:00 tak set karo”** or **“Set quiet hours from 10 PM to 7 AM.”** Use “Mere quiet hours batao” or “Show my quiet hours” to check the range and saved time zone. Use “Quiet hours band karo” or “Turn off quiet hours” to let pending unread alerts resume on the next sweep. The setting starts off. Setting it never links a chat or grants delivery permission.

Hedwigs keeps recording reminders and other updates in Activity immediately. Optional notifications to the selected Telegram or WhatsApp chat wait from the start minute, inclusive, to the end minute, exclusive. The schedule repeats daily in the zone confirmed when saved. Set it again to change the zone after travel. Direct replies, task execution and in-app indicators stay on their existing schedules.

**Research and decision, 25 December 2026.** [Slack’s notification schedules](https://slack.com/help/articles/214908388-Pause-notifications-with-Do-Not-Disturb) illustrate recurring interruption controls. [Inngest sleeps](https://www.inngest.com/docs/features/inngest-functions/steps-workflows/sleeps) support durable waits. We reused the minute sweep so changing a preference can release a held item on the next check without rescheduling a sleeping function. The [worker](../src/inngest/jobs/delivery.ts) uses [Prisma 6 parameterized queries](https://www.prisma.io/docs/orm/v6/prisma-client/using-raw-sql/raw-queries) and PostgreSQL [local wall time](https://www.postgresql.org/docs/current/functions-datetime.html) to filter before the batch limit and recheck during the update. Under [Read Committed](https://www.postgresql.org/docs/current/transaction-iso.html), concurrent claims on one event recheck its queued state. Related preferences and task state are read as of the claim statement. A change after that point cannot recall an in-flight send.

**Local evidence.** Five new [integration cases](../tests/assistant.integration.ts) passed within a 165-test run on fresh PostgreSQL with mocked providers. Before the change, 101 held items could crowd another owner out of the first 100. Fifteen [parser tests](../src/lib/quiet-hours.test.ts) cover explicit times, clarification and embedded text.

| Scenario | Observed result |
|---|---|
| Kolkata overnight and reconnect | Activity was visible at 22:00. No linked send at 06:59:59. Two competing wakes at 07:00 produced one mock send. |
| Personal chat and scope | Web saved a Hinglish request. Expo read and disabled it. Linked chats, organization context, attachment content and ambiguous hours left the setting intact. |
| Busy queue and changed destination | Another owner's due alert passed 101 older held rows. Selecting a different chat and switching back retired the held items. |
| Read, cancel, unlink and wrong owner | No provider calls. The wrong owner could not consume the queued event. |
| New York clock changes, edits and timeout | Both occurrences of 01:30 were held. The spring gap released the event at 03:00 local. A new window blocked a stale wake. After opt-out, a provider timeout remained uncertain with one attempt. |

The [copy rehearsal](../tests/verified-copy.mjs) verified 136 synthetic rows across 39 tables with quiet hours unset for legacy preferences. [Rollback tests](../tests/vector.mjs) refused active hours and preserved the preference row after opt-out.

## Quiet hours summary

**Try it in personal web or Expo chat.** Set quiet hours, then say **“Quiet hours summary chalu karo”** or **“Turn on quiet hours summary”**. Use “Show my quiet hours” to check. Use “Quiet hours summary band karo” or “Turn off quiet hours summary” to go back to separate alerts. This setting starts off and never selects a destination. Linked delivery still requires a separately selected Telegram or WhatsApp chat.

New linked alerts created during the quiet window go into a count-only summary. For example, “Quiet hours · 2 unread reminders and 1 other update. Open Hedwigs Activity for details.” The language follows the latest enable command. Activity keeps the original items. Existing individually queued alerts and alerts created outside the window retain their usual behavior. Turning off summaries or quiet hours keeps pending summary items in Activity only. Switching destinations retires the old pending items.

**Sources and choice, 25 December 2026.** Firecrawl retrieved [Apple’s Scheduled Summary guidance](https://support.apple.com/guide/iphone/change-notification-settings-iph7c3d96bab/ios) and [Grok Bot morning briefing examples](https://docs.grok.com/grok-bot/use-cases). These motivated an optional catch-up after a quiet window. A deterministic count limits disclosure and needs no model or additional schedule. The [delivery worker](../src/inngest/jobs/delivery.ts) uses [PostgreSQL row locks](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE) and [Read Committed rechecks](https://www.postgresql.org/docs/current/transaction-iso.html). Competing wakes wait on the same ordered rows. Skipping locked rows could divide one summary across sends.

**Evidence.** Three initial [application cases](../tests/assistant.integration.ts) reproduced separate wakes, missing opt-in and a second send after timeout. After implementation, 171 integration tests passed on fresh local PostgreSQL, including six summary scenarios with synthetic providers. All 23 [quiet hours parser tests](../src/lib/quiet-hours.test.ts) passed.

| Scenario | Observed result |
|---|---|
| Three reminders, one read, database reconnect and competing wakes | One clock event and one mock Telegram send for two unread reminders. Web could still read the details. A linked recap could not retrieve the text. |
| Web enable and Expo disable | Attached instructions, organization chat and linked chat left the setting intact. Disabling kept the held item private. The next new alert followed normal delivery. |
| WhatsApp timeout | One Hinglish attempt. Both rows stayed uncertain and another wake made no provider call. |
| Mixed reminders and job alerts | One reminder and one update counted. Paused, canceled and foreign items stayed out. Provider text stayed private. A daytime reminder was sent separately. |
| Missing schedule, unlink and turn-off | Enabling without hours requested a window. Reselecting a chat or recreating a window did not replay old alerts. |
| 501 queued items | The registered clock and delivery handlers sent counts of 500 and 1 on successive sweeps. Replaying the first wake did not consume the next batch. All 501 items remained recorded. |

The [migration rehearsal](../tests/verified-copy.mjs) preserved 136 synthetic rows across 39 tables and left the new preference unset. [Rollback tests](../tests/vector.mjs) protected active settings and pending summaries while preserving historical outcomes.

**Limits.** One owner can release up to 500 queued rows per clock pass. Late workers can group several windows together. The claim is the cutoff for edits and reads. Device receipt and comparative model quality remain unmeasured.

## Latest quiet hours summary details

In personal web or Expo chat, ask **“Show my latest quiet hours summary”** or **“Latest quiet hours summary dikhao”**. The reply gives the local time of the delivery attempt, the current unread personal count and up to six short previews, newest first. “Subah wali summary ki details dikhao” checks the latest group only if its local time was before noon. For a later group, the assistant suggests the general question. Reading a reply leaves Activity unread.

**Research and design, 25 December 2026.** Firecrawl retrieved [Apple’s grouped notification guidance](https://support.apple.com/guide/iphone/view-and-respond-to-notifications-iph6534c01bc/ios) and [Grok Bot briefing examples](https://docs.grok.com/grok-bot/use-cases). They motivated a way to inspect a compact alert. The [delivery worker](../src/inngest/jobs/delivery.ts) uses PostgreSQL [data-modifying WITH and RETURNING](https://www.postgresql.org/docs/current/queries-with.html), [array aggregation](https://www.postgresql.org/docs/current/functions-aggregate.html) and [ON CONFLICT](https://www.postgresql.org/docs/current/sql-insert.html) to replace a single owner’s list of IDs in the claim statement. Time alone cannot identify a group when two sends share a timestamp. This choice stores at most 500 IDs per owner with no message bodies in the receipt. The answer remains in the personal conversation, excluded from subsequent model context.

**Local evidence.** Before implementation three [integration cases](../tests/assistant.integration.ts) fell through to the model fixture. The full suite then passed 176 tests with synthetic data, including five new detail scenarios. All 34 [quiet-hours language cases](../src/lib/quiet-hours.test.ts) passed. The [reader](../src/server/agent/latest-summary.ts) uses one owner-scoped query without a model call.

| Application scenario | Observed result |
|---|---|
| Reconnect, web, then Expo | Two items survived reconnect. Marking one read left just the other on Expo. The answer did not reappear in a later model prompt. |
| Two WhatsApp counts with identical timestamps | The second group replaced the first. Reading all its items left an empty result. A later timeout reported uncertainty. Neither result substituted older items. |
| Scope and history | Linked chats and an organization session could not open the details. A second owner with only a legacy summarized event received no saved group. |
| Changing eligibility | A pause, cancellation and workspace-only notice were excluded. An all-read wake preserved the last real group. Untrusted text stayed quoted and triggered no writes. |
| Nine items, timezone, database failure and attachment | Six previews and the full remaining count appeared. An evening group was excluded from the morning command. An unavailable query was reported. An attachment could not trigger a receipt lookup. |

The [copy rehearsal](../tests/verified-copy.mjs) preserved 136 synthetic rows in 39 baseline tables with the new receipt table empty. [Migration tests](../tests/vector.mjs) verified the size constraint, owner deletion cascade and rollback protection.

**Limits.** Only claims made with the new worker have exact membership. The latest attempt replaces the previous one, including when the provider outcome is uncertain. Confirmation means the worker recorded success. Device receipt remains unverified. Previews are capped at 140 characters each.

## Continuing a quiet hours summary

In the same personal web or Expo conversation, reply **“Aur dikhao”**, **“Baaki dikhao”** or **“Show more”** within 15 minutes of the preceding page. Hedwigs displays the next six eligible items at most. Each page can be followed up independently. The count on a continuation covers currently eligible items after the previous page. Opening pages leaves Activity unread.

**Research and design, 25 December 2026.** Firecrawl retrieved [Grok Bot’s briefing examples](https://docs.grok.com/grok-bot/use-cases), [Prisma 6 pagination](https://www.prisma.io/docs/orm/v6/prisma-client/queries/pagination), [Google AIP-158](https://google.aip.dev/158) and PostgreSQL guidance on [unique ordering](https://www.postgresql.org/docs/current/queries-limit.html) and [row comparisons](https://www.postgresql.org/docs/current/functions-comparisons.html#ROW-WISE-COMPARISON). Removing a read item before an offset can skip the next unread item. The [reader](../src/server/agent/latest-summary.ts) compares each event’s original database timestamp and ID to the last one displayed. This preserves precision even for tied times. The 15-minute window follows the local reminder clarification convention.

The assistant saves a private cursor with the displayed event IDs in order. The final ID is the boundary for the next page. The [runtime](../src/server/agent/runtime.ts) accepts a whole phrase on the next turn only. A client-supplied transcript cannot provide this ID. Each summarized event belongs to one claim. The query verifies that the previous event still belongs to the current owner’s personal group before selecting the next page. A boundary item can now be read or paused. Only active, unread personal items with confirmed summary delivery appear in results. The chat history API omits the internal ID. A new group or an expired page prompts a fresh request.

**Local evidence.** Three [integration cases](../tests/assistant.integration.ts) initially fell through to the model fixture. The full suite then passed 181 cases on fresh synthetic PostgreSQL, including five continuation scenarios. All 44 [quiet-hours language tests](../src/lib/quiet-hours.test.ts) passed.

| Scenario | Observed result |
|---|---|
| Web, database reconnect, Expo and back | Fourteen alerts shared a timestamp. After 14 through 9 appeared, the owner read 14, 9 and 8. Expo showed 7 through 2. Web showed 1 and the older reminder. Asking again reported the end. Twelve items remained unread. No model or provider calls were made for the page requests. |
| Replacement group | A new summary with an identical claim time required a fresh question. The old continuation showed neither group. |
| Expiry | A 16-minute-old page asked the owner to start again. |
| Access and intent | Another user received HTTP 404. A fabricated transcript, unrelated turn, linked chats, organization session and attachment did not open the next page. The conversation response excluded the cursor. |
| Two personal conversations | Each continued independently. Pausing the task left no further results in either conversation. |

The [copy rehearsal](../tests/verified-copy.mjs) preserved 136 synthetic rows across 39 baseline tables. Older messages had no cursor. The [rollback test](../tests/vector.mjs) rejected a user-authored cursor, protected an active page and retained the transcript on rollback after expiry.

**Limits and next evaluation.** These are live unread results. To see an earlier item that becomes eligible again, ask for the latest summary again. The tests used mock providers and synthetic clients. See [one-time reminders from a summary](#one-time-reminders-from-a-summary) for follow-up actions.

## One-time reminders from a summary

Immediately after a quiet hours summary page in personal web or Expo chat, say **“Dusre wale ki ek ghante baad yaad dilana”** or **“Remind me about the second one in an hour”**. Hedwigs confirms the exact reminder label, date, time and zone. This creates one private reminder in Activity and the originating chat. The original notice stays unread. The original schedule is unchanged.

**Research on 25 December 2026.** Firecrawl retrieved the [Grok Bot morning briefing example](https://docs.grok.com/grok-bot/use-cases) and [Apple’s guidance on creating reminders in context](https://support.apple.com/guide/iphone/set-reminders-iph88463e18/ios). They informed the transition from reviewing a list to setting a reminder. The implementation uses [Prisma 6 interactive transactions and idempotency](https://www.prisma.io/docs/orm/v6/prisma-client/queries/transactions), [PostgreSQL row locks](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS) and [conflict handling](https://www.postgresql.org/docs/current/sql-insert.html#SQL-ON-CONFLICT). The private delivery policy and timing limits are Hedwigs design choices.

**Scope.** The [parser](../src/lib/summary-reminder.ts) accepts a single item from the last page and a delay from one minute through 24 hours. The [handler](../src/server/agent/summary-reminder.ts) verifies the preceding server reply, its age, the exact displayed label, current owner, latest group, delivery status and source task inside a transaction. Only a fully displayed, unread reminder qualifies. The task key is derived from the owner and original event. Retrying after an edit, cancellation or delivery cannot create another follow-up. To set a separate reminder, specify its label and time.

**Local verification.** The first five [app regressions](../tests/assistant.integration.ts) failed before implementation. All seven new cases and five existing continuation cases passed together on a fresh synthetic PostgreSQL database. All 17 [language cases](../src/lib/summary-reminder.test.ts) passed. Model and notification providers were mocked.

| Scenario | Observed result |
|---|---|
| First item marked read, database reconnected, reply via Expo | The original second item was scheduled exactly one elapsed hour later. Two competing worker wakes produced one in-app event. No linked message, model call or provider action was needed. |
| Two chats referencing the same later page | One created a task and the other reported the duplicate. A retry after cancellation left the task canceled with zero new events. |
| Read, paused, replaced, stale or altered item | No substitution or new reminder. Truncated text and a document posing as a reminder were refused. |
| Other user, organization, linked chat, attachment, forged history or topic change | No follow-up was created. A private reminder was absent from generic pending lists, briefs and subsequent model context. |
| Old cursor | Pagination still worked. Missing positions required an explicit label and time. |

**Limits and next evaluation.** This shortcut lasts 15 minutes and covers the immediately preceding page. Real device delivery latency and arbitrary paraphrases remain unmeasured. A [time change in the same conversation](#moving-a-confirmed-reminder) now covers an immediate correction.

## Moving a confirmed reminder

Reply **“Wahi reminder shaam 6 baje kar do”** or **“Move that reminder to 6 PM”** right after a one-time reminder confirmation in personal web or Expo chat. The date and time zone stay as confirmed. To change the day as well, use “Us reminder ko kal subah 7:15 baje kar do” or “Reschedule that reminder for tomorrow at 7:15 AM”. The response includes the resulting date, time and zone. If the hour is ambiguous, the original schedule stays live while Hedwigs asks for AM or PM. A reply such as “shaam” resolves that question.

**Research on 25 December 2026.** Firecrawl retrieved the public [Grok Bot routine controls](https://docs.grok.com/grok-bot/skills-routines-and-automations) and [ChatGPT scheduled task controls](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt). These describe editing schedules in context. They do not establish a shared implementation or performance score. [Prisma 6 optimistic concurrency](https://www.prisma.io/docs/orm/v6/prisma-client/queries/transactions#optimistic-concurrency-control), [PostgreSQL update conditions](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED) and [local clock ambiguity](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Temporal/ZonedDateTime#ambiguity_and_gaps_from_local_time_to_utc_time) informed the version check and the choice to reuse our existing clock conversion.

**Rules.** The [whole request](../src/lib/move-reminder.ts) must immediately follow a confirmation or its clarification in the same private conversation. The [server](../src/server/agent/change-reminder.ts) binds that reply to one task ID and version for 15 minutes. A clarification keeps the original deadline. The update requires the same waiting, unpaused one-time reminder and original future wake. It changes the wake, stored time and version together. Expiry, goal and delivery settings stay unchanged. Summary follow-ups remain in-app only.

**Local verification.** Nine [application cases](../tests/assistant.integration.ts) initially reached the mock model. All 12 move cases then passed alongside 13 related regressions with a fresh local PostgreSQL database. The [clock and intent tests](../src/lib/move-reminder.test.ts) passed 16 cases including a year boundary, skipped and repeated New York times, conflicting day parts and quoted instructions.

| Scenario | Observed result |
|---|---|
| Web creation, Expo correction, database reconnect | A Kolkata reminder moved from 9 AM to 6 PM. Replaying the request left one task. The old wake was skipped. Two workers at the new time recorded one notice. |
| Ambiguous new hour | “Shaam” after reconnect chose 6 PM on the original date. A reply at the 15-minute boundary changed nothing. A past time required a fresh choice. |
| Competing updates | A tRPC edit between the chat read and write won. An earlier edit, cancellation, pause or elapsed wake also blocked the change. |
| Quiet hours follow-up | Only the selected follow-up moved. The original event remained unread, the new event stayed in-app and later model context excluded its label. |
| Access and context | A different user, topic change, attachment, linked channel, organization and invented transcript could not move a task. A routine and a similarly named reminder in a different chat were unchanged. The history API returned no cursor. |

**Limits.** These tests use synthetic accounts and mocked providers. See [canceling a confirmed reminder](#canceling-a-confirmed-reminder) for the next turn. Recurring edits and arbitrary natural language dates remain outside this shortcut.

### Shifting a one-time reminder earlier or later

On 28 December 2026, a personal web or Expo reply such as **“Wahi reminder 15 minute pehle kar do”** or **“Move that reminder 30 minutes later”** shifts the last confirmed wake. For a 9 AM reminder, these produce 8:45 AM and 9:30 AM even if the reply arrives at 8:35 AM. Use whole minutes or hours from 1 minute through 24 hours. The new time must still be in the future and strictly before expiry. The original 15-minute edit window applies. A replay cannot shift it twice.

The [parser](../src/lib/move-reminder.ts) requires a direction and a complete command. The [server](../src/server/agent/change-reminder.ts) keeps the saved zone and includes the UTC offset in the shift receipt. Both clock and relative edits now require zero delivery attempts and no worker lease at the conditional write. Linked Telegram and WhatsApp replies direct the user to personal chat.

Firecrawl checked [Grok Bot chat edits](https://docs.grok.com/grok-bot/skills-routines-and-automations), [Dots permissions](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) as product references. [MDN on elapsed time](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/setMinutes#description) and [PostgreSQL on rechecking update conditions](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED) informed the calculation and worker checks.

**Regression evidence.** Before the fix, 11 [unit cases](../src/lib/move-reminder.test.ts) and four [app cases](../tests/assistant.integration.ts) failed. The focused suites then passed 39 unit and 83 integration cases with fresh local PostgreSQL and mocked providers. Expo replay left one task, the old wake skipped and two competing workers recorded a single in-app event. A worker attempt or lease between read and write blocked the edit. Tests also covered an invalid shift followed by a Hinglish correction, exact expiry and both New York clock changes, including the second 1:30 AM at GMT-5.

**Local measurements.** A temporary probe timed the chat POST through response text with a fresh synthetic 9 AM Kolkata reminder per request. It alternated order across pairs, split evenly between English 9:30 AM and Hinglish 8:45 AM targets, and excluded four warm-ups per method. Success required the correct receipt and one updated task with the original ID, goal and expiry, version 1 and matching wake and scope. All model stream, answer and notification mocks recorded zero calls.

| Method | First run success | p50 / p95 (ms) | Larger repeat success | p50 / p95 (ms) |
|---|---|---|---|---|
| Clock time | 40/40 | 12.6 / 21.0 | 160/160 | 13.7 / 23.0 |
| Relative shift | 40/40 | 11.6 / 35.0 | 160/160 | 12.4 / 20.0 |

The p95 ordering changed across runs. These measurements cover local routing and persistence only. The next evaluation should distinguish moving a single occurrence from changing a recurring schedule. Neither is authorized by this shortcut.

## Canceling a confirmed reminder

Say **“Wahi reminder cancel kar do”** or **“Cancel that reminder”** directly after a one-time reminder confirmation or a successful time change in personal web or Expo chat. Hedwigs confirms the scheduled date, time and zone it canceled. The 15-minute window starts at the original confirmation. A time change or a repeated request keeps that deadline. A replay after a cancellation receipt checks the saved status and makes no further change.

**Research on 25 December 2026.** Firecrawl retrieved [Grok Bot’s routine controls](https://docs.grok.com/grok-bot/skills-routines-and-automations) and [ChatGPT’s scheduled task controls](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt), which describe managing a specific task. [Inngest cancellation](https://www.inngest.com/docs/features/inngest-functions/cancellation) stops active runs between steps. The [Hedwigs worker](../src/inngest/jobs/assistant.ts) can claim and settle within one step, so the [chat handler](../src/server/agent/change-reminder.ts) competes for the same database row. [Prisma’s version check](https://www.prisma.io/docs/orm/v6/prisma-client/queries/transactions#optimistic-concurrency-control) and [PostgreSQL’s recheck of update conditions](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED) informed the conditional update. This is a local policy for a one-time reminder. It preserves task history.

**Local verification.** The first nine [application cases](../tests/assistant.integration.ts) failed before implementation. All 11 cancellation cases and 25 related regressions then passed together on fresh synthetic PostgreSQL with mocked providers. All 19 [command tests](../src/lib/cancel-reminder.test.ts) passed, including negations, questions, quoted instructions and multi-action requests.

| Scenario | Observed result |
|---|---|
| Web confirmation, Expo cancellation and reconnect | A retry reported the saved cancellation. Two registered worker dispatches skipped the task. There were zero attempts, runs, notices or model calls. |
| Identical labels and simultaneous requests | Exactly one cancellation succeeded. The other reminder kept its original version and schedule. |
| Competing worker | A worker ran between the chat read and conditional update. It completed once. The chat directed the owner to Activity and made no cancellation claim. |
| Summary follow-up moved after choosing PM | Only the revised follow-up was canceled. The original event stayed unread and the private label stayed out of subsequent model context. |
| Stale or ambiguous request | An outside edit, pause or cancellation, the original deadline, elapsed wake, unresolved time choice, topic change and recurring task all prevented a write. |
| Access | A different owner, organization session, linked chat, attachment or client-provided cursor could not cancel a reminder. |

**Limits and next evaluation.** The [command](../src/lib/cancel-reminder.ts) requires a direct reference to a single reminder. Use Activity for older reminders and unresolved changes. A worker that has claimed a reminder may already be delivering it. Live queue timing remains unmeasured. See [status checks](#checking-a-reminder-in-chat) for the follow-up evaluation.

## Checking a reminder in chat

Ask **“Is that reminder still active?”** or **“Woh reminder abhi bhi active hai kya?”** directly after confirming, moving or canceling a one-time reminder in personal web or Expo chat. An active reminder shows the saved local date, time and zone. A fired reminder can report its Activity record and notification status. Each check preserves the current reference's 15-minute deadline.

**Research on 25 December 2026.** Firecrawl retrieved [Grok Bot’s next-run and pause controls](https://docs.grok.com/grok-bot/skills-routines-and-automations) and [ChatGPT’s task and notification controls](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt). Hedwigs separates the schedule from notification delivery. Its [reader](../src/server/agent/reminder-status.ts) uses [Prisma’s parameterized query](https://www.prisma.io/docs/orm/v6/prisma-client/using-raw-sql/raw-queries) for a single [PostgreSQL statement snapshot](https://www.postgresql.org/docs/current/transaction-iso.html). These design choices are specific to Hedwigs.

**Local verification.** The first seven new chat scenarios returned the mock model’s generic answer before the fix. A separate regression reproduced two explicit cancellations with identical timestamps, both rejected. After the changes, 42 focused [integration cases](../tests/assistant.integration.ts) passed together on fresh local PostgreSQL with mock providers. All 15 [language cases](../src/lib/reminder-status.test.ts) passed.

| Scenario | Observed result |
|---|---|
| Web move, database reconnect, Expo check | Returned 6 PM in Asia/Kolkata, even with a second same-label reminder. No model or provider calls. |
| Edit, pause or cancel from another session | Reported the current state. An old confirmation could not cancel the edited reminder. |
| Clock due, worker wake, provider timeout | Reported due, queued and unconfirmed in sequence. No retry. The event stayed unread. |
| Direct send, count-only summary, private reminder | Distinguished all three outcomes without quoting the reminder. A send provides no evidence that a person read it. |
| Mixed requests and scope boundaries | Tied cancellation duplicates used one conditional write. Mixed tied requests, a different chat or owner, linked channels, attachments and organizations could not use the private reference. |

**Limits.** Older turns still need Activity or Automations. The worker receipt starts a read-only window. The fixtures cannot measure live provider latency.

## Next occurrence of a recurring reminder

Ask **“Woh reminder agli baar kab aayega?”** or **“When will that reminder run again?”** in the originating personal web or Expo conversation. Daily, weekday and named-day reminders support this check directly after confirmation or an alert. The reference is read-only for 15 minutes. Rechecking keeps the original deadline.

**Research on 25 December 2026.** Firecrawl retrieved [Grok Bot’s routine controls](https://docs.grok.com/grok-bot/skills-routines-and-automations), which show the schedule or paused state. [RFC 5545 §3.3.10](https://www.rfc-editor.org/rfc/rfc5545#section-3.3.10) skips nonexistent local times. [EventBridge Scheduler](https://docs.aws.amazon.com/scheduler/latest/UserGuide/schedule-types.html#daylist-savings-time) describes how calendar schedules differ from fixed 24-hour intervals across clock changes. Hedwigs reuses its own calendar worker and verifies the persisted next alert before displaying the offset at that instant.

**Verification.** All five initial [integration scenarios](../tests/assistant.integration.ts) returned the mock model’s fallback before implementation. Six new cases passed in a focused run of 45 with isolated PostgreSQL and mock providers. The [language](../src/lib/reminder-status.test.ts) and [calendar](../src/lib/routine.test.ts) suites passed 29 tests together.

| Scenario | Observed result |
|---|---|
| Web pause before New York’s spring change, then resume and reconnect via Expo | The paused slot was skipped. The next alert stayed at 1:58 AM, moving from GMT−5 to GMT−4. The status check used no model or notification calls. |
| Missing and repeated hours | The missing Sunday 2:30 AM skipped to the following Sunday. The repeated 1:30 AM produced one event across duplicate worker dispatches. Chat named the next day. |
| Weekday edit and cancellation | Reported the revised time at GMT+5:30, then cancellation. Linked channels, another owner and a duplicate in a different conversation had no private reference. |
| Stop conditions and retries | The final budgeted run showed the series had ended. A due check made no delivery claim. A synthetic retry one minute off schedule produced no invented alert time. |

**Limits and next evaluation.** Use Automations to edit the series. Fixed-interval checks and unrelated chats cannot use this reference. For a fresh question across schedules, see [next personal reminder](#next-personal-reminder).

## Next personal reminder

Ask **“Mera next reminder kab hai?”** or **“When is my next reminder?”** from a personal web or Expo chat. A previous confirmation is unnecessary. The answer shows the earliest verified future time in the requesting timezone, its offset and up to three quoted labels. To change a schedule, use Automations.

**Research on 25 December 2026.** Firecrawl retrieved [Grok Bot’s routine controls](https://docs.grok.com/grok-bot/skills-routines-and-automations) and [ChatGPT’s scheduled task list](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt). PostgreSQL documents [timezone-aware timestamps](https://www.postgresql.org/docs/current/datatype-datetime.html) and [unique ordering for limited results](https://www.postgresql.org/docs/current/queries-limit.html). The [Hedwigs implementation](../src/server/agent/upcoming-reminder.ts) ranks by instant and stable task ID. It validates calendar schedules in their saved zone before formatting the answer in the requesting zone.

**Local evidence.** All five initial application scenarios failed before implementation. Six new [integration scenarios](../tests/assistant.integration.ts) passed in a focused run of 41 with local PostgreSQL and mock providers. The [language](../src/lib/reminder-status.test.ts) and [calendar](../src/lib/routine.test.ts) suites passed 44 tests together.

| Scenario | Verified result |
|---|---|
| Web, then Expo after an edit and database reconnect | The earlier edited reminder took precedence. After the worker ran, the weekday reminder was next. No model or external notification calls. The fired alert remained unread. |
| Equal times and different zones | A Kolkata schedule displayed at 7:30 AM GMT−5 in New York. The same three of four labels appeared after reconnect. Embedded instructions remained quoted data. |
| Eligibility | Paused, canceled, due, unapproved, expired and exhausted schedules did not win. A four-hour interval was eligible. A retry one minute after an interval wake was unverified. |
| Access and recovery | Other owners, workspaces and restricted summary follow-ups were excluded. Linked chats, organization sessions and attachments could not request the personal lookup. A database failure reported uncertainty separately from an empty schedule. |

**Limits and next evaluation.** The bounded scan checks up to 32 candidates. Private summary follow-ups remain available in Activity and their original chat. The answer cannot authorize cancellation or rescheduling. See [tomorrow’s list](#tomorrows-personal-reminders) for the next-day evaluation.

## Tomorrow's personal reminders

Ask **“Kal mere kaun-kaun se reminders hain?”** or **“What reminders do I have tomorrow?”** from personal web or Expo chat. Hedwigs lists scheduled occurrences by time, including repeats that still have an alert today. The answer names the date and requesting timezone. On days with a clock change it includes the GMT offset for each time. A question about reminders missed yesterday still uses the unread recap.

**Research on 25 December 2026.** Firecrawl retrieved [Grok Bot’s routine controls](https://docs.grok.com/grok-bot/skills-routines-and-automations) and [ChatGPT’s scheduled task list](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt). [PostgreSQL date and time guidance](https://www.postgresql.org/docs/current/functions-datetime.html) explains how one local day can differ from 24 elapsed hours. [RFC 5545 §3.3.10](https://www.rfc-editor.org/rfc/rfc5545#section-3.3.10) skips recurrence instances at nonexistent local times. The [Hedwigs implementation](../src/server/agent/upcoming-reminder.ts) reuses the worker’s calendar rules and the existing private chat policy.

**Local verification.** Five initial [application tests](../tests/assistant.integration.ts) failed before implementation. Another test caught a false empty list when the worker was verifying an earlier run. After the fix, eight new cases passed in a focused suite of 37 with fresh PostgreSQL and mocked providers. The [language tests](../src/lib/reminder-status.test.ts), unread recap, calendar and recurrence suites passed 93 tests together.

| Scenario | Observed result |
|---|---|
| Kolkata midnight and Friday evening | Included the start of Saturday and its last minute, excluded Sunday midnight and a weekday-only routine. The preview stayed identical after reconnect and Friday’s worker wake. |
| New York clock changes | A missing 2:30 AM was skipped on the 23-hour day. The 25-hour day showed two hourly alerts at 1:30 AM with distinct offsets and one daily alert at that hour. |
| Schedule state | Pause, cancellation, pending approval, expiry and remaining attempts constrained the list. An in-flight run or retry produced uncertainty. Database failure and an empty day had different answers. |
| Scope and side effects | Expo showed the owner’s reminder. Linked chats, other accounts, workspaces, attachments and private summary follow-ups stayed out. Quoted text and a later cancellation request could not change a listed task. |

**Limits and next evaluation.** This is a read-only forecast. Subsequent edits or worker delays can change actual delivery. The reader inspects up to 32 schedules and displays up to six occurrences.

## Remaining reminders today

Ask **“Aaj mere kaun-kaun se reminders baaki hain?”** or **“Which reminders are left today?”** in personal web or Expo chat. Hedwigs shows up to six upcoming reminders before local midnight. A separate note flags pending checks. Ask “Which reminders did I miss today?” to see unread alerts.

**Public references checked with Firecrawl on 25 December 2026.** [Grok Bot](https://docs.grok.com/grok-bot/skills-routines-and-automations) shows a routine’s next time or paused state. [ChatGPT](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt) documents schedules and notification controls separately. [Google Calendar](https://developers.google.com/workspace/calendar/api/v3/reference/events/list) uses an exclusive upper bound for start times. [PostgreSQL](https://www.postgresql.org/docs/current/functions-datetime.html) explains why a local day can differ from 24 hours. Hedwigs applies those distinctions to its own [schedule reader](../src/server/agent/upcoming-reminder.ts). This query uses no calendar connector or model call.

**Local verification.** Seven [application tests](../tests/assistant.integration.ts) initially received a generic mock model reply. All seven and an additional midnight race test passed in a focused set of 45 with fresh local PostgreSQL and mocked providers. The [language](../src/lib/reminder-status.test.ts), recap, recurrence and calendar suites passed 109 tests together.

| Scenario | Observed result |
|---|---|
| Kolkata at the end of the day | The 11:59 PM reminder became pending when due. After reconnect and worker processing it appeared only in the unread recap and remained unread. Midnight belonged to the next date. A read spanning midnight discarded the old snapshot. |
| Backlog and recurrence | The next alert stayed visible ahead of 33 overdue checks. A delayed hourly series showed two remaining slots only after the worker advanced it. |
| New York in November | Both 1:30 AM occurrences had distinct GMT offsets. The second retained its offset when the first was past. |
| Scope and verification | Expo returned the owner’s schedule. Workspace, attachment and linked-chat requests could not read it. Paused, canceled, expired and unapproved items stayed out. A final attempt in progress showed as pending. A retry or failed read showed uncertainty. Only a verified empty day gave an all-clear. |

**Limits and next evaluation.** The reader checks up to 32 schedules. A partial forecast warns the user. The times reflect saved plans and carry no delivery guarantee.

## Remaining reminders this week

Ask **“Is hafte mere kaun-kaun se reminders baaki hain?”** or **“What reminders are left this week?”** in personal web or Expo chat. The reply lists up to six scheduled times through Sunday, ordered by instant. It identifies the local dates and timezone. Pending checks appear separately. Opening the list leaves the reminders and unread alerts unchanged.

**Public references checked with Firecrawl on 25 December 2026.** [Grok Bot](https://docs.grok.com/grok-bot/skills-routines-and-automations) documents routine schedules and paused states. [RFC 5545 §3.3.10](https://www.rfc-editor.org/rfc/rfc5545#section-3.3.10) defaults the recurrence week start to Monday. [PostgreSQL](https://www.postgresql.org/docs/current/functions-datetime.html) documents ISO weekdays and the difference between calendar days and elapsed hours. The Monday–Sunday chat convention matches the [Expo calendar](../mobile/src/Calendar.tsx) and [web subscriptions](../src/app/%28app%29/subscriptions/page.tsx). The [web Calendar view](../src/app/%28app%29/calendar/_components/calendar-app.tsx) starts on Sunday, so chat states its convention explicitly. No external calendar access is needed.

**Local evidence.** Six [application tests](../tests/assistant.integration.ts) initially fell through to the mock model. After implementation, those six and a seventh cross-zone case passed in a focused run of 52 on fresh local PostgreSQL. The [language](../src/lib/reminder-status.test.ts), recurrence, recap and calendar tests passed 126 cases together.

| Scenario | Verified behavior |
|---|---|
| Weekdays, Saturday and daily routines | Only the remaining Friday weekday occurrence appeared. Daily alerts continued through Sunday. After a worker wake and database reconnect, chat showed two remaining daily occurrences and left the alert unread. The flow made no model or external send calls. |
| Local boundaries | Both 23-hour and 25-hour Sundays included 11:59 PM and excluded Monday midnight. A missing time was skipped and a repeated hour showed both offsets. Monday midnight opened a fresh week across New Year and a two-attempt budget stopped further repeats. |
| Timezones and edits | A California weekday routine appeared on Saturday in Kolkata. Canceling it cleared the forecast. Its quoted label stayed out of the next model prompt. |
| Privacy and uncertainty | Other tenants, workspaces, paused schedules and unapproved items stayed out. Linked chats and attachments could not read the agenda. Expo received no cancellation authority. Overflow directed the user to Automations and a failed read gave a warning. |

**Limits and next evaluation.** The [reader](../src/server/agent/upcoming-reminder.ts) inspects up to 32 schedules. A first page can fill before Sunday. There is no per-user week start setting.

## Weekly subscription estimates

Ask **“Is hafte meri kaun-kaun si subscriptions renew hongi?”** or **“Which subscriptions renew this week?”** in personal web or Expo chat. The answer lists the first six upcoming renewals through Sunday in the requesting timezone. A complete read totals all matching saved USD amounts, including entries beyond the first six. This is a forecast of monthly plans the user entered. It cannot confirm payments, price changes or provider invoices.

**Public references checked with Firecrawl on 25 December 2026.** [Stripe’s billing cycle guide](https://docs.stripe.com/billing/subscriptions/billing-cycle) illustrates how an anchor on January 31 moves to the last day of February and returns to March 31. [Invoice previews](https://docs.stripe.com/api/invoices/create_preview) distinguish a forecast from an actual invoice. [PostgreSQL](https://www.postgresql.org/docs/current/functions-datetime.html) explains the difference between local days and 24 elapsed hours. Hedwigs uses its own saved plans, a Monday–Sunday calendar week and an elapsed 24-hour alert window.

**Local verification.** Seven [application cases](../tests/assistant.integration.ts) initially fell through to a generic model reply. Two further regressions reproduced a March 31 alert incorrectly naming April 30 and a late worker announcing an already past renewal. After the [worker and chat calculation](../src/lib/goal.ts) was shared, all ten new cases passed in a focused run of 58 integration tests with fresh local PostgreSQL and mocked providers. [Request recognition](../src/lib/renewal-agenda.test.ts), reminder and calendar suites passed 183 unit tests together.

| Scenario | Observed result |
|---|---|
| Alert timing and replay | A Sunday alert for Monday stayed out of the current week. An upcoming renewal remained visible after its worker advanced or completed. Concurrent month-end wakes saved one alert and scheduled April 29 for the next check. A late worker skipped the stale notice and resumed in April. |
| Local calendar | A January 31 anchor returned February 29 and March 31 in Kolkata. New York showed the March occurrence on March 30. A missing local hour produced uncertainty. A read crossing Monday midnight was discarded. |
| Totals and availability | Seven ten-cent plans produced six lines and a $0.70 total. An invalid time zone suppressed the total. A failed read reported uncertainty. |
| Privacy and state | Expo saw only the owner’s plans. Attachments, linked chats and workspaces could not access the list. Edits and cancellation took effect on the next read. The quoted label and estimate stayed out of subsequent model history. |

**Limits and next evaluation.** The [reader](../src/server/agent/renewal-agenda.ts) examines up to 100 plans. It flags overflow and withholds a complete total. Upcoming estimates exclude past dates, paused trackers and unapproved proposals.

## Optional renewal total in a personal brief

Ask **“Show me today’s brief with this week’s renewal total”** or **“Aaj ka brief is hafte ke renewal total ke saath dikhao”** in personal web or Expo chat. A single brief shows the number of upcoming renewals through Sunday and the estimated total from saved USD prices. The total replaces individual renewal alerts for this turn. “Show me today’s brief without renewals” omits both. Use the [weekly list](#weekly-subscription-estimates) for individual details.

**Public references checked with Firecrawl on 25 December 2026.** [Grok Bot](https://docs.grok.com/grok-bot/use-cases) illustrates a morning briefing across selected sources. [OpenAI’s Pulse announcement](https://openai.com/index/introducing-chatgpt-pulse/) describes optional Gmail and Calendar context. [Stripe’s invoice preview documentation](https://docs.stripe.com/api/invoices/create_preview) distinguishes projections from actual invoices. Hedwigs uses existing saved subscriptions without querying a billing provider. The per-turn privacy rules are a local design choice.

**Local evidence.** Five [application cases](../tests/assistant.integration.ts) initially fell through to the mock model. The first implementation returned the correct total but also showed individual names in the regular alerts section when the phone timezone put the alerts on the current date. The [brief reader](../src/server/agent/briefing.ts) now excludes those rows for explicit renewal choices. All seven new cases passed among 24 focused integration cases on fresh local PostgreSQL. The [request](../src/lib/brief-request.test.ts), renewal and calendar suites passed 114 unit tests together.

| Scenario | Observed behavior |
|---|---|
| Seven renewals at $1.01 each | The brief included a $7.07 total and the local reminder. It excluded next Monday, other owners and workspaces. No model, calendar, send or new schedule was used. The following plain brief and model prompt contained no inherited amount. |
| Expo and linked channels | Pause, reconnect, resume and edit changed the estimate from $57 to $12. Telegram, WhatsApp, a reopened linked thread, an attachment and an organization session could not request a financial read. |
| Daily worker and exclusions | The existing scheduled wake still showed the usual renewal alert without the weekly amount. An explicit exclusion retained reminders and removed renewal alerts. |
| Mixed sources and failures | Revoking Calendar retained Gmail and the estimate. An unavailable or malformed renewal record kept local commitments and suppressed any subtotal. A slow read crossing Monday midnight was discarded. |

**Limits.** This is a one-time estimate. It cannot verify charges or change billing. The existing scheduled brief does not inherit the total.

## Unread watch updates in a personal brief

Ask **“Aaj ka brief job aur release updates ke saath dikhao”** or **“Show me today’s brief with job updates and GitHub releases”** in a personal web or Expo chat. Ask for either source separately. The answer includes local observation times and links for up to three job changes and three releases. It uses the latest change per watch only if unread and saved within the last seven days. Reading the brief leaves alerts unread. Dismiss an update in Activity to remove it from the next brief.

**Primary sources reviewed with Firecrawl on 25 December 2026.** [Grok Bot use cases](https://docs.grok.com/grok-bot/use-cases) describe a morning briefing about changes and a weekly launch summary with links. [GitHub’s releases API](https://docs.github.com/en/rest/releases/releases#get-the-latest-release) documents the latest release endpoint used by our worker. [Ashby’s public postings API](https://developers.ashbyhq.com/docs/public-job-posting-api) distinguishes listed jobs and public posting links. The seven-day window, category limits and per-turn choices are Hedwigs design decisions.

**Evidence.** The first three [application tests](../tests/assistant.integration.ts) initially reached the mock model. All six new scenarios subsequently passed among 25 focused integration cases on fresh local PostgreSQL. The [request parser suite](../src/lib/brief-request.test.ts) passed 56 tests.

| Scenario | Verified behavior |
|---|---|
| Web chat after two worker checks | Only the changed opening and new release appeared with local times and verified links. No extra provider call, model turn, send, schedule or event mutation occurred. The next plain brief and model prompt omitted the watch snapshot. |
| Expo reconnect | The closure replaced the earlier job change. Dismissing version 3 did not bring back version 2. |
| Privacy and lifecycle | Linked chats, a reopened Telegram thread, attachments and an organization session stopped before the query. Another owner’s watches, workspace watches, paused, canceled and old updates stayed out. |
| Mixed brief | Five releases yielded the three most recent and an Activity hint. The job update and requested renewal estimate still appeared. |
| Untrusted or unavailable evidence | An unusual release tag linked to the repository releases page. A mismatched destination or failed read produced an uncertainty notice while retaining independent information. |

**Limits.** This snapshot may lag the public posting or release page until the worker runs. Scheduled briefs remain unchanged.

### What changed in a job posting

In personal web or Expo chat, ask **“Aaj ka brief job updates ke saath dikhao”** or **“Show me today’s brief with job updates”**. For example, an Ashby change can say “Job mein badlav · location aur workplace” with a link to the posting. SmartRecruiters can show “Updated · employment type and qualifications”. These are the fields that changed in the latest saved unread update. Open the source for the current values.

**Primary sources reviewed with Firecrawl on 25 December 2026.** [Grok Bot’s morning briefing](https://docs.grok.com/grok-bot/use-cases) suggests highlighting changes. [Ashby](https://developers.ashbyhq.com/docs/public-job-posting-api) documents primary and secondary locations, workplace type, employment type and description. [SmartRecruiters](https://developers.smartrecruiters.com/docs/objects#jobad) documents employment type and separate description, qualifications and additional information sections. The field selection and evidence checks are Hedwigs decisions.

**Local evidence.** The two new positive [application tests](../tests/assistant.integration.ts) initially returned generic updates. After the change, 18 focused integration tests on fresh local PostgreSQL and 76 focused unit tests passed, including the [saved baseline cases](../src/server/agent/job-providers.test.ts).

* Web retained the saved field names after a rename and a repeat check. A closure replaced them. Reading the brief left the alert unread and caused no new provider request, model call or send.
* Expo showed only the latest change after reconnect. Dismissing it kept older changes hidden. A fabricated field list inside a task label did not appear.
* Invalid provider fields produced an uncertainty notice without hiding a valid Greenhouse link. Tests also rejected reordered, duplicate and unknown fields and a mismatched posting URL. The initial Ashby test fixture nested secondary locations. Matching the existing flat, sorted representation confirmed a returning listing with reordered secondary locations stays silent.

### Greenhouse and Lever field changes

Ask **“Aaj ka brief job updates ke saath dikhao”** in personal chat. For example, “Job mein badlav · salary range aur workplace” means the last unread check found changes in both fields. Follow the verified link for the actual figures and terms. The daily check saves hashes and names the fields in the alert. Reading the brief does not contact the job board.

**Public sources reviewed with Firecrawl on 25 December 2026.** The [Grok Bot briefing example](https://docs.grok.com/grok-bot/use-cases) highlights changes. The [Greenhouse Job Board API](https://developers.greenhouse.io/job-board.html) supplies the title, location name and content. The [Lever Postings API](https://github.com/lever/postings-api) documents global and EU endpoints, title, location, commitment, team, description, lists, pay range and workplace type. Hedwigs compares these fields locally.

**Evidence.** All three new [worker and chat scenarios](../tests/assistant.integration.ts) reproduced generic alerts before the fix. Afterward, 21 focused integration tests passed on a fresh local PostgreSQL database with mocked providers. The 81 focused unit tests included [provider checks](../src/server/agent/job-providers.test.ts) for stale or incomplete snapshots, optional pay, incorrect posting IDs and invalid field lists.

* Greenhouse stayed silent on reordered JSON with an unchanged legacy digest. After a database reconnect, web chat identified location and description. An identical check added no second event. Neither the posting text nor the internal hashes appeared in the task list.
* Lever global and EU each preserved one generic alert when the posting had already changed before the first field comparison. The next change named pay and workplace in Expo chat. A label imitating an update supplied no fields. Both brief reads together added zero provider calls.

**Limits.** An old digest alone cannot identify individual changes. If it differs, the worker sends a generic alert and starts the next comparison from the new snapshot. A formatting edit to HTML can count as a content change.

### Lever secondary locations

If a posting still lists Pune as its primary location but adds Bengaluru, the watch now reports “Updated location.” Ask **“Aaj ka brief job updates ke saath dikhao”** to see “Job mein badlav · location” and a link to the posting. The link gives the current locations. The watch retains only hashes of the provider’s location data.

**Public sources checked with Firecrawl on 25 December 2026.** The [Lever Postings API](https://github.com/lever/postings-api) documents global and EU endpoints and says the primary `categories.location` also appears in `categories.allLocations`. [Grok Bot’s morning brief](https://docs.grok.com/grok-bot/use-cases) illustrates highlighting changes. Hedwigs compares a set locally without a model call.

**Local evidence.** Both [worker and chat tests](../tests/assistant.integration.ts) initially missed the addition. An initial fix required the optional list and failed five cases. After correcting that, 23 focused integration tests passed on fresh local PostgreSQL with synthetic providers, alongside 84 focused unit tests including [snapshot checks](../src/server/agent/job-providers.test.ts).

* Across eight worker checks per region, adding and then removing one city produced exactly two alerts. Reordering, repeating a city, missing data and an identical check produced none. Each web and Expo brief used the saved result without another provider call, including after a database reconnect.
* A title change survived an incomplete list. Simultaneous title and location changes named each field once. A new primary was detected even with the same set. A damaged location digest reinitialized silently when the old whole-posting digest still matched.

**Limits.** Comparison starts with the first complete list containing the primary. General alerts identify the field only. Spelling and capitalization differences can still count as changes.

### One-time Lever city alerts

Include one public Lever posting link before or after the request. Activate the proposed watch in Automations. The first check is due on activation, then daily for up to 366 checks within a year. A match ends the watch. A closed posting ends it separately.

| Example | When the alert fires |
|---|---|
| “Bengaluru mein ye job available ho toh mujhe batana” | The first check that lists Bengaluru, including an immediate primary match. |
| “Tell me when this job is no longer listed in York” | A check verified York earlier, then a complete list omitted it. An initial absence or a missing list stays silent. |

**Sources checked with Firecrawl on 25 December 2026.** The [Lever Postings API](https://github.com/lever/postings-api) identifies the global and EU endpoints and includes the primary location in the full list. [Grok Bot examples](https://docs.grok.com/grok-bot/use-cases) illustrate following a watch and briefing users on relevant changes. Hedwigs checks the one linked posting locally. The requested city is never sent as a provider search or inferred from memory.

**Evidence.** The first three [integration scenarios](../tests/assistant.integration.ts) initially fell through to the mocked model. With the change, 27 focused integration tests passed on fresh local PostgreSQL and 95 focused unit tests passed, including the [request examples](../src/lib/job-request.test.ts).

* Web, Telegram and WhatsApp requests for the same location produced one inactive watch. Before activation and on another user's wake there were zero provider calls. Two checks with duplicate dispatch and a database reconnect produced one completed match and one event. A personal brief added no model call, provider read or send.
* Expo used the EU watch. “New York” did not match “York”. Six checks including missing, malformed and incomplete lists produced one removal alert. The Hinglish brief dropped it after dismissal.
* A primary match worked on the first check. A mismatched city receipt was withheld and an inconsistent stored condition failed before fetching. General, listing and removal watches stayed separate. Canceled watches performed no reads.

**Limits.** Matching ignores case, extra spaces and equivalent Unicode forms. “Bengaluru, India” and “Bengaluru” are distinct. A daily poll can miss a short-lived listing.

### Lever location choices

If a watch for Portland has never matched, ask “Show me today's brief with job updates” in personal web or Expo chat. When the watched posting lists “Portland, ME” and “Portland, OR”, the brief can offer both with a source link. Reply immediately in the same chat within 15 minutes, for example “Watch job location 2” or “Job location 2 track karo”. Review and activate the separate alert in Automations. The original watch keeps running.

**Research and design, 25 December 2026.** Firecrawl retrieved the [Lever location contract](https://github.com/lever/postings-api), [Grok Bot briefing examples](https://docs.grok.com/grok-bot/use-cases) and [MDN's region name reference](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DisplayNames/of). Lever includes the primary location in the full list. Hedwigs uses that list and requires the same city followed by a comma, a space and either a literal two-letter uppercase code or an English region name recognized locally. It never guesses what a code means. Only an explicit personal brief with job updates offers choices. No extra provider search, automatic activation or unsolicited notification occurs.

**Evidence.** Three [chat and worker regressions](../tests/assistant.integration.ts) first reproduced missing choices. Two further assertions exposed a repeated suggestion and a collision with “Show more”. After the fixes, 27 focused integration cases passed on fresh PostgreSQL and 96 [provider](../src/server/agent/job-providers.test.ts), job and brief unit tests passed.

* Web restored the selection after a database reconnect. The new watch made zero provider calls before activation and recorded one event on a match. The original alert still matched independently.
* Expo kept the EU board and removal condition in Hinglish. An initial absence stayed silent. A verified presence followed by absence fired once.
* A different owner, Telegram, a new thread, an intervening reply, timeout, a later poll and a paused source could not create a watch from the list. An unrelated follow-up kept the options out of the model prompt.

#### When the newest watch has no useful choices

The initial location list draws from up to six recent eligible watches. If the latest posting has only saved locations or invalid evidence, the brief can offer the next posting with an unsaved option. It still shows just one source link and one numbered list. A numbered reply uses the list the user saw, even if another job has since moved to the top. If the numbers on that list have changed, the user must request a fresh brief.

**Sources checked via Firecrawl on 25 December 2026.** [Grok Bot's morning briefing](https://docs.grok.com/grok-bot/use-cases) calls out items needing attention. [Lever](https://github.com/lever/postings-api) includes the primary location in the full list. [PostgreSQL](https://www.postgresql.org/docs/current/queries-limit.html) recommends a unique order for limited queries. Hedwigs orders checks by update time, breaking ties by task ID. Six watches and up to three labels each are local limits. The [brief reader](../src/server/agent/city-choices.ts) checks up to 18 keys in one additional database query regardless of how many candidates it skips.

**Regression evidence.** Both new [integration tests](../tests/assistant.integration.ts) failed on the previous implementation. After the fix, 29 focused tests passed against fresh loopback PostgreSQL with mocked providers.

* Two postings on Lever global and EU shared a city. After the EU option was saved, Expo displayed the global posting. A stale reply to the EU list created nothing. After the EU option became available again and the database reconnected, “Job location 1 track karo” proposed just the displayed global alert for review. The original stayed unchanged. Briefing and selection added zero provider reads, model calls, sends or notifications.
* Six damaged records kept a seventh watch outside the window. Pausing one brought the valid watch into view. Invalid, duplicate and instruction-like labels stayed hidden. Saving the first option in a separate chat renumbered the next brief. The old number could not silently choose the second location.

#### Another job in the same brief

When a personal job brief offers another posting, reply “Agli job ki locations dikhao” or “Show locations for another job”. The next list uses numbers 4 to 6. Reply with a number from that list, such as “Job location 5 track karo”, to propose a separate alert. Both steps share the original 15-minute window. Activation in Automations is still required.

**Sources checked via Firecrawl on 26 December 2026.** [Grok Bot](https://docs.grok.com/grok-bot/use-cases) describes morning briefs that surface items needing attention. [Lever](https://github.com/lever/postings-api) includes the primary location in its full list. [PostgreSQL](https://www.postgresql.org/docs/current/queries-limit.html) recommends a unique ordering for bounded results. The [local implementation](../src/server/agent/city-choices.ts) ranks up to twelve eligible personal watches and pins at most one alternative with a different posting URL. It uses only saved evidence. When the newest six have no usable choices, a hint can still unlock an older result. A hint alone cannot select a location.

**Evidence.** Four [application scenarios](../tests/assistant.integration.ts) failed before implementation. After adding a further test for stale numbering, all 38 focused integration tests passed using fresh local PostgreSQL databases and mocked providers. The job, brief and provider suites passed 216 unit tests.

* After reconnect, Expo switched from the EU posting to the global one. Selecting number 5 proposed only Portland, OR. No inference, provider fetch, notification or send occurred during the brief, follow-up, selection or pre-activation wake. A match after activation produced one event.
* An intervening turn, old number, replay, expiry, a new poll or a location saved elsewhere could not create a new watch. A seventh watch was reachable and a thirteenth stayed outside the limit.
* Telegram and WhatsApp requested a personal chat. Another owner received HTTP 404. The later model prompt omitted the alternative locations and private cursor.

#### Saved locations by Lever link

Send “Show saved locations for this job” or “Is job ki saved locations dikhao” with one Lever posting or application link in personal web or Expo chat. The [lookup](../src/server/agent/city-choices.ts) can reach a watch that no longer appears in a brief. It shows up to three unsaved alternatives from the most recent eligible location watch for that posting. These are saved observations and may have changed. Reply with a displayed number within 15 minutes to propose an alert. Review and activate it separately in Automations.

**Sources checked via Firecrawl on 26 December 2026.** [Lever’s Postings API](https://github.com/lever/postings-api) documents separate global and EU hosts, posting and application URLs, and the primary location in `allLocations`. [PostgreSQL](https://www.postgresql.org/docs/current/functions-json.html) documents JSON field extraction and missing keys. [Grok Bot’s action guidance](https://docs.grok.com/grok-bot/approvals-security-and-privacy) describes reviewing the target, scope and values. Hedwigs matches the exact board, company and posting ID before ranking. Only the owner’s active personal watches with current, validated choices qualify. A link alone prompts for intent.

**Evidence.** Three [chat regressions](../tests/assistant.integration.ts) reached the mock model before the change. The first typecheck caught a redundant string ID passed to a UUID fixture. Reusing the fixture ID fixed it. All 41 focused integration tests and 229 [job](../src/lib/job-request.test.ts), provider and brief unit cases passed with synthetic data.

* With twelve newer postings and one UUID shared across boards, web found the global posting from its application link. Expo showed the EU choices in Hinglish. After reconnect, selecting a location proposed one inactive EU removal alert. The original watch stayed unchanged. No additional model stream or provider fetch occurred.
* A bare link, invalid host, missing or multiple links, attachment, organization session, Telegram and WhatsApp triggered no saved watch query. Another user saw no choices. A later check, pause, intervening turn or expiry invalidated selection.
* The later model prompt and rolling summary omitted the saved list and tracking parameter. The summary retained an unrelated interview question.

#### Saved locations by city and condition

In personal web or Expo chat, include one Lever link with “Show saved locations for this job in Portland” or “Is job ki Portland wali saved locations dikhao”. If both types of watch have alternatives, reply “Job listing alert” or “Job removal alert”. In Hinglish use “Listing wala alert” or “Hatne wala alert”. Pick a displayed location within 15 minutes of the original request. Activate the proposed alert separately in Automations.

**Research via Firecrawl on 26 December 2026.** [Lever](https://github.com/lever/postings-api) includes the primary location in `allLocations`. [MDN](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/normalize) describes canonical normalization. [Grok Bot](https://docs.grok.com/grok-bot/approvals-security-and-privacy) recommends checking the target, scope and values of actions. Hedwigs uses its existing exact city keys and asks which condition the user means before offering numbers. It makes no inference about nearby places.

**Verification.** Four new parser cases and three [chat cases](../tests/assistant.integration.ts) failed before implementation. A further regression caught the condition reply in a later model prompt. After the fix, 233 focused unit tests and 45 focused integration cases passed with mocked providers and isolated PostgreSQL.

* Web found Portland behind twelve newer city watches on the same job. A partial name and a two-city request produced no alternatives. The link's tracking parameter could not change the city.
* After a database reconnect, the Expo client chose removal in Hinglish and proposed one inactive alert for Portland, CA. Both original watches stayed unchanged. Looking up and choosing needed no extra provider call or model stream.
* An early number, pause, expiry, different thread and intervening question produced no new alert. Another user, Telegram and WhatsApp received no saved choices. The next model prompt excluded the condition reply, location alternatives and tracking parameter.

#### Last successful Lever location check

Saved location lists now show when Hedwigs checked the posting, in the reader’s local time. For example, “Aakhri check · Mar 12, 2027, 5:31 PM GMT+5:30” refers to a saved observation. Open the posting link for current availability. Looking up the saved list does not contact Lever.

**Research via Firecrawl on 26 December 2026.** [Grok Bot’s briefing example](https://docs.grok.com/grok-bot/use-cases) asks what changed since yesterday. [Lever](https://github.com/lever/postings-api) describes the primary location and `allLocations`. Neither establishes when Hedwigs checked the posting. The [worker](../src/inngest/jobs/assistant.ts) records its own [UTC instant](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/toISOString) on a successful check. The [chat handler](../src/server/agent/city-choices.ts) uses [Intl date formatting](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat/DateTimeFormat) with the request timezone and a short GMT offset. The 24-hour cutoff follows Hedwigs’ daily polling interval.

**Verification.** Three new [integration cases](../tests/assistant.integration.ts) failed before the change. With the fix and a fourth outage case, 49 focused integration tests and 233 focused unit tests passed using synthetic data and mocked providers.

* The same check appeared at 5:31 PM in Kolkata and 1:01 AM the next day in Auckland. A web list accepted an Expo selection after reconnect, creating just one inactive proposal. A Hinglish removal choice displayed only that watch’s timestamp.
* A simulated 503 left the previous observation time unchanged and hid its list during retry. Across the New York daylight saving transition the successful checks appeared at 1:59 AM GMT-5 and 3:01 AM GMT-4. An old selection could not create a watch.
* Legacy lists disclosed missing check times. Malformed, future and 24-hour-old timestamps produced no list. A selection crossing the age limit failed even within the 15-minute reply window.

#### Pending Lever location retries

In personal web or Expo chat, ask “Show saved locations for this job” or “Is job ki Bengaluru wali saved locations dikhao” with one Lever link. When no usable list is available and an active city watch has a verified retry, Hedwigs shows the next due time in your timezone. If it is already due, the reply says the result is pending. Ask again after the check to see the latest options. This lookup does not start a poll or offer a location number while waiting.

**Research via Firecrawl on 26 December 2026.** [Lever](https://github.com/lever/postings-api) documents separate global and EU posting endpoints. HTTP [429](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/429) indicates rate limiting and [503](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/503) indicates temporary unavailability. [Inngest](https://www.inngest.com/docs/guides/scheduled-functions) documents recurring cron triggers. Hedwigs’ [worker](../src/inngest/jobs/assistant.ts) already uses one and two minute delays and a minute sweep. The reply describes the saved due time. It cannot predict provider recovery or worker completion.

**Verification.** Three [chat regressions](../tests/assistant.integration.ts) initially returned an empty lookup during retries. The first implementation used the wrong SQL column for the run’s task ID. Five tests caught the error. After matching the migration’s `"taskId"` column, 53 focused integration cases and 233 focused unit tests passed with synthetic data and mocked providers.

* A 503 after a successful check showed a scheduled retry after reconnect, then a due message. An old number created nothing. The next successful check restored the saved list. Status checks used no extra provider call or model stream. The later interview prompt omitted the retry time and tracking parameter.
* Expo displayed the first retry in Hinglish after a 429 on a new EU watch. A different user, city, host region, company or posting received no retry details. Telegram and WhatsApp directed the user to personal chat.
* A second failure moved the due time by two minutes. Pause, cancellation, an unmatched attempt, an inconsistent key, a retry at expiry, exhausted budget and terminal failure all suppressed the retry message.

#### Job watch retry timing

Public job watches for Lever (global and EU), Greenhouse, Ashby and SmartRecruiters now respect a provider’s requested wait on HTTP 429 or 5xx. If a board asks for five minutes, a personal Lever location lookup shows the saved due time in the user’s timezone. A check may run later depending on the minute sweep. If the wait reaches or crosses the watch deadline, the watch stops with one explanation.

**Research via Firecrawl on 26 December 2026.** [RFC 6585 §4](https://www.rfc-editor.org/rfc/rfc6585.html#section-4) permits a retry hint on HTTP 429. [RFC 9110 §10.2.3](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3) defines delay seconds and HTTP dates, including their use on 503. [§5.6.7](https://www.rfc-editor.org/rfc/rfc9110.html#section-5.6.7) specifies the accepted date formats. Hedwigs keeps its existing minimum delays and uses [Inngest’s scheduled trigger](https://www.inngest.com/docs/guides/scheduled-functions) to pick up eligible checks from PostgreSQL.

**Verification.** Three new [worker regressions](../tests/assistant.integration.ts) reproduced an early retry and two impossible retries before the fix. Then 57 focused integration cases passed on fresh local PostgreSQL with mocked providers, along with 266 focused unit tests including [header validation](../src/server/rate-limit.test.ts).

* A Lever 429 requested 300 seconds. After reconnect, chat showed 5:36 PM in Kolkata. A subsequent 503 specified a date seven minutes later. Wakes one millisecond early made no request. Concurrent wakes at each deadline fetched once each. The recovered city match emitted one event and stopped.
* A delay ending exactly at expiry and a date beyond it each produced one blocked event and no pending retry. Greenhouse kept its one and two minute minimums for a malformed and a short hint, then stopped on the third failure.

#### Pending job retries

Ask “Which of my job watches are waiting for a retry?” or “Meri pending job retries dikhao” in personal web or Expo chat. Leave out links. The [list](../src/server/agent/job-retries.ts) shows up to five postings or location alerts, earliest retry first, in the current timezone. A due retry still awaits a result. Ask again after the worker runs to see which watches remain.

**Research via Firecrawl on 26 December 2026.** [Grok Bot’s results guide](https://docs.grok.com/grok-bot/files-and-results) separates observations from inferences. [Lever’s API](https://github.com/lever/postings-api) distinguishes global and EU sites. Hedwigs preserves both destinations and describes each location condition as an alert. A saved [retry deadline](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Retry-After) says nothing about whether a job is available.

**Local verification.** All 436 focused unit tests passed, including 31 [request cases](../src/lib/job-retry-request.test.ts). A regression test reproduced a malformed record with null board and source appearing as Greenhouse. After the fix, 32 [focused integration tests](../tests/assistant.integration.ts) passed on a fresh PostgreSQL database with synthetic users and mocked providers. Four new scenarios covered the following behavior.

* A Greenhouse 429 showed 5:31 PM in Kolkata and 7:01 AM in New York. Expo showed the retry due after reconnect. A 503 moved it to 5:33 PM in Kolkata. A successful check cleared it while Ashby and SmartRecruiters stayed on the list. Asking for the list made no provider, model or delivery calls.
* Lever global and EU postings with the same ID stayed separate. Pausing the Pune listing alert preserved the removal alert and the general watch.
* A matching settled run and a saved failure count were required. Expired, exhausted, ambiguous and contradictory rows did not displace eligible watches. Six tied deadlines yielded five results in stable order. Canceling the sixth removed the overflow hint.
* Another owner saw an empty list. Linked Telegram and WhatsApp chats, organization sessions, attachments and link-qualified requests did not read the list. The next model prompt omitted it. A database error produced an unavailable response.

**Limits.** One ordered query returns at most 65 candidates for validation. If it reaches that bound without six verified results, Hedwigs reports that it could not verify the list.

#### Next retry from a job list

In personal web or Expo chat, ask “Meri pending job retries dikhao” and then “Doosri wali ka retry kab hoga?” or “When will the second job retry?” Use positions one to five in the very next turn, within 15 minutes. The answer names the posting, includes any location condition and shows the time in the current chat timezone. A due check still awaits a result. Asking does not run it.

**Research via Firecrawl on 26 December 2026.** [Grok Bot’s chat guide](https://docs.grok.com/grok-bot/chat-and-collaboration) describes replying to a specific message. [Lever](https://github.com/lever/postings-api) has separate global and EU destinations. [HTTP Retry-After](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3) describes a wait before a follow-up request. Hedwigs checks the [previous reply](../src/server/agent/follow-up.ts) against the [current list](../src/server/agent/job-retries.ts) before reporting a saved deadline. A generic “second one” works after either a job or a release list. Explicit job and repository questions require the matching list.

**Local verification.** Before implementation, three new [app cases](../tests/assistant.integration.ts) reproduced an unrelated GitHub clarification or a generic model response. The final focused run passed 651 unit cases including 40 [request tests](../src/lib/retry-time-request.test.ts), and 37 integration cases on a fresh PostgreSQL database. Four new scenarios used synthetic identities and mocked providers.

* Web and Expo agreed on the Pune listing alert for a Lever EU posting despite a removal alert and a global posting with the same ID. After reconnect the same deadline appeared as 12:02 PM UTC and 7:02 AM in New York. At and after the deadline the result stayed pending. The follow-up made no model, board or notification calls. Neither the private list reference nor the selected alert entered the next model prompt.
* Pausing another watch on a second client shifted the order. The old position required a fresh list. Replacing a watch with the same link and deadline also invalidated the position.
* Changing only the location condition from listing to removal invalidated the earlier reply even with the same task version and timestamp.
* Cross-list requests, another owner, linked Telegram and WhatsApp chats, links, intervening turns and expired references yielded no job details. Neither retry list could continue a quiet-hours summary.

**Limits.** No live boards or physical devices were tested.

#### Job retry from a posting link

In personal web or Expo chat, send one supported posting link before or after “Is job ka retry kab hoga?” or “When will this job retry?” The [lookup](../src/server/agent/job-retries.ts) checks the owner’s current watches for that regional posting, including those outside the five displayed retries. If several watches match, even if one is healthy or paused, Hedwigs asks which alert you mean and withholds the time. Repeat the regional link with “When will the general job watch retry?”, “When will the Pune listing alert retry?” or “Pune wale removal alert ka retry kab hoga?”

**Research via Firecrawl on 26 December 2026.** [Grok Bot chat](https://docs.grok.com/grok-bot/chat-and-collaboration) supports directing a question to a particular message. Here the link identifies the subject. [Greenhouse](https://developers.greenhouse.io/job-board.html) identifies a posting by board token and job ID. [Lever](https://github.com/lever/postings-api) separates global and EU endpoints. [HTTP Retry-After](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3) specifies a wait before a follow-up request. A due time or a cleared retry alone cannot establish whether the job is open.

**Local verification.** All four new [chat scenarios](../tests/assistant.integration.ts) initially fell through to the model. With synthetic owners and mocked providers, 699 focused unit cases including 48 [parser cases](../src/lib/linked-job-retry.test.ts) and 40 integration cases passed on the final focused run using a fresh local PostgreSQL database.

* Web found the seventh posting. Expo showed the same instant after reconnect, 5:33 PM in Kolkata and 12:03 PM UTC. At the deadline the result stayed pending. After a successful worker check the retry cleared. Asking made no board, model or delivery calls and the details stayed out of later prompts.
* Identical Lever IDs on separate hosts and three different deadlines for general, listing and removal watches resolved independently. A wrong city never selected another alert. A storage error returned an unavailable response.
* Another owner, workspace chat, linked Telegram and WhatsApp chats, attachments, malformed links and multiple links received no private watch details.

**Limits.** No live boards or physical devices were tested.

#### Choosing a job alert in the next reply

If “Is job ka retry kab hoga?” with one posting link matches multiple watches, answer the clarification in the same personal chat within 15 minutes. Use “Pune wali listing”, “Pune removal” or “general watch”. The next reply can come from another device. A change to the original set of alerts, a replacement watch, a different version or a changed pending retry requires a fresh question with the link.

**Research via Firecrawl on 26 December 2026.** [Grok Bot chat](https://docs.grok.com/grok-bot/chat-and-collaboration) describes replying to a specific message. [Lever](https://github.com/lever/postings-api) distinguishes global and EU hosts. Hedwigs checks the [previous turn](../src/server/agent/follow-up.ts) and [current watches](../src/server/agent/job-retries.ts) in one [PostgreSQL repeatable read snapshot](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-REPEATABLE-READ). The server compares the original question ID, answer, timestamp and ordered watch identities, versions, regional keys and pending deadlines. Healthy and paused watches count toward ambiguity.

**Local verification.** Before routing, four new [integration scenarios](../tests/assistant.integration.ts) got the generic model reply. The final focused run passed 571 unit cases, including 38 new [choice cases](../src/lib/linked-job-retry.test.ts), and 50 integration cases with synthetic owners, a fresh local PostgreSQL database and mocked providers.

* Identical regional posting IDs stayed separate. Web selected the EU removal at 5:31 PM in Kolkata, Expo selected listing at 12:02 PM UTC after reconnect and web selected the general watch at 7:03 AM in New York. At the deadline the result remained pending. Selection made no model, board or delivery calls. A later model prompt omitted the private exchange.
* Worker recovery, replacement with the same deadline, a version change, a wrong city, expiry and an intervening turn yielded no retry time. A second owner, linked chats and attachments received no watch details. The question could not continue a retry list or quiet summary.
* A fifth scenario preserved “Snow removal” as a normal topic and scheduled a reminder ending in “my listing” after a clarification.

**Limits and next evaluation.** The shortcut requires a complete set of at most 64 valid posting matches. Larger or invalid sets keep the full-link prompt. No live providers or physical devices were tested. Next evaluate a city-only reply when listing and removal watches coexist, asking for the missing condition without guessing.

#### GitHub release checks during rate limits

An activated public GitHub watch keeps its last verified version while GitHub asks it to wait. If the latest release check returns 404 and uses the final request, the [reader](../src/server/agent/releases.ts) waits before attempting any more reads. A subsequent wake starts with the latest release again. Until GitHub confirms that the repository is public, the worker will not record an empty initial baseline.

**Research via Firecrawl on 26 December 2026.** GitHub documents [unauthenticated public release reads](https://docs.github.com/en/rest/releases/releases#get-the-latest-release) and [ambiguous 404 responses](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api). Its [rate limit guidance](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#exceeding-the-rate-limit) describes 403 and 429 responses, secondary limits and quota reset times. Hedwigs uses the latest of the reset when quota is exhausted, a valid retry hint and the existing one or two minute backoff. Each watch retains its attempt budget and three consecutive failure limit.

**Verification.** Four of five new [worker cases](../tests/assistant.integration.ts) failed before the change. Afterward, 24 focused integration cases passed on a fresh local PostgreSQL database with mocked providers, plus 228 focused unit tests.

* A ten minute reset outlasted a three minute retry hint. After reconnect, an early wake made no request and concurrent due wakes fetched once. The change from v1 to v2 produced one event and appeared in a Hinglish brief without another fetch.
* An exhausted 404 skipped the immediate second read. A later visibility check requested a seven minute wait. A verified public repository without a release then established an empty baseline with no alert.
* Invalid or unrelated reset values left local delays intact. Cancellation stopped the next read. A wait reaching expiry produced one blocked event without disclosing the provider error.

**Limits.** Separate watches do not coordinate a shared GitHub quota. Live throttling and physical devices remain unmeasured.

#### Hinglish GitHub release watches

Try “Is repo ki releases track karo https://github.com/owner/repository” or “https://github.com/owner/repository ki nayi release aaye toh mujhe batana”. Use the real owner and repository. Web, Expo, Telegram and WhatsApp share this command. Activate the proposal in Automations. The first verified check establishes a baseline. Later daily checks report a newer stable release. Repeating the command leaves paused watches paused. “Track mat karo” makes no change to an existing watch. Use Automations to pause or cancel one.

**Research via Firecrawl on 26 December 2026.** GitHub’s [latest release endpoint](https://docs.github.com/en/rest/releases/releases#get-the-latest-release) supports unauthenticated public reads and excludes drafts and prereleases. GitHub also offers [repository notification settings](https://docs.github.com/en/subscriptions-and-notifications/get-started/configuring-notifications). Hedwigs stores a local watch and does not change those settings.

**Local verification.** 279 focused unit cases passed, including 32 [release request cases](../src/lib/release-request.test.ts). A fresh PostgreSQL run passed 20 [focused integration tests](../tests/assistant.integration.ts) with synthetic users and mocked providers. No baseline failure count was measured.

* Web, Expo after reconnect, Telegram and WhatsApp produced one inactive watch for the same owner despite mixed case and a releases page URL. No inference or GitHub read occurred before activation. The first read after activation used the normalized URL and emitted no alert.
* Duplicate requests on active and paused watches reported the current state. A negative command left the saved task unchanged. Missing, invalid and competing links yielded a clarification without a proposal or model call.
* Direct tool calls with a mismatched target, multiple URLs, common negations, issue tracking or a prerelease request created nothing. A valid natural-language release request still needed activation.

**Limits.** These rules cover specific phrases. No live provider or physical device was exercised.

#### GitHub release watch status

In personal web or Expo chat, try “Is repo ki release watch kab check hogi? https://github.com/owner/repository” or “When is the next release check for https://github.com/owner/repository?” with one public repository link. The answer uses the saved schedule in your current timezone. It distinguishes the next daily check from a retry. When the time has arrived and no result is ready, it says so. Asking leaves the watch unchanged.

**Research via Firecrawl on 26 December 2026.** GitHub documents [server-directed waits and quota resets](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#exceeding-the-rate-limit). Inngest documents [scheduled functions](https://www.inngest.com/docs/guides/scheduled-functions). The [Hedwigs worker](../src/inngest/jobs/assistant.ts) scans due work in batches. A saved wake therefore indicates eligibility and cannot guarantee the actual execution time. The [status lookup](../src/server/agent/release-status.ts) uses [PostgreSQL JSON operators](https://www.postgresql.org/docs/current/functions-json.html) to check watch identity and cadence without returning stored task or provider text.

**Local verification.** 294 focused unit tests passed, including 47 [release request cases](../src/lib/release-request.test.ts). A fresh local PostgreSQL database passed 28 [focused integration cases](../tests/assistant.integration.ts), including five new status scenarios with synthetic accounts and mocked providers.

* After reconnect, the same watch showed 5:30 PM in Kolkata and 7:00 AM in New York on 13 March. Pausing removed the time. Canceling removed the watch from results. A later model turn omitted the old status.
* A mocked HTTP 429 with a five-minute wait showed a retry at 5:35 PM in Kolkata. Expo recovered the retry after reconnect. At the deadline, chat reported a pending result. The original worker read was the only GitHub request.
* Pending activation, running, expired, exhausted, inconsistent and duplicate watches yielded no future time. The tests also cover an unfinished attempt, a storage outage, other owners, workspace scope, linked channels, attachments and competing links.

**Limits.** These phrases require an explicit link. Live timing and physical devices remain unmeasured.

#### Last successful GitHub release check

In personal web or Expo chat, ask “Is repo ko last successfully kab check kiya tha? https://github.com/owner/repository” or “When was the last successful release check for https://github.com/owner/repository?” with one public repository link. Hedwigs reports when its last verified check finished in your current timezone. Asking leaves the watch alone. A paused watch retains its history and the answer mentions the pause. Canceled and expired watches drop out.

**Research via Firecrawl on 26 December 2026.** GitHub’s [latest release response](https://docs.github.com/en/rest/releases/releases#get-the-latest-release) carries the release’s publication time. That value can stay the same through many checks. In Hedwigs a retry can also finish with the run state `waiting_for_event`. The [worker](../src/inngest/jobs/assistant.ts) records a reference to the verified attempt in the same [PostgreSQL transaction](https://www.postgresql.org/docs/current/tutorial-transactions.html) that finishes the run. The [status query](../src/server/agent/release-status.ts) matches the task, repository and attempt using [JSONB comparison](https://www.postgresql.org/docs/current/functions-json.html) before reporting the run’s end time. Upcoming checks and historical checks use separate phrases.

**Local verification.** 307 focused unit tests passed, including 60 [release request cases](../src/lib/release-request.test.ts). A fresh PostgreSQL database passed 32 [focused integration cases](../tests/assistant.integration.ts), including four new scenarios using synthetic accounts and mocked providers.

* A successful check on 12 March survived a 429 and a 503 on 13 March. Expo recovered the original date after reconnect. New York and Kolkata displayed the same instant. Duplicate worker wakes made one recovery read and advanced the time without a duplicate alert on the unchanged release. Status questions made no provider or model calls.
* A missing release counted only after the fallback confirmed the public repository. A private response supplied no success time. A paused watch retained the timestamp until expiry.
* Missing, mismatched, unfinished, future and retry evidence produced no timestamp. The internal reference stayed out of the task list and the previous answer stayed out of model history. Other accounts and linked channels received no history.
* Cancellation during a successful provider response prevented the superseded worker from updating the reference or sending an alert.

**Limits.** Existing watches need a fresh successful read to establish this evidence. The lookup covers current personal watches and specific phrases. No live provider or physical device was tested.

#### Pending GitHub release retries

Ask “Which of my release watches are waiting for a retry?” or “Meri pending GitHub release retries dikhao” in personal web or Expo chat. Leave out repository links for this list. Hedwigs shows up to five verified retries, earliest first, with links to the relevant releases pages. Times use the current chat timezone. A due check stays marked as pending until the worker runs. Ask again for a fresh list after recovery.

**Research via Firecrawl on 26 December 2026.** GitHub documents [waiting for Retry-After or quota reset](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#exceeding-the-rate-limit). The [lookup](../src/server/agent/release-status.ts) reads saved deadlines without waking workers or probing GitHub. PostgreSQL recommends a [unique order when limiting results](https://www.postgresql.org/docs/current/sql-select.html#SQL-LIMIT), so equal deadlines use repository name and task ID as tie breakers.

**Local verification.** 325 focused unit cases passed, including 78 [release request tests](../src/lib/release-request.test.ts). An additional in-memory PostgreSQL check executed the application’s lookup against 500 synthetic eligible watches. One SQL query returned six rows, the answer displayed the earliest five, and the overflow hint appeared. Production latency remains unmeasured.

A fresh local PostgreSQL database passed 36 [focused integration cases](../tests/assistant.integration.ts), including four new scenarios with synthetic users and mocked providers.

* After a 429, web showed the saved retry in Kolkata and New York time. Expo recovered the due state after reconnect. A subsequent 503 moved the retry time. The next successful read removed only the recovered repository. Listing caused no provider or model calls. A later model prompt omitted the old list.
* Six equal deadlines produced the same first five entries across reconnect. Pausing the sixth removed the overflow hint.
* A valid retry remained visible alongside expired, exhausted, canceled, duplicate and workspace watches, inconsistent watch keys and missing or unfinished attempts. Pausing the valid watch left no verified entries.
* Linked channels, workspace sessions, attachments and link-qualified requests never queried the private watch list. A database error produced a separate unavailable message.

#### Last successful check from a retry list

In the same personal chat, follow the list with “When did the second one last succeed?” or “Doosri wali repo last successfully kab check hui thi?” Hedwigs names the repository and gives the last verified check time in the requesting device’s timezone. Positions one through five refer to the visible links, in order. If no successful check is recorded, the answer says so.

**Research via Firecrawl on 26 December 2026.** [Grok Bot’s chat guide](https://docs.grok.com/grok-bot/chat-and-collaboration) describes replying to a particular message. Hedwigs supports a narrower case here, the immediate follow-up to a retry list. The [lookup](../src/server/agent/release-status.ts) uses [Prisma’s transaction option](https://www.prisma.io/docs/orm/v6/prisma-client/queries/transactions) for [PostgreSQL repeatable read](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-REPEATABLE-READ) so the position and successful attempt come from one snapshot.

**Local verification.** 345 focused unit cases passed, including 98 [release request tests](../src/lib/release-request.test.ts). A fresh local PostgreSQL database passed 39 [focused integration cases](../tests/assistant.integration.ts) with synthetic users and mocked providers. Three new scenarios covered the following behavior.

* After a failed poll on 13 March, the second entry still reported the 12 March success at noon UTC on Expo after reconnect and 7 AM in New York on web. The first entry had no verified success. The follow-ups made no model or GitHub calls and left both watches unchanged. The client history omitted the internal reference and a later model prompt omitted the exchange.
* Recreating the same repository with the same retry deadline, adding a visible entry or pausing the first watch made the old list unusable. Hedwigs asked for a link each time.
* Missing positions, a different chat, changed reply text, an intervening attachment or a 15-minute delay prevented selection. Another user received HTTP 404. Workspace, Telegram and WhatsApp requests directed the user to personal chat.

**Limits and next evaluation.** No live provider or physical device was tested. The reference lasts for one follow-up.

**28 December 2026 reconnect regression.** The first full run on `ebba1b7` passed 847 of 848 tests. The Expo reconnect check read the same two attempts in opposite orders. The [test fixture](../tests/assistant.integration.ts) now orders runs by the attempt number, which is unique within a task. It asserts both attempts exist and still compares complete records before and after reconnect. All three targeted release retry follow-up tests passed on a fresh database. Worker behavior is unchanged.

#### Next retry from a release list

Ask “Meri pending GitHub release retries dikhao” in personal web or Expo chat. In the very next turn, ask “Doosri wali ka retry kab hoga?” or “When will the second one retry?” Positions one through five follow the displayed order. Hedwigs checks the list again and names the repository alongside its scheduled time in the requesting timezone. When the deadline arrives, the answer says the result is pending. If the worker changes the schedule or recovers, ask for a new list. Use either a position or a repository link in a question.

**Research via Firecrawl on 26 December 2026.** [Grok Bot’s routines guide](https://docs.grok.com/grok-bot/skills-routines-and-automations) distinguishes scheduled work from a manual run. [GitHub’s REST guidance](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api) explains how long to wait after a rate limit. The [chat lookup](../src/server/agent/release-status.ts) reads the deadline saved by the worker without polling GitHub or starting another attempt.

**Local evidence.** Before implementation, 14 new [parser cases](../src/lib/release-request.test.ts) failed. Afterward, 365 focused unit tests passed, including all 118 release request cases. A separate in-memory PostgreSQL check ran the application lookup with 500 synthetic watches. The follow-up read two chat rows and six watch rows, selected the second of five visible links and reported its due result as pending. No extra query for the last successful check was needed. These row counts measure what the queries returned, not database scan cost or production latency.

Three [integration tests](../tests/assistant.integration.ts) cover web and Expo reconnect across timezones, the exact deadline and an overdue result, a worker reschedule at the same list position, recovery, and private chat boundaries. Providers are mocked. The first full run passed 452 of 453 cases. It correctly rejected the old position after a reschedule from 12:02 to 12:07 UTC and showed 5:37 PM in Kolkata from a fresh list. The Expo assertion expected GMT where the local runtime rendered GMT+0. The corrected check accepts either UTC label while requiring the same repository, date and minute.

**Limits and next evaluation.** Only an immediate reply to a recent list can use a position. No live GitHub account or physical device was tested.

#### Retry status from a repository link

Ask “Is this release retry still pending?” or “Is repo ka retry abhi bhi pending hai?” with one public GitHub repository link in personal web or Expo chat. You can start a new conversation. For a scheduled retry, Hedwigs shows the saved time in your current timezone. At the deadline it reports a pending result until the worker finishes. A successful check can clear the retry even if no new version was published.

**Research via Firecrawl on 26 December 2026.** [Grok Bot’s results guide](https://docs.grok.com/grok-bot/files-and-results) recommends separating observed facts from inferences. GitHub documents [when clients may retry](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#exceeding-the-rate-limit) and [which published release the API returns](https://docs.github.com/en/rest/releases/releases#get-the-latest-release). The [lookup](../src/server/agent/release-status.ts) reports success only when the worker recorded a successful read for the latest completed attempt on this watch. A deadline or a release publication date alone cannot establish that.

**Local verification.** The initial [request tests](../src/lib/release-request.test.ts) reproduced 11 failures. A second review exposed 17 more cases involving watch wording and ambiguous targets. All 403 focused unit cases passed after the fixes, including 156 release request cases. A fresh PostgreSQL fixture passed 46 [focused integration cases](../tests/assistant.integration.ts). Four new scenarios used synthetic users and mocked providers.

* A 429 kept the prior success separate from the scheduled retry. Web showed 7:05 AM in New York. After reconnect, Expo reported the retry due. A successful read of the same release cleared it at 12:05 UTC, displayed as 5:35 PM in Kolkata. Asking for status triggered no provider, model or notification calls.
* Missing, older, mismatched or contradictory success references and unfinished or future records could not establish recovery. An additional in-memory PostgreSQL check with 500 synthetic watches exposed a false success for a fabricated attempt zero. The query now requires a positive attempt number. All eight probes passed on rerun, each with one statement returning at most one row in this fixture.
* “Is the release watch retry still pending?” stayed read-only. When a successful check contradicted the reported failure streak, direct questions withheld the deadline, the list dropped the row and an earlier position required a fresh list. In the 500-watch fixture, 31 conflicting rows ahead of three eligible watches were excluded before the limit. All three eligible watches appeared in order without a false overflow warning.
* Another owner saw no current watch. Linked channels, workspace sessions and attachments could not read the private status. Two links prompted a clarification. A paused watch stayed paused.

**Limits and next evaluation.** A successful latest check does not prove that a previous failure occurred. No live provider or physical device was tested. The [job retry list](#pending-job-retries) extends this check to multiple providers and distinguishes location alerts for the same posting.

## Morning briefs and local deadlines

On 23 December 2026 Firecrawl retrieved the [Grok Bot morning briefing example](https://docs.grok.com/grok-bot/use-cases) and [PostgreSQL guidance on ordered limits](https://www.postgresql.org/docs/current/queries-limit.html). The example highlights changes requiring attention. PostgreSQL recommends a unique order when limiting results. Reserving one place for each category is a Hedwigs design choice.

The [shared briefing reader](../src/server/agent/briefing.ts) checks existing commitments for one owner and workspace. Each of two reads returns at most seven rows ordered by deadline and ID. The first six places include both categories when available. Dates and time zone distinguish tomorrow’s early alerts from today’s. “Aaj ka brief dikhao” and “Show me today's brief” are one-time reads. “Give me a morning brief” schedules a daily check.

The [integration tests](../tests/assistant.integration.ts) passed four focused cases on fresh local PostgreSQL, with a controlled clock for date boundaries and mocked external services.

| Scenario | Observed result |
|---|---|
| Two concurrent requests, then empty and repeated checks | One schedule. No empty or repeated notification. Other owners stayed out of the result. |
| Enable at 08:59 in Kolkata with seven pending reviews and a later reminder | Before the change the first wake was a day late. It now fires at 09:00 the same day. Competing workers produced one notice containing the five earliest reviews, the reminder and an overflow hint. A reminder edit produced one new notice. |
| One-time brief through chat, Telegram and WhatsApp | Matching output included the 23:59 alert and excluded local midnight, paused work and a different workspace. No new task or model stream. A new schedule after 09:00 starts the following day. |
| Workspace membership removed before a scheduled wake | The task stopped with no new event or workspace summary. |

The default brief does not fetch the inbox, calendar or files. A unified digest of changes since the last acknowledged brief and links to authorized source records remain open. Existing scheduled briefs can show a refreshed summary once when the new fingerprint replaces the previous format.

## Calendar overlaps in a personal brief

The [Grok Bot morning brief example](https://docs.grok.com/grok-bot/use-cases) includes calendar context. On 24 December 2026 Firecrawl retrieved Google’s [event list contract](https://developers.google.com/workspace/calendar/api/v3/reference/events/list) and [event resource](https://developers.google.com/workspace/calendar/api/v3/reference/events). The lower bound excludes events that have ended. The upper bound excludes events starting at the cutoff. The exclusive event end keeps back-to-back appointments separate. A nonempty page token can accompany an empty page. The installed Corsair Google Calendar 0.1.4 types include these fields.

“Show me today's brief with Google Calendar” and “Aaj ka brief calendar ke saath dikhao” request one personal calendar read. Hedwigs shows at most three timed ranges, links to recognized Google event pages and the first overlap among the checked events. It omits titles, invitees, notes and locations from the reply. It keeps local commitments visible if verification fails.

| Synthetic test | Observed result |
|---|---|
| [Web chat, Telegram and WhatsApp](../tests/assistant.integration.ts) | Before the change, the two new chat cases fell through to a generic model reply. After the fix all three channels reported the 10:30–11:00 Kolkata overlap. An untrusted title, notes, attendee address and off-domain URL were omitted. No new task, model stream or send. |
| Missing account, access revoked during the request, unavailable provider and incomplete page | The first three withheld calendar data. An empty page with a continuation token disclosed partial coverage. No private error or cursor appeared. |
| Personal request versus workspace and scheduled brief | The ordinary brief, workspace request and scheduled worker made zero calendar calls. |
| [Eight calendar tests](../src/lib/calendar-brief.test.ts) | Local date boundaries covered 23-hour and 25-hour days, skipped midnight and Kolkata. The tests checked duplicates, adjacent events, exclusions, invalid times, clipping, repeated hours and a clash beyond the three displayed slots. |

These checks used controlled clocks, local PostgreSQL and synthetic provider responses. Live account behavior, click-through and physical devices remain unverified. The one-page limit is 50 primary calendar events. Tentative busy events count as possible conflicts. All-day items and other calendars are outside the timed view. This is not a complete availability check. Files and a digest of changes since the last acknowledged brief remain separate work.

## Gmail priorities in a personal brief

On 24 December 2026 Firecrawl retrieved the [Grok Bot use cases](https://docs.grok.com/grok-bot/use-cases) and [Gmail labels guide](https://developers.google.com/workspace/gmail/api/guides/labels). Grok Bot describes ranking urgent inbox items and combining inbox and calendar context. Google documents that messages in a thread can carry different labels. Hedwigs checks the individual synced message that produced the priority.

Try “Aaj ka brief Gmail aur Calendar ke saath dikhao” in personal chat. “Show me today's brief with Gmail” requests only mail alongside local commitments. Up to three recent urgent or important threads appear, with local times and Gmail links. A user-applied priority is distinguished from a suggestion. “Aaj ka brief Gmail ke bina dikhao” returns the local brief. None of these requests changes a daily schedule.

The [source parser tests](../src/lib/brief-request.test.ts) passed 12 examples. Two new [integration scenarios](../tests/assistant.integration.ts) first fell through to a generic model response. After implementation all ten focused briefing and inbox scenarios passed with synthetic PostgreSQL data and mocked providers. The first full run caught an unrelated approval address in a shared test account. With a separate test user and the same privacy assertions, all 51 integration scenarios passed on a fresh database.

| Check | Observed behavior |
|---|---|
| Combined English web chat and Hinglish Telegram and WhatsApp requests | The replies matched. An older urgent suggestion preceded a newer manually marked important thread. No model stream, Gmail search, send, draft or task was added. |
| Message selection | Two valid links survived. Sent, draft, spam, trash, archived, read, stale, shared, malformed and foreign-account fixtures were absent. No subject, snippet, sender or scoring reason was copied. Four eligible threads produced three links and an overflow notice. |
| Dismissal and revocation | Dismissing the suggestion suppressed its link without marking mail read. Revoking access during a read withheld the cached results. |
| Scope and partial failure | Workspace requests withheld personal sources. If either app was disconnected, the other section and local commitments remained available. |

The Gmail section reads a bounded, 14-day local projection. Missing syncs, stale provider state or absent priority scores can cause omissions. The links use the Gmail web session on the device. Live account switching and link navigation remain unverified. Recurring connector access, coordinated changes since acknowledgment and document evidence remain future work.

## Next meeting prep

On 24 December 2026 Firecrawl retrieved the [Grok Bot meeting prep example](https://docs.grok.com/grok-bot/use-cases), [Google Calendar event fields](https://developers.google.com/workspace/calendar/api/v3/reference/events) and [event listing rules](https://developers.google.com/workspace/calendar/api/v3/reference/events/list). Grok Bot describes participants, previous contact and open threads. Google documents that the lower time bound filters by event end. An event in progress may therefore be in the results. The installed Corsair Calendar plugin 0.1.4 supports expanded events, attendee flags and page tokens.

Try “Prepare me for my next meeting today” or “Aaj ki agli meeting ka brief do” in personal chat. Hedwigs treats a future, timed, busy, regular event with at least one visible guest other than the user or a resource as a meeting. That rule is a product heuristic. A private invitation with hidden guests may be missed. A matching invitation can still be tentative. Recorded responses do not predict attendance.

The two [chat integration tests](../tests/assistant.integration.ts) first reproduced the generic model fallback. After the change, eight selected integration scenarios passed with mocked services and a fresh local PostgreSQL database. All 30 [calendar](../src/lib/calendar-brief.test.ts) and [request parsing](../src/lib/brief-request.test.ts) cases passed.

| Check | Observed result |
|---|---|
| Personal web chat and linked Telegram and WhatsApp | Each request read the primary calendar once. The same 10:30–11:15 AM Kolkata meeting, 45-minute duration, pending RSVP, two guest responses, event link and ten-minute overlap appeared. No model, mail search, send, draft or task was needed. |
| Scope and privacy | The response excluded invitation instructions, descriptions, attendee addresses and meeting join links. Workspace and unconnected users made no calendar call. A disconnect during the read suppressed the result. |
| Uncertainty | A partial page or omitted attendee list blocked a definitive answer. Simultaneous invitations produced a conflict notice. Midnight and the repeated daylight-saving hour preserved elapsed duration. |

The lookup covers one page of up to 50 primary calendar entries, ending at the next local date. Calendar alone cannot establish all conflicts, identify prior conversations or verify attendance. Physical devices, provider caching and link navigation remain untested.

[Chat home](interaction-research.md#chat-home-and-draft-shortcuts) now offers “Prep a meeting” alongside the personal day and inbox briefs. Web keyboard and Expo touch fixtures verified that selecting it focuses an editable request. A typed draft blocks replacement. The web workspace fixture offered the local brief and pending tasks instead of personal connector choices. No connected account was used in these UI checks.

## Guest inbox context

Try “Prepare me for my next meeting today with Gmail” or “Aaj ki agli meeting ka brief Gmail ke saath do” in personal chat. The default meeting request remains Calendar only.

Firecrawl retrieved the [Grok Bot meeting prep example](https://docs.grok.com/grok-bot/use-cases), [Calendar event fields](https://developers.google.com/workspace/calendar/api/v3/reference/events), [Gmail message fields](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages) and [Gmail label rules](https://developers.google.com/workspace/gmail/api/guides/labels) on 24 December 2026. Grok describes recalling a prior discussion and open threads. Google documents attendee visibility and responses, message-level labels and inbox ordering by internal date.

Hedwigs uses a narrower signal. An accepted or owner-organized meeting with one visible, non-declining human guest can qualify. The [selection rules](../src/lib/calendar-brief.ts) skip incomplete calendars, simultaneous meetings, hidden lists, extra guests and unknown responses. The [inbox read](../src/inngest/jobs/insight.ts) compares the lowercased address exactly, preserving dots and plus tags. It returns the latest eligible message from the past 30 days. The chat retains a Gmail link, local timestamp and read state. Nothing is marked read.

The new [entry-point regression](../tests/assistant.integration.ts) first returned the generic fixture response “hello”. With the change, all 11 focused integration scenarios passed on a fresh PostgreSQL database with synthetic accounts and mocked providers. The [parser](../src/lib/brief-request.test.ts) and [Calendar](../src/lib/calendar-brief.test.ts) suites passed 39 cases.

| Check | Observed result |
|---|---|
| English web and Hinglish Telegram and WhatsApp | All three linked the same 8:30 AM Kolkata unread message for the 10:30 AM meeting. A 7:30 AM read message qualified until the newer one appeared. No model, live mail search or send ran. |
| Isolation | A same-name sender missing the plus tag, a foreign account, shared mail, invalid thread IDs, mismatched headers or dates, duplicate From headers, archived, stale, future, sent, spam, draft and trash fixtures produced no link. No subject, snippet or address appeared. |
| Consent | Plain, opt-out and group requests skipped the guest query. A Gmail disconnect during lookup withheld the thread. Losing Calendar access while reading Gmail suppressed both results. |

Matching a From header does not authenticate a person. Sync gaps, complex address formats and aliases can omit relevant mail. A matching thread may concern a different topic or contain a newer outgoing reply. The next evaluation should separate those cases from unanswered questions with independently labeled examples. Live connector accuracy, mobile link navigation and intelligence parity remain unmeasured.

### Direct replies in meeting prep

Ask “Aaj ki agli meeting ka brief Gmail ke saath do” in a personal chat. Below the guest’s incoming message, **Reply in Sent · Jul 7, 9:00 AM** means the synced mailbox contains a later direct reply. A missing timestamp leaves reply status unknown. Calendar-only requests still skip Gmail.

Firecrawl checked [Grok Bot meeting prep](https://docs.grok.com/grok-bot/use-cases), [Dots across channels](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) on 29 December 2026. [RFC 5322 §3.6.4](https://www.rfc-editor.org/rfc/rfc5322.html#section-3.6.4) defines the parent link. Google documents [message timestamps and headers](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages), [threads](https://developers.google.com/workspace/gmail/api/guides/threads) and [SENT labels](https://developers.google.com/workspace/gmail/api/guides/labels), including imported mail.

The [existing Corsair cache query](../src/inngest/jobs/insight.ts) first selects the latest qualifying guest email. In the same personal account and thread, it matches one In-Reply-To to one Message-ID exactly after trimming spaces and tabs. Only the latest qualifying sent timestamp leaves the query alongside the original result. The [brief](../src/server/agent/brief-sources.ts) formats it in local time. Unusual IDs, multiple parents, raw-only or incomplete sync can hide replies. Headers can be forged. This signal establishes neither delivery nor topic relevance and triggers no follow-up.

The [chat regression](../tests/assistant.integration.ts) failed on the missing timestamp before the fix. All seven focused integration cases and 204 related unit tests passed afterward. Checks cover web, Expo, Telegram and WhatsApp, access loss, a new message in the same thread, wrong accounts, shared mail, duplicate headers, bad dates, drafts, trash, spam, automatic mail and calendar responses.

| Local chat POST through response text | Correct out of 40 | Median | p95 |
|---|---:|---:|---:|
| [Previous main](https://github.com/Mayank-saraswal/jacksparrow/commit/63dc4d11d29e197b2a9e699ca76dd475ea0ab9e9) | 20 | 17.5 ms | 30.7 ms |
| With direct reply evidence | 40 | 17.4 ms | 23.3 ms |

Both runs used fresh local PostgreSQL databases, a fixed clock and mocked providers. After four warm-ups, each language had ten matching and ten control requests in fresh conversations. Controls kept the valid replies in a workspace. Scoring required the correct meeting time, guest link, read state, privacy and reply status. Each turn used one Calendar call and one cache lookup, with zero Gmail API, model or send calls. These repeated fixtures measure routing and evidence handling. Live latency and broader task accuracy remain unmeasured.

## Automatic mail and reply watches

Firecrawl retrieved the [Grok Bot inbox and meeting examples](https://docs.grok.com/grok-bot/use-cases), [RFC 3834 §5](https://www.rfc-editor.org/rfc/rfc3834.html#section-5), [Gmail message fields](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages) and [Gmail label guide](https://developers.google.com/workspace/gmail/api/guides/labels) on 24 December 2026. The examples describe prioritizing mail and surfacing earlier discussions. The RFC defines one optional Auto-Submitted field. Gmail exposes message headers, labels and the internal timestamp.

Hedwigs uses a [metadata rule](../src/server/mail/gmail-reply.ts). A missing Auto-Submitted field or a single `no` keyword, including optional parameters, allows the remaining checks to run. Automatic, unknown, blank or repeated markers and duplicate From fields disqualify the message. [Recovery](../src/inngest/jobs/recover-replies.ts) filters before selecting the earliest match so a vacation response cannot permanently hide a later reply. [Guest context](../src/inngest/jobs/insight.ts) filters before selecting the latest message. The inbox retains the mail.

Three [entry-point cases](../tests/assistant.integration.ts) failed before the fix. All five focused cases passed afterward on a fresh local PostgreSQL database with synthetic data and mocked providers.

| Path | Observed result |
|---|---|
| [Gmail webhook](../src/inngest/jobs/sync.ts) | Structured and raw automatic responses left the watch and follow-up open. Sent mail also left them open. One subsequent eligible message completed the watch and resolved the follow-up even when the embedding budget was exhausted. A later callback preserved a dismissal. |
| Recovery after disconnecting the database client | Rejected messages produced zero events. Two concurrent sweeps produced one event keyed to the later eligible message. An automation marker inside quoted body text had no effect. |
| Personal meeting prep | With only excluded messages there was no inbox link. A newer automatic response left the eligible guest message visible in web, Telegram and WhatsApp replies. |

These checks cannot confirm human authorship or topic relevance. Some senders omit automation markers. The parser does not implement every form of RFC comment syntax. Cached recovery requires structured headers.

## Gmail read receipts and delivery reports

A read receipt can arrive in the watched thread from the expected person. Hedwigs keeps the report in the inbox and waits for a separate reply. A colleague can still reply with a forwarded report attached. Explicit meeting prep also skips reports when choosing the guest message and checking for a direct reply in Sent.

On 30 December 2026 Firecrawl checked [Gmail message parts](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages), [read receipts](https://www.rfc-editor.org/rfc/rfc8098.html#section-3), [delivery notifications](https://www.rfc-editor.org/rfc/rfc3464.html#section-2) and [forwarding reports](https://www.rfc-editor.org/rfc/rfc6522.html#section-1). [Grok Bot inbox and meeting examples](https://docs.grok.com/grok-bot/use-cases), [Dots proactive research](https://openai.com/index/introducing-dots/) and [OpenBot personal follow-ups](https://github.com/openbot-hub/openbot/blob/main/docs/architecture/agents.md#personal-follow-ups) informed the task.

The [shared filter](../src/server/mail/gmail-reply.ts) excludes top-level `multipart/report` in Gmail's `payload.mimeType` or Content-Type, even if Auto-Submitted is missing or says `no`. The [webhook](../src/inngest/jobs/sync.ts) also handles a folded raw header. [Recovery](../src/inngest/jobs/recover-replies.ts) filters before selecting the earliest match. [Meeting prep](../src/inngest/jobs/insight.ts) filters before selecting the latest guest message or Sent timestamp. No extra permission, body inspection or provider lookup is needed for this decision.

**Local verification.** Four [unit](../src/server/mail/gmail-reply.test.ts) and three [integration](../tests/assistant.integration.ts) cases failed before the change. All 19 focused unit and four selected integration checks passed afterward. A normal reply with a report attached completed the watch once across concurrent recovery attempts. The expected meeting links and Sent time survived on web, Expo, Telegram and WhatsApp.

| Two messages in one thread | Correct on [ca9768b](https://github.com/Mayank-saraswal/jacksparrow/commit/ca9768b2f40c6e41f771bcd29f7c05baa661ff67) | Correct after | Median before → after | p95 before → after |
| --- | ---: | ---: | ---: | ---: |
| Webhook, report then reply | 0/32 | 32/32 | 19.67 → 17.63 ms | 31.95 → 33.39 ms |
| Recovery, report then reply | 0/32 | 32/32 | 7.05 → 8.53 ms | 14.81 → 10.76 ms |
| Webhook, vacation response then reply | 32/32 | 32/32 | 16.99 → 18.11 ms | 28.34 → 28.35 ms |
| Recovery, vacation response then reply | 32/32 | 32/32 | 8.07 → 8.60 ms | 17.25 → 23.61 ms |

A temporary probe timed both handler calls per thread, excluding setup and assertions. After two warm-up pairs, each path varied sender filtering, report kind, header or structured MIME type, missing or manual submission marker on reports, and a plain reply or one with a report attached. The control used an explicit vacation marker. Success required no early completion and one event for the second message. Webhook cases also checked the follow-up row. Each run used fresh local PostgreSQL, synthetic Corsair entities, a disabled embedding budget and zero external calls. Reversing build order reproduced all scores. In that run, report cases took 18.63 → 17.96 ms median on the webhook and 7.20 → 8.50 ms in recovery. The control medians also rose by 1.38 and 0.73 ms respectively. These local timings include database work and do not measure live delivery lag.

This rule cannot identify plain-text receipts without distinguishing metadata. Cached recovery still requires structured headers. A separate next test is a nested calendar alternative inside a forwarded message.

## Calendar responses in Gmail

A guest accepts a meeting while a user is waiting for a reply about the agenda. The watch should stay open and meeting prep should still link to the guest’s earlier email.

**Sources checked with Firecrawl on 24 December 2026.** [Grok Bot’s meeting examples](https://docs.grok.com/grok-bot/use-cases) describe surfacing prior discussions. [Gmail](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages) exposes MIME parts and headers. [RFC 6047 §2.4](https://www.rfc-editor.org/rfc/rfc6047.html#section-2.4) specifies the calendar method parameter. [RFC 5546 §3.2.3](https://www.rfc-editor.org/rfc/rfc5546.html#section-3.2.3) describes event replies including acceptance and decline. [RFC 2046 §5.1.4](https://www.rfc-editor.org/rfc/rfc2046.html#section-5.1.4) distinguishes alternative forms of the same information from independent parts.

**Hedwigs policy.** The [shared filter](../src/server/mail/gmail-reply.ts) skips `text/calendar` with an explicit `method=REPLY` on the message itself or a direct child of `multipart/alternative`, even without Auto-Submitted. It leaves mixed attachments, quoted text, filenames and subjects out of this decision. No additional Gmail read or model call is required. This is a relevance signal and cannot establish authorship.

**Synthetic evidence.** Before the fix, three [integration cases](../tests/assistant.integration.ts) failed across sync, cached recovery and meeting prep. After the fix all five focused integration tests and [12 header cases](../src/server/mail/gmail-reply.test.ts) passed. Calendar responses alone produced zero watch events and left the live follow-up open. A later email with an attached invitation completed the watch with one event even after reconnecting and running two recovery sweeps. The meeting brief kept the eligible guest link on web, Telegram and WhatsApp.

**Limits and next check.** Raw webhook mail supplies only top-level headers. Cached matching needs structured headers. Missing methods and deeper nesting can still let calendar responses through. Evaluate nested alternatives and forwarded mail together before widening the filter. These fixtures do not measure live inbox precision.

## Personal free time

“Find me a 30-minute slot on my Google Calendar today” and “Aaj mere Google Calendar mein 30 minute kab free hain?” request one check. The answer gives the first matching interval and time zone, or explains why there is no verified suggestion. It does not reserve time.

**Sources checked with Firecrawl on 24 December 2026.** [Grok Bot use cases](https://docs.grok.com/grok-bot/use-cases) describe using calendar context in briefs and meeting prep. The slot finder is a Hedwigs design choice. Google’s [event list](https://developers.google.com/workspace/calendar/api/v3/reference/events/list) can be incomplete even on an empty page. [FreeBusy](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) returns busy intervals with inclusive starts and exclusive ends and can include per-calendar errors. [Calendar OAuth scopes](https://developers.google.com/workspace/calendar/api/auth) include dedicated availability access. The existing Corsair Google Calendar 0.1.4 connector already supports this read. No grant changed.

**Decision.** A timed agenda omits all-day items and can stop after one page. The [shared runtime](../src/server/agent/brief-sources.ts) asks for busy intervals instead of inferring a gap from that agenda. [Validation and selection](../src/lib/calendar-slot.ts) require the requested time bounds, a single primary result and an explicit busy list. The search starts on a whole minute at or after the reply from Google. It accounts for overlaps, stays within the user’s local date and measures elapsed time across clock changes.

**Evidence.** Both new [chat regression cases](../tests/assistant.integration.ts) initially returned the generic model fixture. Six focused integration cases including Expo passed after the change on fresh local PostgreSQL with synthetic providers. All 56 related unit cases passed, including [17 new tests](../src/lib/calendar-slot.test.ts).

| Scenario | Observed result |
|---|---|
| Web, Telegram and WhatsApp with unsorted, overlapping blocks and a short first gap | All three returned 11:00–11:30 AM in Kolkata. Each used one availability read. No event list, model call, outgoing message or task creation. |
| Expo client to HTTP chat at 09:30:02 local time | The 15-minute request returned 09:31–09:46 in the device time zone. |
| Wrong owner, workspace, disconnected calendar or invalid duration | Zero availability reads for these requests. |
| Busy all day, provider error, short coverage, different calendar, access revoked in flight | A verified busy day returned no opening. Failed checks withheld times and provider details. |

**Limits.** The shortcut handles explicit one-time requests for 5–240 minutes on the primary calendar today or [tomorrow](#free-time-tomorrow). It makes no working-hours assumption. The response key must be `primary`. Verify live alias handling with a consented test account before accepting other keys. Secondary calendars, shared availability and physical devices remain untested. A suggestion is a snapshot. A subsequent booking needs a fresh check and separate approval.

## Requested hours for free time

“Find me a 30-minute slot on my Google Calendar today between 2 PM and 5 PM” and “Aaj calendar pe 14:00 se 17:00 ke beech 30 min ka free slot batao” check the same interval. Specify AM or PM for both times or use two-digit 24-hour times with minutes. The window applies only to that request.

**Research.** On 24 December 2026 Firecrawl retrieved the [Grok Bot examples](https://docs.grok.com/grok-bot/use-cases), which describe calendar context, and Google’s [FreeBusy contract](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query), which defines [RFC 3339](https://www.rfc-editor.org/rfc/rfc3339.html#section-5.6) interval bounds and exclusive busy ends. [TC39’s time zone guide](https://tc39.es/proposal-temporal/docs/timezone.html) explains why a local time can correspond to zero or two instants. Hedwigs uses the existing [Intl date parts](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat/formatToParts) helper to check both boundaries.

**Decision.** The [parser](../src/lib/brief-request.ts) requires a complete one-time request. The [slot finder](../src/lib/calendar-slot.ts) checks the requested times on the user’s local date and rejects missing or repeated clock times. It queries only the remaining interval and checks both returned bounds before suggesting a slot. A full window means no matching slot in those hours. It says nothing about the rest of the day.

**Synthetic evidence.** Both new [integration tests](../tests/assistant.integration.ts) originally received the generic model fixture. After the change all five focused FreeBusy tests and 71 related unit cases passed. Each integration run used a fresh local PostgreSQL database.

| Case | Observed result |
|---|---|
| Kolkata, 2–5 PM, busy until 4:30 PM | Web, Telegram and WhatsApp returned 4:30–5:00 PM. Each queried only 08:30–11:30 UTC on the primary calendar. No model call, message dispatch or booking. |
| Expo at 09:30:02, requested 09:00–10:00 | Query started at 09:30:02 in the device zone. The first 15-minute suggestion began at 09:31. |
| Ambiguous, reversed, elapsed or too-short window | Zero availability reads. A response covering the whole day for a narrower query also yielded no suggestion. |
| [Clock boundaries](../src/lib/calendar-slot.test.ts) | New York spring and fall transitions used elapsed minutes. Repeated and missing endpoints were rejected. Kathmandu noon converted to 06:15 UTC. |

**Limits.** The [booking check](#approved-google-calendar-bookings) runs after approval. Repeating the full request with corrected hours is currently required.

## Free time tomorrow

Ask “Find me a 30-minute slot on my Google Calendar tomorrow between 2 PM and 5 PM” or “Kal calendar pe 14:00 se 17:00 tak 30 min ka free slot batao”. A personal chat checks only those hours on the primary calendar. Without requested or saved hours, it checks the next local day. If the day starts free for at least the requested duration, the reply gives the usable range before the first busy block, or says the entire day is clear. Otherwise it gives the first matching slot. The date and time zone appear in the reply. Nothing is booked.

**Research via Firecrawl, 25 December 2026.** [Grok Bot examples](https://docs.grok.com/grok-bot/use-cases) describe calendar context and meeting prep. Google's [FreeBusy contract](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) specifies inclusive starts, exclusive ends and per-calendar errors. [TC39's time zone guide](https://tc39.es/proposal-temporal/docs/timezone.html) explains skipped and repeated wall times. The date selection and choice to avoid recommending midnight by default are Hedwigs design decisions.

**Evidence.** Three new [integration scenarios](../tests/assistant.integration.ts) failed on the previous implementation. After the change 10 focused integration tests passed on fresh local PostgreSQL with mocked providers. The [slot](../src/lib/calendar-slot.test.ts), calendar and request suites passed 122 unit tests.

* Web, Telegram and WhatsApp used January 2 in Kolkata while UTC was still December 31. Each checked 14:00–17:00 locally and returned the exact 16:30–17:00 fit. The tests observed no model call, event listing, booking, new task, notification or send.
* The Expo client checked January 1 in its device time zone. A clear day produced no midnight suggestion. A response covering another day supplied no times.
* A skipped New York clock time and a reversed window made zero availability reads. Losing access or crossing midnight in flight withheld the suggestion. Unit cases covered 23- and 25-hour days, a repeated endpoint, a skipped civil date, fractional minutes and a slot ending on the following date.

## Saved working hours

Set daily hours or [choose your working days](#custom-working-days) in a personal Hedwigs web or Expo chat without an attachment. It follows the time zone of each request and applies to explicit availability questions about today or tomorrow. It also narrows those questions on linked Telegram and WhatsApp chats. Saving the preference leaves Google Calendar unchanged.

| What to say | Effect |
|---|---|
| “Remember my working hours are 9 AM to 5 PM” | Saves 09:00–17:00 in your Hedwigs account. |
| “Mere working hours kya hain?” | Shows the saved range without reading your calendar. |
| “Kal calendar pe 30 min ka free slot batao” | Checks only the saved range on your primary calendar. |
| “Find me a 30-minute slot on my calendar tomorrow between 6 PM and 7 PM” | Uses 18:00–19:00 once. The saved window stays the same. |
| “Mere working hours 10 AM se 6 PM tak set karo” | Replaces the daily range. You can also edit the existing entry in web Settings. |
| “Forget my working hours” or “Mere working hours bhool jao” | Removes the preference. Previous messages remain in chat history. |

**Public references checked with Firecrawl on 25 December 2026.** [Grok Bot](https://docs.grok.com/grok-bot/use-cases) illustrates calendar assistance. [Google Calendar](https://support.google.com/calendar/answer/7638168?hl=en) documents weekly working hours and time zones. Google's [FreeBusy API](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) takes explicit interval bounds. [OpenAI memory controls](https://help.openai.com/en/articles/8590148-memory-faq) distinguish saved personalization from chat history. Hedwigs keeps its own daily preference. It neither imports nor updates the Google setting.

**Evidence.** The three initial [application scenarios](../tests/assistant.integration.ts) failed before implementation. After the fix, all four new scenarios passed in a focused run of 14 integration tests on fresh local PostgreSQL with mock providers. The [working hours parser](../src/server/agent/working-hours.test.ts), calendar and request suites passed 137 unit tests together.

* A preference survived a database reconnect. Linked chats used only 09:00–17:00 in Kolkata. An evening override left the next search at 09:00. Clearing restored the usual availability lookup. These commands triggered no model call, booking or external message.
* Expo saved a Hinglish request. Settings rejected an overnight edit and accepted a daytime correction. An elapsed range and a disconnected account made no provider call. Deleting the preference during a read suppressed the old suggestion.
* Concurrent first saves produced one scoped entry. Ordinary notes with matching text had no effect. Another owner could not remove the preference. Organization sessions, attachments and linked chats could not manage it.
* A missing New York clock hour, a failed preference lookup and damaged text all stopped before FreeBusy. A corrected range used the post-transition offset.

## Weekday working hours

“Remember my working hours are 9 AM to 5 PM on weekdays” and “Mere working hours Monday se Friday 9 AM se 5 PM tak set karo” save the same preference. On Friday, “Kal calendar pe 30 min ka free slot batao” explains that Saturday is outside working hours and skips the calendar read. It never silently searches Monday.

* To check Saturday just once, ask on Friday, “Kal calendar pe 10 AM se 11 AM tak 30 min ka free slot batao.” An explicit interval takes priority. An ambiguous interval stops for clarification.
* A time-only edit in personal chat or web Settings keeps the existing days. To include weekends again, say “Mere working hours roz 9 AM se 5 PM tak set karo” or enter “09:00–17:00 daily” in Settings. Existing daily ranges still include weekends.

**Sources checked with Firecrawl on 25 December 2026.** [Grok Bot](https://docs.grok.com/grok-bot/use-cases) describes connected calendar assistance. [Google Calendar](https://support.google.com/calendar/answer/7638168?hl=en) lets users choose days and hours. Hedwigs checks its own saved days before sending [FreeBusy bounds](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query). The [slot finder](../src/lib/calendar-slot.ts) encodes the requested local year, month and day as a UTC date before calling [getUTCDay](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/getUTCDay). That preserves the local weekday across midnight and date line differences.

**Verification.** All three new [integration cases](../tests/assistant.integration.ts) failed before implementation. With fresh local PostgreSQL and mock providers, 16 focused integration tests and 153 focused unit tests passed after the change.

* Expo saved the preference. After reconnect, web, Telegram and WhatsApp skipped weekend reads in Kolkata. A Saturday override made one primary-calendar read and the next question skipped it again. The scenario made no model call, booking or notification.
* At a single instant, tomorrow was Sunday in Los Angeles and Monday in Kiritimati. Only the latter checked availability, starting Sunday at 19:00 UTC.
* A change from daily to weekdays during a Saturday lookup hid the stale result even though the hours were unchanged. Changing only the times kept weekdays, an unsupported exception left the preference intact, and explicitly choosing daily restored the weekend lookup.

## Split working hours

Save two shifts in a personal web or Expo chat to leave a break between them. Both shifts use the chat’s local time and apply on the [selected days](#custom-working-days). A meeting must fit entirely in one shift.

| Request | Expected behavior |
|---|---|
| “Remember my working hours are 9 AM to 12 PM and 1 PM to 5 PM on weekdays” | Saves two weekday shifts. Settings shows “Working hours 09:00–12:00, 13:00–17:00 Mon–Fri”. |
| “Mere working hours weekdays par 9 AM se 12 PM tak aur 1 PM se 5 PM tak set karo” | Saves the same preference. It also applies to availability questions on linked Telegram and WhatsApp. |
| “Kal calendar pe 30 min ka free slot batao” | If only 15 minutes remain before lunch on a workday, checks the afternoon. An exact 11:30 AM–12:00 PM fit ends the search. |
| “Find me a 30-minute slot on my Google Calendar today between 12 PM and 1 PM” | Checks the lunch hour once. The saved break stays in place. |

Save one continuous range to remove the break. Changing just the times keeps the existing day selection. Each shift must last at least five minutes. Overlapping, touching, reversed or extra ranges leave the preference unchanged.

**Research and design, 25 December 2026.** Firecrawl retrieved [Grok Bot’s connected calendar use case](https://docs.grok.com/grok-bot/use-cases), [Google Calendar’s support for multiple work periods](https://support.google.com/calendar/answer/7638168?hl=en) and [FreeBusy interval and error semantics](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query). Hedwigs stores its own preference. Separate, sequential FreeBusy calls keep the break outside the requested intervals. This costs one extra read only when both shifts can fit the duration and the first returned no opening. An unverified read ends the search.

**Evidence.** The first three new [application tests](../tests/assistant.integration.ts) failed on the single-range implementation. All four new cases passed in a focused run of 20 integration tests with mock providers on fresh local PostgreSQL. The [hours](../src/server/agent/working-hours.test.ts), [interval](../src/lib/calendar-slot.test.ts), calendar brief and request suites passed 168 focused unit tests.

* Expo saved a Hinglish preference that survived reconnect. Linked chats queried exactly 09:00–12:00 and 13:00–17:00 in Kolkata and suggested 13:00–13:30. An exact morning fit required one query. No model call, booking or notification occurred.
* Elapsed and too-short periods were skipped. Overlapping edits failed. A weekend caused no read. A one-time lunch override left the next search at 13:00.
* Changed hours, revocation, mismatched coverage and an account switch stopped the second lookup. A calendar error on the second shift produced an uncertainty message. Two verified busy shifts produced a no-opening response.
* A missing or repeated New York clock time in the second shift invalidated the full request before the first read.

## Custom working days

Set the whole workweek in one personal web or Expo message. Each group of days can have [its own hours](#different-hours-by-day). Hedwigs uses the local date in the requesting chat, including linked Telegram and WhatsApp conversations. An off-day answer names the day and says the calendar was not checked.

| Example | Effect |
|---|---|
| “Mere working hours Sunday se Thursday tak 9 AM se 5 PM set karo” | Saves 09:00–17:00 Sun–Thu. “Ravivaar se Guruvaar” works too. |
| “Remember my working hours are 9 AM to 5 PM on Monday, Wednesday and Friday” | Replaces the selection with Mon, Wed, Fri. A later time-only edit keeps these three days. |
| “Set my working hours to 09:00–12:00, 13:00–17:00 Thu–Mon” | Keeps the break and includes Thursday through Monday, crossing Sunday. |
| “Find me a 30-minute slot on my Google Calendar tomorrow between 10 AM and 11 AM” | Overrides the saved days and hours once, including on a day off. |
| “Mere working hours roz 9 AM se 5 PM tak set karo” | Returns to daily hours. “Forget my working hours” clears the preference. |

**Design and sources.** Firecrawl checked [Grok Bot’s public calendar use case](https://docs.grok.com/grok-bot/use-cases), [Google Calendar’s day and shift settings](https://support.google.com/calendar/answer/7638168?hl=en), [FreeBusy query bounds](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) and [JavaScript weekday numbering](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/getUTCDay) on 25 December 2026. Hedwigs applies its own preference before any connector access. It does not import or update Google settings.

**Evidence.** All three new [application tests](../tests/assistant.integration.ts) failed before the change and passed with mocked providers on fresh local PostgreSQL in a focused run of 23 integration tests. The [working hours parser tests](../src/server/agent/working-hours.test.ts) and calendar and request suites passed 187 focused unit tests. The parser preserved all 127 nonempty selections after formatting and reloading two shifts.

* The Expo client saved a Sunday–Thursday schedule. After reconnect, both linked channels skipped Friday. An explicit Friday check queried only 10:00–11:00. The next default request still skipped Friday. At the same instant, tomorrow was Sunday in Kolkata and Saturday in Los Angeles. Only Kolkata requested availability.
* Chat and Settings kept nonconsecutive days across time edits. A misspelled or repeated day left the prior selection intact. An explicit daily reset restored Tuesday.
* Changing only the selected days during the morning lookup stopped the afternoon read and suppressed the stale answer.

## Different hours by day

In personal web or Expo chat, give the full week or change a single saved day. Each day can have one or two shifts. A change to one day never turns on calendar access for a day off.

| Example | Effect |
|---|---|
| “Set my working hours to Monday through Thursday 9 AM to 5 PM and Friday 9 AM to 1 PM” | Replaces the week. Friday ends at 13:00 and weekends stay off. |
| “Mere working hours Somvar se Guruvaar 9 AM se 5 PM tak aur Shukravar 9 AM se 1 PM tak set karo” | Saves the same hours. |
| “Set my Friday working hours to 10 AM to 2 PM” or “Mere Shukravar ke working hours 10 AM se 2 PM set karo” | Changes only Friday. If Friday was off or no week was saved, Hedwigs asks for the full schedule. |
| “What are my working hours?” | Shows the stored groups. In Settings, edit the whole value, for example `09:00–17:00 Mon–Thu / 10:00–14:00 Fri`. |
| “Kal calendar pe 30 min ka free slot batao” | Uses tomorrow’s local hours, including in linked chats. A range given in the question still overrides only that turn. |

Time-only edits preserve days when all selected days share one schedule. If hours vary, give a named correction or the full week. Overlapping assignments and incomplete groups leave the last saved week unchanged.

**Sources and decision, 25 December 2026.** Firecrawl checked the [Grok Bot calendar example](https://docs.grok.com/grok-bot/use-cases), [Google Calendar workday settings](https://support.google.com/calendar/answer/7638168?hl=en) and the [FreeBusy request](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query). Google documents selecting days and multiple work periods, and accepts time bounds for FreeBusy. Hedwigs keeps its own hours, resolves the day locally and queries only eligible shifts. No Google settings change.

**Regression evidence.** The three new [application tests](../tests/assistant.integration.ts) failed on the previous implementation. All 27 focused integration tests then passed with mocked providers and fresh loopback PostgreSQL. The 183 focused unit tests included [all 127 nonempty workweeks](../src/server/agent/working-hours.test.ts) with seven attempted corrections each. All 448 in-week edits preserved other days and all 441 off-day attempts were declined.

* After an Expo save and database reconnect, the same instant gave Thursday’s longer window in Los Angeles and Friday’s shorter window in Kolkata for tomorrow. Linked Telegram and WhatsApp each found only 15 free minutes before closing and declined to suggest 30. No booking, outgoing message or model call occurred.
* A one-time Friday afternoon lookup left the shorter schedule intact. Settings and chat rejected ambiguous edits. A correction during a split shift stopped the afternoon read and withheld stale results.

## Single days off

Tell Hedwigs about a holiday in personal web or Expo chat. The date applies only to free-slot questions, including those in linked Telegram and WhatsApp chats. Weekly hours stay unchanged. No meetings are canceled, no out-of-office event is posted and scheduled briefs remain active.

| Personal chat | Effect |
|---|---|
| “Kal meri chhutti hai” or “I’m off tomorrow” | Saves the next local calendar date. Works without a weekly schedule. |
| “Mark 2027-01-01 as a day off” | Skips ordinary availability checks for that date in each chat’s time zone. |
| “Show my days off” or “Meri chhuttiyan batao” | Lists today and upcoming dates. Edit the comma-separated dates in personal Settings or delete the preference there. |
| “Kal ki chhutti hata do” or “Remove my day off on 2027-01-01” | Removes one exception. Any weekly restrictions still apply. |
| “Find me a 30-minute slot on my Google Calendar tomorrow between 10 AM and 11 AM” | Checks only that hour once, even on a day off. |

**Research and decision, 25 December 2026.** Firecrawl checked [Grok Bot’s connected calendar use case](https://docs.grok.com/grok-bot/use-cases), [Google Calendar working hours and out of office](https://support.google.com/calendar/answer/7638168?hl=en), the [FreeBusy query](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) and [MDN’s calendar date semantics](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Temporal/PlainDate). Hedwigs keeps an ISO calendar date locally in its own preferences. The same date can start at different instants in two chats. A normal search skips the provider entirely on that date.

**Evidence.** The first three new [application scenarios](../tests/assistant.integration.ts) failed on the prior code. After implementation, 31 focused integration tests passed on fresh local PostgreSQL with mocked providers, including a fourth clock-change case. All 196 focused unit tests passed across [preferences](../src/server/agent/working-hours.test.ts), calendar slots and request parsing.

* Expo saved a Wednesday off in Hinglish. After reconnect, linked chats made zero FreeBusy calls for that day. An explicit one-hour override used exactly one call. The next Wednesday used 09:00–17:00 again.
* Three concurrent marks produced two distinct dates. Removal preserved the other date. Kolkata and Los Angeles resolved different local dates at the same instant. New York’s short Sunday and Apia’s skipped date were handled without provider reads.
* A change during a split-shift lookup suppressed the stale suggestion and stopped the afternoon read. Attachment and linked-chat changes were refused. Organization access, another user’s deletion, ordinary notes and malformed stored evidence could not change the result or authorize an extra read.

## Vacation ranges

Use personal web or Expo chat to add or remove a range. Both dates count. The same local dates apply to ordinary slot searches in linked Telegram and WhatsApp chats. Weekly hours, existing bookings and scheduled briefs stay unchanged.

| Request | Result |
|---|---|
| “30 July se 2 August tak meri chhutti hai” | Saves four local dates. An existing July 31 counts once. |
| “I'm on vacation from December 30 to January 2” | Includes both endpoints and crosses into the next year. |
| “Mark 2027-07-08 through 2027-07-10 as days off” | Saves three explicit dates. “Show my days off” lists upcoming dates. |
| “31 Dec 2026 se 2 Jan 2027 tak chhutti hata do” | Removes saved dates in that interval, including dates marked separately. Other upcoming dates stay saved. |
| “Remove my days off from July 8 to 10” | Uses July for both dates. |

Use YYYY-MM-DD for an exact year. English month names and their three-letter forms also work. With no year, the range starts in the current local year. Only December to January implies a year change. A past start for a new vacation, invalid endpoints, a skipped local date, reversed dates or more than 32 dates in the range or combined set leave the preference unchanged.

**Research and decision, 25 December 2026.** Firecrawl checked [Grok Bot’s connected calendar example](https://docs.grok.com/grok-bot/use-cases), [Google Calendar out-of-office behavior](https://support.google.com/calendar/answer/7638168?hl=en), [Google event date boundaries](https://developers.google.com/workspace/calendar/api/v3/reference/events) and [MDN’s date arithmetic](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/setUTCDate). Google events have exclusive ends and out-of-office events can decline meetings. Hedwigs stores inclusive calendar dates solely for slot searches. No external write or new calendar permission is involved.

**Evidence.** All three new [application scenarios](../tests/assistant.integration.ts) failed before the change and passed in a focused run of 34 integration tests on fresh local PostgreSQL with mocked providers. The [date and command tests](../src/server/agent/working-hours.test.ts), calendar and request suites passed 215 focused unit tests.

* An Expo save crossed a month boundary. After a database reconnect, Telegram and WhatsApp skipped both endpoints. The next Monday made exactly one primary-calendar query from 09:00 to 17:00 in Kolkata. There were no model calls, bookings or outbound messages.
* Concurrent overlapping requests produced five distinct dates across New Year. A replay left the row unchanged. Targeted removal preserved both outer dates.
* Attachment and linked-chat edits were blocked. Exceeding capacity, a reversed interval and a non-leap February 29 preserved the full saved set. Date tests also covered leap day, a short and long New York day, and a skipped date in Apia.

An explicit [next working day](#next-working-day) query can skip a saved break. Automatic holiday feeds, overnight shifts and shared availability remain open.

## Next working day

“Find me a 30-minute slot on my calendar on my next working day” and “Agle working day calendar pe 30 min ka free slot batao” check only the first future day you normally work that isn’t marked off. Save your schedule in personal web or Expo chat first. Linked Telegram and WhatsApp can use that schedule for a one-time check.

For example, on Tuesday 7 July, take Wednesday through Friday off and work Monday to Friday. Hedwigs skips all five days through Sunday. If Monday starts at 10 and the calendar is clear, the answer includes “Monday, Jul 13, 2026” and “10:00 AM–10:30 AM” in the requesting time zone. Nothing is booked.

**Research and decision, 25 December 2026.** Firecrawl checked [Grok Bot’s connected calendar use cases](https://docs.grok.com/grok-bot/use-cases), [Google’s working hours guide](https://support.google.com/calendar/answer/7638168?hl=en) and the [FreeBusy query contract](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query). Google describes recurring weekly hours and busy intervals with inclusive starts and exclusive ends. Hedwigs uses its own saved preferences. Six weeks (42 local dates starting tomorrow) is a product limit. It covers a continuous 32-day vacation plus a weekly cycle and bounds work for sparse schedules. The search stops at the first working date even if both shifts are full. It asks for clarification when no hours are saved or no day qualifies.

**Evidence.** Before implementation the first three [application scenarios](../tests/assistant.integration.ts) returned the mock model’s generic reply. Four new cases passed in a focused run of 36 integration checks on fresh local PostgreSQL. The [calendar](../src/lib/calendar-slot.test.ts), request and preference suites passed 228 unit tests. All providers were simulated.

* Web, Expo, Telegram and WhatsApp each made one primary-calendar query after a database reconnect. Expo used the device time zone and the other three used Kolkata. No event listing, model call, booking or outbound message occurred.
* Six unavailable Tuesdays exhausted the horizon without a connector read. A separate test accepts day 42. Missing hours, a range ending at the start of a shift, an attachment and organization access also made zero reads.
* A full split day stopped after two checks. Removing a preceding day off during the first check suppressed the stale answer and the second call. Tests covered a daylight-saving weekend, a repeated clock endpoint, different local years, mismatched replies, connector revocation and a local midnight crossing.

## Preferred hours on the next working day

Ask “Find me a 30-minute slot on my calendar on my next working day between 11:30 AM and 1:30 PM” or “Agle working day calendar pe 11:30 se 13:30 ke beech 30 min ka free slot batao”. The answer uses the first eligible date and the requesting chat’s time zone. Saved hours and days off stay unchanged.

For shifts of 09:00–12:00 and 13:00–17:00, Hedwigs first checks 11:30–12:00. If that period is busy, it checks 13:00–13:30. A request for 11:45–13:15 cannot fit 30 uninterrupted minutes in either shift, so Hedwigs explains why it skipped the calendar lookup. A full day ends the search. Booking still requires a separate request and approval.

**Research and decision, 25 December 2026.** Firecrawl checked [Grok Bot’s connected calendar examples](https://docs.grok.com/grok-bot/use-cases), [Google’s split working hours](https://support.google.com/calendar/answer/7638168?hl=en) and [FreeBusy query boundaries](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query). Google supports multiple work periods. Its busy intervals include the start and exclude the end. Hedwigs applies the requested range separately to each saved shift before calling FreeBusy, keeping lunch and unrequested time out of the read. A time range for today or tomorrow still overrides the saved schedule for one request.

**Evidence.** The three new [application tests](../tests/assistant.integration.ts) reproduced the previous retry prompt on the original implementation. They passed alongside 36 related tests on fresh local PostgreSQL with mocked providers. The focused [calendar](../src/lib/calendar-slot.test.ts), request and preference suites passed 232 unit tests.

* After a reconnect, web skipped a saved vacation day and used one query for an exact fit. Telegram and WhatsApp each used two disjoint queries for a busy first period and an open second one. There were no model calls, bookings, event listings or outbound messages.
* Expo used the device time zone and skipped an undersized morning period. Separate tests checked Kathmandu’s offset, weekday-specific shifts, a short daylight-saving day and ambiguous or nonexistent local times.
* Missing hours, lunch alone, two short fragments and unclear or reversed hours made zero queries. A wider response, a newly saved day off or a revoked connection stopped further checks. Two verified misses produced a result limited to the requested hours.

## Two calendar options

Ask for two openings of the same duration today, tomorrow or on your next working day. For example, try “Find me two 30-minute slots on my calendar on my next working day between 11:30 AM and 1:30 PM” or “Agle working day calendar pe 11:30 se 13:30 ke beech 30 min ke do free slots batao”. With a saved break from 12:00 to 13:00 and no conflicts, the choices are 11:30–12:00 and 13:00–13:30. Neither slot is reserved.

**Research and decision, 25 December 2026.** Firecrawl checked [Grok Bot’s connected calendar examples](https://docs.grok.com/grok-bot/use-cases), [Microsoft Graph meeting suggestions](https://learn.microsoft.com/en-us/graph/api/user-findmeetingtimes?view=graph-rest-1.0) and [Google FreeBusy](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query). Graph documents a duration and a maximum candidate count. Google returns busy times with inclusive starts and exclusive ends. Hedwigs stays on the existing primary Google Calendar connector. It picks the earliest two non-overlapping whole-minute starts, which may be adjacent. The limit of two and this ordering are product decisions.

The assistant reports one or zero options if fewer fit. Tomorrow needs saved hours or an explicit range for two choices, so a completely open day does not produce midnight suggestions. If prompted, [reply with just the hours](#answering-a-calendar-time-question). The single-slot behavior stays unchanged.

**Evidence.** Before implementation, four new [application scenarios](../tests/assistant.integration.ts) reached the mock model’s generic reply. Five scenarios passed among 44 focused integration tests on fresh local PostgreSQL with mocked providers. The [calendar](../src/lib/calendar-slot.test.ts), request and preference suites passed 242 unit tests.

* Web found two openings with one read after a database reconnect. It skipped a duplicate conflict ending one second into a minute and rounded the next start up. No model, event-list, booking or message call was made.
* Linked Telegram and WhatsApp each made two exact half-hour queries on either side of lunch. Expo asked for a missing time range without a read, then used the device time zone and reported only one fit in 45 minutes.
* An unexpected response window, a newly marked day off or a revoked connection during the second read suppressed both options. A separate delayed response dropped a suggestion that had already started. Unit cases cover repeated local hours, an exact midnight end, a fully occupied second shift and quoted or compound requests.

## Answering a calendar time question

When Hedwigs asks for hours after “Find two 30-minute slots on my calendar tomorrow”, reply “9 AM to 12 PM” in the same chat. In Hinglish, try “Kal calendar pe 20 min ke do free slots batao” followed by “14:00 se 14:40 tak”. A clear calendar would offer 14:00–14:20 and 14:20–14:40. This checks the primary Google Calendar once and leaves both times unbooked.

**Research and decision, 25 December 2026.** Firecrawl verified [Grok Bot’s connected calendar examples](https://docs.grok.com/grok-bot/use-cases), [Dialogflow CX form filling](https://docs.cloud.google.com/dialogflow/cx/docs/concept/parameter#form) and [Google FreeBusy bounds](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query). Dialogflow describes prompting for missing required values. Google specifies the start and end of a query as RFC 3339 timestamps. Hedwigs keeps the existing TypeScript runtime and resolves the supplied hours on the original local date. The 15-minute limit, exact reply syntax and account checks are Hedwigs decisions.

**Evidence.** Before implementation four new [application scenarios](../tests/assistant.integration.ts) reached the model fixture’s generic answer. After the change all six scenarios passed among 47 focused integration tests on fresh local PostgreSQL. The request, slot and working-hours suites passed 255 unit tests.

* Web resumed after a database reconnect. A repeated answer produced no extra read. The mock recorded one exact FreeBusy query and no model, event list, booking or email call. Expo preserved the device zone and the original 20-minute duration.
* Telegram and WhatsApp required the same active channel link. A changed account, disconnection, a different user, organization context, supplied client history, an attachment, midnight, a zone change, a newly saved day off or an intervening topic prevented the read.
* “9 to 12” prompted for AM or PM. A correction could complete the request within the original 15 minutes. Asking for clarification at minute 14 did not extend that deadline.

**Limits and next evaluation.** Only a missing range for tomorrow’s two options can be completed this way. A standalone range with no matching question asks for context. A successful lookup can now be followed by [an exact recheck](#rechecking-a-calendar-option).

## Rechecking a calendar option

Immediately after asking for two calendar options, try “Is the second one still free?” or “Pehla slot abhi bhi free hai?” The assistant checks the selected interval once, reports the date, time and zone for a verified result, and leaves the calendar unchanged. A short answer to a missing-hours question can also lead to this recheck.

**Research and decision, 25 December 2026.** Firecrawl checked [Grok Bot’s public calendar examples](https://docs.grok.com/grok-bot/use-cases) and the [Google Calendar FreeBusy contract](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query). Google specifies inclusive starts, exclusive ends, RFC 3339 bounds and possible per-calendar errors. The [shared interval check](../src/server/agent/calendar-conflict.ts) compares the exact instants and requires verified coverage. Hedwigs limits this follow-up to the next message in the same personal chat and the same account, before local midnight, the selected start and a 15-minute expiry. These limits are product choices.

**Evidence.** Before implementation, four new [application scenarios](../tests/assistant.integration.ts) reached the generic model path. All six recheck scenarios then passed among 85 focused integration tests on fresh local PostgreSQL with mocked providers. The request, slot and working-hours suites passed 268 unit tests.

* After reconnect, web saw a conflict covering the final second of the second slot. A repeated question caused no further lookup. The test counted one exact FreeBusy query and no model, event list, booking, notification or mail call.
* Expo answered a range clarification and selected the first time. Adjacent busy intervals touching either boundary did not conflict. Linked Telegram and WhatsApp chats rechecked only the afternoon option across a lunch break and rejected a different chat link.
* A different account or user, organization session, new day off, changed zone, intervening turn, missing second option, expiry or local midnight blocked the lookup. Wrong response bounds, a disconnection, a new day off during the read or a slot starting during the read suppressed the result.

**Limits.** This supports the first or second time actually displayed, including the first time from [a single-opening request](#holding-a-single-opening). A one-time override outside saved hours does not carry into a recheck. Availability can change after a read. Physical phones and live provider latency remain unmeasured.

## Replacing a busy calendar option

If the recheck confirms a conflict, reply “Find another slot” or “Koi aur slot batao”. Hedwigs looks for a different time on the same date for the same duration. The original time range and current working hours both apply. The lookup ends with an answer and leaves the calendar unchanged.

**Research and decision, 25 December 2026.** Firecrawl retrieved [Grok Bot use cases](https://docs.grok.com/grok-bot/use-cases), [Google FreeBusy](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) and [Microsoft Graph meeting suggestions](https://learn.microsoft.com/en-us/graph/api/user-findmeetingtimes?view=graph-rest-1.0). Graph treats meeting duration and time constraints as separate inputs. Google returns busy intervals with exclusive ends and can report per-calendar errors. Hedwigs keeps both constraints and checks fresh Google availability. Only the next message can request a replacement, within the original 15 minutes and before local midnight. These limits are Hedwigs design choices.

**Evidence.** The first five [application scenarios](../tests/assistant.integration.ts) failed before the change. Seven replacement scenarios then passed among 92 focused integration tests using fresh local PostgreSQL databases and synthetic providers. The request, slot and working-hours suites passed 278 unit tests.

* Web reconnected after a conflict. A 9 AM to noon request with two half-hour options starting at 9 and 9:30 triggered one lookup from 10 to noon. It offered 10 to 10:30. Replay added no lookup. The model, event list, booking, notification and email mocks recorded no new calls.
* Expo preserved the clarified hours and rounded a busy end of 10:05:01 up to 10:06. Telegram and WhatsApp skipped lunch, returned 1 to 1:30 PM in Hinglish and refused a different link.
* Shorter saved hours narrowed the query. Exhausted bounds required zero reads. A free recheck, expiry or account change could not authorize the search. Incorrect coverage, calendar errors and a new day off during the read suppressed suggestions.

**Limits.** Two checked fragments are the maximum. When a third remained and the first two were busy, Hedwigs reported incomplete coverage. This feature only considers the user's primary Google Calendar. Live latency and physical-device behavior remain unmeasured.

## Earlier or later calendar options

After a recheck reports a conflict, ask “Find a later slot” or “Isse pehle ka slot batao”. The reference is the specific option that became busy. An earlier meeting must finish by its start. A later meeting can begin at its end. “Find another slot” still allows both sides of the conflict.

**Research and decision, 25 December 2026.** Firecrawl retrieved [Grok Bot's connected calendar examples](https://docs.grok.com/grok-bot/use-cases), [Google Calendar FreeBusy](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) and [Microsoft Graph meeting suggestions](https://learn.microsoft.com/en-us/graph/api/user-findmeetingtimes?view=graph-rest-1.0). Google specifies inclusive busy starts and exclusive ends. Graph models duration separately from time constraints. Hedwigs keeps the original duration and narrows the permitted times before querying Google. The direction rules and two-read ceiling are local product choices.

**Evidence.** All four new [application scenarios](../tests/assistant.integration.ts) reached the mock model before this change. They passed among 96 focused integration tests using fresh isolated PostgreSQL and mocked providers. The request, slot and working-hours suites passed 293 unit tests.

* After a database reconnect, web received 10 AM for “later” following a 9:30 AM conflict, and 11 AM following a 10:30 AM conflict. Both half-hour searches made one bounded FreeBusy call each, with no model, booking, notification or mail calls. Repeating the request made no further read.
* Expo used a clarified morning range to check only 9 to 9:30 AM before the first option. Telegram and WhatsApp checked only the afternoon shift after a conflict ending at noon and returned 1 to 1:30 PM in Hinglish.
* An exhausted earlier window and an older prompt missing the selected option caused zero provider reads. The parser rejected quoted instructions, compound booking requests and changes of day.

“Earlier” returns the first eligible opening in chronological order.

## Calendar replacements with a clock cutoff

After a recheck confirms a conflict, try “Find another slot after 2 PM” or “11 AM se pehle koi aur slot batao”. The assistant keeps the same date, duration and original search windows. It treats 2 PM as the earliest possible start and 11 AM as the latest possible end. An unclear time allows one clarification in the same chat within the original deadline.

**Research and decision, 25 December 2026.** Firecrawl retrieved [Grok Bot's public calendar examples](https://docs.grok.com/grok-bot/use-cases), [Google Calendar FreeBusy](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) and [TC39's time zone guidance](https://tc39.es/proposal-temporal/docs/timezone.html). Google accepts RFC 3339 bounds and specifies inclusive busy starts and exclusive ends. TC39 describes rejecting local times with zero or multiple possible instants. Hedwigs uses its existing local clock resolver and asks for another time in those cases. The choice to allow an opening exactly at the requested boundary is a Hedwigs convention.

**Evidence.** The first five [application tests](../tests/assistant.integration.ts) reached the mock model before implementation. All five passed among 102 focused integration tests with isolated PostgreSQL and mocked providers. The request, slot and working-hours suites passed 303 unit tests.

* Web read only 11:15 AM to noon and returned 11:15 to 11:45. Four empty or too-short windows made no additional FreeBusy calls. Repeating the original query did not reissue the read.
* Expo clarified “before 11” with “11 AM” after a database reconnect. A new event blocked the first half hour, leaving a verified 10:30 to 11 AM opening.
* Telegram used “2 PM ke baad koi aur slot batao”. WhatsApp asked for clarification after “2 baje ke baad koi aur slot batao” and accepted “PM”. Each checked only 2 to 5 PM, skipping the morning and lunch. The separate reminder clarification test still scheduled one reminder.
* Missing and repeated New York times required no availability read. Expired clarification and an attempt to drop the pending cutoff also triggered no reads.

## Replacement within a time range

Immediately after a confirmed conflict, try “Find another slot between 2 PM and 4 PM”, “2 PM se 4 PM ke beech koi aur slot batao” or simply “14:00 to 16:00”. The assistant keeps the original date and duration, checks only the overlap with the original search and current working hours, and excludes the earlier suggestions. It can ask once for both times again. No meeting is booked.

**Research and decision, 25 December 2026.** Firecrawl retrieved [Grok Bot's public calendar examples](https://docs.grok.com/grok-bot/use-cases), [Microsoft Graph time constraints](https://learn.microsoft.com/en-us/graph/api/resources/timeconstraint?view=graph-rest-1.0) and [Google Calendar FreeBusy](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query). Graph represents meeting constraints as a collection of periods. Google accepts RFC 3339 query bounds and defines inclusive busy starts and exclusive ends. Hedwigs resolves the requested times in the original zone, splits around breaks before querying Google and retains the existing two-read ceiling. These are local design decisions.

**Evidence.** All five initial [application scenarios](../tests/assistant.integration.ts) failed before the change. Six replacement-window cases passed among 108 focused integration tests on isolated PostgreSQL with mock providers. The request, slot and hours suites passed 313 unit tests.

* Web requested only 10:15 to 11 AM for that range. A request ending at 2 PM stopped at the original noon boundary. Replays added no reads, and the model, booking, notification and mail mocks recorded no new calls.
* Expo clarified “between 10 and 11” with “10:30–11:00” after a database reconnect. The full 30 minutes fit exactly.
* Telegram and WhatsApp checked 11:30 AM to noon and 1 to 1:30 PM separately. A fully busy first shift led to the afternoon opening. Unverified first-shift coverage stopped the search immediately.
* Reversed, equal, too-short and exhausted ranges triggered no lookup. A repeated New York clock time was rejected even outside the original window. Clarification could neither extend expiry nor drop a pending constraint.

## Personal hold for a replacement slot

If a suggested time becomes busy, ask for another slot. Immediately after the replacement, reply “Hold this slot” or “Ye slot book kar do”. Hedwigs checks the exact interval and prepares “Personal hold” on your primary Google Calendar. Review the account, local time and time zone. The draft has no guests or video link. It expires at the earlier of the start time and the original search deadline. Approving it triggers a new availability check before the worker can create an event.

**Research and decision, 25 December 2026.** Firecrawl retrieved [Grok Bot’s connected app and approval examples](https://docs.grok.com/grok-bot/use-cases), [Google FreeBusy](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) and [event insertion](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert). FreeBusy is a snapshot with inclusive starts and exclusive ends. Google documents that an opaque event blocks time by default and a transparent event leaves it free. The [receipt check](../src/server/agent/calendar-receipt.ts) now refuses to confirm an explicitly transparent booking. Hedwigs uses its own single-use offer, 15-minute maximum and exact approval policy. Calendar visibility follows the account default.

**Evidence.** Four [application scenarios](../tests/assistant.integration.ts) first reproduced the missing handoff. Separately, a recovered transparent event was incorrectly reported verified. After fixing the draft path and receipt check, 114 focused integration tests passed on fresh local PostgreSQL with mocked providers. The request, hours and slot suites passed 327 unit tests.

* Web reconnected, checked 10 to 10:30 AM in Kolkata and staged one draft. A repeated request, a different owner, duplicate approval and another worker wake produced no additional insert. The single verified insert used an empty guest list and `sendUpdates=none`. A conflict during review stopped the write.
* Expo kept the clarified 10:30 to 11 AM interval through a reconnect. A draft requested with one minute remaining expired at the original deadline. Telegram and WhatsApp returned a reviewable draft only on the correct link. Rejection canceled the task.
* Expiry, an intervening turn, an attachment, changed zone or account, unavailable Calendar, wrong coverage and a new day off withheld the draft. A lost response followed by a transparent receipt stayed uncertain after a second wake with one insert attempt.

## Holding a displayed Calendar option

After asking for two openings, say “Hold the second slot” or “Dusra slot book kar do”. Hedwigs checks just that time on the same primary Google Calendar and prepares a guest-free personal hold for approval. If both fit and the request says “this slot”, it asks once which one you mean. A short answer like “First” or “Doosra wala” works only in response to that question. If only one opening fit, “this slot” refers to that one. A missing second option never selects the first.

**Research and decision, 25 December 2026.** Firecrawl checked [Grok Bot's action review guidance](https://docs.grok.com/grok-bot/approvals-security-and-privacy#review-an-action), [Google FreeBusy](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) and [event insertion](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert). Grok documents reviewing the proposed operation and inputs. Google distinguishes an interval query from a calendar write. Hedwigs preserves display order, keeps the original time limit and checks the selected interval again after approval. A new conflict offers a separate replacement search. There is no automatic substitution.

**Evidence.** All five initial [application cases](../tests/assistant.integration.ts) failed before implementation. Eight selection cases passed among 122 focused integration tests on fresh local PostgreSQL with synthetic providers. The [request](../src/lib/brief-request.test.ts), calendar and working hours suites passed 347 unit tests.

* Web chose 9:30 to 10 AM in Kolkata after reconnect. Both availability checks used precisely that interval. Repeating the request and waking the worker twice produced one draft and one verified insert after approval, with no guests and no model stream.
* Expo asked for a choice without reading the calendar. Answering “First” after reconnect with one minute remaining preserved the initial deadline. Telegram and WhatsApp each checked only 1 to 1:30 PM after lunch for the second option. A different link produced no draft or lookup.
* Tests covered the only opening, unsolicited and repeated answers, expiry, unrelated turns and old numbers after a conflict or replacement. A newly busy selection produced no draft and waited for “Find another slot” before searching.

## Holding a rechecked Calendar option

After “Is the second one still free?” gets a free answer, reply “Hold this slot” or “Ye slot book kar do”. Hedwigs checks that exact time again and offers a guest-free draft for review. If it just became busy, you can ask for a different time inside the original window. A free answer by itself creates no draft.

**Research and decision, 25 December 2026.** Firecrawl verified [Grok Bot’s guidance on reviewing inputs](https://docs.grok.com/grok-bot/approvals-security-and-privacy#review-an-action) and Google Calendar’s separate [FreeBusy query](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) and [insert operation](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert). Hedwigs keeps the selection in the [server’s follow-up state](../src/server/agent/calendar-range.ts) for just the next message. It preserves the original account, position and deadline. An approval still requires an independent availability check before the worker writes.

**Evidence.** Four of five targeted [application cases](../tests/assistant.integration.ts) failed on the previous behavior. All five passed among 125 focused integration tests with mocked providers and a fresh local PostgreSQL database.

* Web rechecked the second opening with one minute left, reconnected and kept the original deadline. Two requests produced one draft for 9:30 to 10 AM in Kolkata. Two worker wakes after approval produced one verified mock insert. No model stream ran.
* Expo kept the first opening after a range clarification. Linked Telegram and WhatsApp chats each drafted the rechecked afternoon opening from a Hinglish request.
* Another position, a bare ordinal, a replacement request, a repeated question, an intervening turn and expiry produced no extra availability read or draft. A new conflict prompted for a separate search, which excluded both previous suggestions.

## Holding a single opening

Ask “Kal calendar pe 30 min ka free slot batao” or “Find me a 30-minute slot on my Google Calendar tomorrow between 9 AM and 12 PM”. If the answer shows an exact time, reply “Ye slot hold karo” or “Hold this slot” in the same chat. Hedwigs checks the time again and prepares a guest-free draft for review. A summary like “clear until 9 AM” leaves the choice of time to you.

**Research and decision, 25 December 2026.** Firecrawl checked [Grok Bot’s action review guidance](https://docs.grok.com/grok-bot/approvals-security-and-privacy#review-an-action) and Google’s [FreeBusy](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) and [event creation](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert) contracts. Google reports inclusive starts and exclusive ends for busy periods. Creating an event is a separate operation. Hedwigs carries only the [displayed start](../src/lib/calendar-slot.ts) and the original search constraints into the existing approval flow. The [reader](../src/server/agent/brief-sources.ts) pins the account before the first lookup and stops at the first fitting shift.

**Evidence.** Before the change, four of five [application cases](../tests/assistant.integration.ts) and the [new formatter test](../src/lib/calendar-slot.test.ts) failed. All passed among 137 focused integration tests and 241 unit tests. The integration runs used separate fresh PostgreSQL databases and mocked providers.

* Web kept 9:30 to 10 AM in Kolkata across reconnect. Repeating the request produced one pending draft. The worker repeated the exact availability check after approval. Two wakes produced one verified mock insert without guests or a model stream.
* Expo used the device zone on the next working day, skipping a shift with only 15 minutes left. Telegram and WhatsApp kept the afternoon opening across lunch. A different link produced no lookup or draft.
* All-day and partial-day summaries never selected midnight. A missing second option, switched account or expired answer produced no hold. A new conflict offered a separate search.

## Rechecking this slot

Immediately after Hedwigs suggests a time, ask “Is this slot still free?” or “Ye slot abhi bhi free hai?” One displayed opening is enough, even when you asked for two and only one fit. If two times appeared, Hedwigs asks which one to check. “First” or “Doosra wala” answers that question. A hold still requires a separate request and approval.

**Research and decision, 25 December 2026.** Firecrawl verified [Grok Bot’s connected app examples](https://docs.grok.com/grok-bot/use-cases) and [action review guidance](https://docs.grok.com/grok-bot/approvals-security-and-privacy#review-an-action). Google’s [FreeBusy API](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) defines RFC 3339 query bounds and busy intervals with inclusive starts and exclusive ends. Hedwigs resolves the reference from the [server’s previous offer](../src/server/agent/calendar-range.ts) and reads only the selected interval. The one-question limit and English and Hinglish phrasing are local design choices.

**Evidence.** Five new [application tests](../tests/assistant.integration.ts) reached the mock model before the change. The first fix left a late “First” falling through to the model after repeated ambiguity. Closing that question without retaining a selection fixed the extra call. All five passed among 142 focused integration tests on fresh local PostgreSQL databases with mocked providers. The [request parser](../src/lib/brief-request.test.ts) and slot suites passed 250 unit tests.

* Web rechecked 9:30 to 10 AM in Kolkata after reconnect. Requesting a hold separately preserved the original deadline with one minute left. Changing from a hold question to a recheck made “Doosra wala” read-only.
* Telegram and WhatsApp each checked the first interval before lunch. A mismatched link made no lookup. Expo found a new conflict for the only displayed time without selecting a replacement or drafting a booking.
* A clear-day summary, repeated ambiguity and expiry produced no calendar lookup or model stream. No live provider or physical phone was used.

## Rechecking a replacement slot

After a conflict, ask for another time. When Hedwigs suggests one, ask “Is this slot still free?” or “Ye naya slot abhi bhi free hai?” The [shared handler](../src/server/agent/calendar-range.ts) checks just that time on the same primary calendar. “New” and “replacement” refer only to a replacement offer. A free answer lets you request a hold for review. It does not reserve the slot or extend the deadline.

**Sources checked via Firecrawl on 25 December 2026.** Google documents RFC 3339 bounds and inclusive starts and exclusive ends for [FreeBusy](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query). [Event creation](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert) is a separate operation. [Grok Bot’s review guidance](https://docs.grok.com/grok-bot/approvals-security-and-privacy) describes showing the operation and inputs before approval. Hedwigs limits this follow-up to one check and drops the earlier options.

**Evidence.** Before the change, three parser cases and six [application regressions](../tests/assistant.integration.ts) failed. All six passed among 146 focused integration tests using fresh local PostgreSQL databases and mocked providers. The [request parser](../src/lib/brief-request.test.ts) and slot suites passed 256 unit tests.

* Web reconnected with one minute left, read only 10 to 10:30 AM in Kolkata, and created no draft. A separate hold request checked the same interval again and kept the original expiry. Neither turn called the model.
* Telegram and WhatsApp each checked only 1 to 1:30 PM after lunch in response to a Hinglish question. Expo found the rounded 10:06 to 10:36 AM replacement busy. A subsequent hold request caused no further read or draft.
* A changed account, expiry, old positions and a repeated check made no new provider read. A response covering different times ended the offer without a draft.

**Next evaluation.** A second conflict ends this exchange. Test whether users can start a fresh search with a new day and duration after that conflict without carrying over earlier hours or reviving the last hold. Live provider latency and physical phones remain unmeasured.

## Approved Google Calendar bookings

A suggested time may fill up while an invitation waits for review. After approval, the [worker](../src/server/agent/approval.ts) rechecks the exact event interval on the owner’s primary Google Calendar. A busy time or an unverifiable read stops the booking and records the reason in Activity. A new time needs a new draft and approval.

**Sources checked with Firecrawl on 24 December 2026.** [Grok Bot’s connected apps guide](https://docs.grok.com/grok-bot/computer-and-apps) describes app permissions. Google’s [FreeBusy query](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) has inclusive starts, exclusive ends and per-calendar errors. [Event insertion](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert) is a separate call that can notify guests. It accepts [RFC 3339](https://www.rfc-editor.org/rfc/rfc3339.html#section-5.6) times or wall times with a specified zone. The installed Corsair Google Calendar 0.1.4 exposes both operations.

**Design choice.** The [check](../src/server/agent/calendar-conflict.ts) uses a server-only read with the existing policy gateway and approved account. It reads no guest calendars or event descriptions. Running it before the write claim keeps cancellation available and avoids a network wait inside a database transaction. Overlapping workers can repeat the read. Only the worker that claims the approved revision may dispatch a write.

**Synthetic evidence.** Before the change, the worker attempted a busy booking and reported creation with an empty provider receipt. PostgreSQL already prevented an in-place change to the approved guest list. After the fix, 13 focused [integration tests](../tests/assistant.integration.ts) and 53 calendar unit tests passed. Each integration run used a new local database and mocked providers.

| Scenario | Observed result |
|---|---|
| Chat suggested 14:00–14:30 in Kolkata. The test staged and approved the corresponding draft. A new meeting overlapped by one minute. | After database reconnect and two wakes, one blocked outcome, zero inserts and no write claim. |
| Busy intervals touching both ends of the approved time | Two competing wakes produced one insert with the original guest and times. A different owner triggered no lookup. |
| Cancellation during the read, wrong interval, provider error or access change | Cancellation won. Incomplete and failed reads withheld the Meet invite. No provider diagnostics reached Activity. |
| Missing receipt or timeout during insert with no matching lookup result | Both outcomes stayed uncertain. A second wake triggered no replay. |

**Limits.** This check applies to assistant-created primary Google Calendar events, including Google Meet and Zoom drafts. Microsoft Teams, secondary calendars and direct calendar edits retain their existing paths. A concurrent calendar change between the read and insert can still cause a conflict. Live provider behavior and Zoom provisioning were not tested.

## Recovering a lost Calendar receipt

Google's [event creation guide](https://developers.google.com/workspace/calendar/api/guides/create-events) recommends a caller-supplied ID for a write that may succeed before its response is lost. The [insert reference](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert) specifies the alphabet, length, uniqueness per calendar and limitations of collision detection. [Events.get](https://developers.google.com/workspace/calendar/api/v3/reference/events/get) accepts the exact calendar and event IDs. A [409 response](https://developers.google.com/workspace/calendar/api/guides/errors) alone cannot tell us whether that event matches the approval.

For primary Google Calendar bookings without a separate conferencing provider, Hedwigs sends one insert with a 64-character hexadecimal ID derived from the owner and immutable action ID. The installed Corsair Google Calendar 0.1.4 create input lacks an event ID field, so the worker uses the existing tenant OAuth REST adapter for the insert. Ordinary Calendar reads and sync refresh the connector cache. If the insert fails or its response cannot be verified, the worker makes at most one scoped Corsair lookup, checking the account before and after it. The insert has a nine-second timeout and the read has a twelve-second limit within the worker's existing 25-second execution budget.

Both paths verify the [event resource](https://developers.google.com/workspace/calendar/api/v3/reference/events) against the reviewed draft. A confirmed, non-recurring event must match the ID, organizer calendar, time instants, title, description, location and complete guest email list. Activity reports a Meet link separately and only for a recognized Meet URL. This verifies the booking. Guest delivery and attendance remain unknown.

**Evidence.** The initial regression reproduced a lost confirmation and false success on a substituted ID. After the change, 22 focused tests passed using a fresh local PostgreSQL database, the actual approval router, worker and insert adapter, mocked HTTP and a simulated connector in `tests/assistant.integration.ts`.

| Fixture | Observed result |
|---|---|
| Google accepted the insert and the response was lost | One insert, one exact read, one completed run and one outcome across reconnect and a second wake. |
| Two separately reviewed Meet drafts with identical content, each returning 409 | Distinct IDs. Both required matching receipts. Only the valid Meet link was reported as attached. |
| Canceled event, changed time, wrong guests or organizer, partial guest list or unexpected recurrence | Uncertain outcome. No second insert. |
| Access lost during the insert or lookup | No lookup after revocation was observed. A result returned during revocation was discarded. |

## Interrupted Calendar bookings

If the worker stops after Google accepts an invitation but before the database records the result, the clock can now recover the booking without inviting anyone again. This applies to newly claimed plain and Meet bookings on the primary Google Calendar.

**Design.** [Inngest checkpoints](https://www.inngest.com/docs/learn/how-functions-are-executed) preserve completed steps. The insert and local settlement can still be interrupted inside a step. [Google's event creation guide](https://developers.google.com/workspace/calendar/api/guides/create-events) describes caller-supplied IDs. Hedwigs derives the same ID from the owner and frozen approval revision, then uses [Events.get](https://developers.google.com/workspace/calendar/api/v3/reference/events/get) through the read-only tool policy. A matching receipt verifies the event. Guest delivery remains unknown.

The existing write claim now records a five-minute lease in the same transaction. The [clock](../src/inngest/jobs/assistant.ts) can rediscover the task on subsequent sweeps if a wake is lost. [PostgreSQL rechecks the UPDATE predicate after concurrent writes](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED). The [approval worker](../src/server/agent/approval.ts) uses this to consume the lease once and record attempt two before contacting Calendar. The first worker can only settle attempt one. An outcome, task, claim and run settle together. No schema change is required.

**Evidence.** Before implementation, three focused regressions failed. The sweep returned no recovery wake and two cases never attempted verification. After implementation all 32 selected approval and booking cases passed on a fresh local PostgreSQL database with simulated Google responses. The [integration suite](../tests/assistant.integration.ts) failed the settlement transaction after the mock accepted an insert, disconnected Prisma and advanced the clock. This simulates the lost commit boundary without killing an OS process.

| Scenario | Observed outcome |
|---|---|
| Lost first wake, two sweeps, wrong owner and concurrent valid wakes | One insert, one availability check, one exact recovery read and one completed Activity result. |
| Revoked, expired, legacy or exhausted approval | No recovery read and no repeated insert. |
| Different title, unavailable provider or expiry during the read | Uncertain outcome without provider diagnostics or a second write. |
| Failure to save the recovery read | The next stale sweep marked the result uncertain. No third attempt. |
| Original worker returned late | Its completion was ignored and the recovered result stayed intact. |

**Limits.** Automatic recovery stops after one read. The user may request a final check if the original approval is still valid.

## Checking a booking again

If Calendar took the booking but the response was lost, the first lookup might be inconclusive. Select **Check Calendar again** in [desktop Activity](screens/desktop-calendar-check.png), [mobile Activity](screens/mobile-calendar-check.png) or [Expo](screens/expo-activity.png). In the original conversation, send “Recheck my booking” or “Booking dobara check karo”. With two possible bookings, choose one in Activity. The result appears there even if you close the app.

**Scope and sources.** On 24 December 2026, Firecrawl retrieved Google's [event lookup](https://developers.google.com/workspace/calendar/api/v3/reference/events/get), [event fields](https://developers.google.com/workspace/calendar/api/v3/reference/events) and [404 guidance](https://developers.google.com/workspace/calendar/api/guides/errors#404_not_found). A missing event may indicate lost access. Hedwigs leaves the outcome uncertain unless the receipt matches the original booking. It requests only the same event on the original account. The worker has no path to resend the invite. [PostgreSQL's conditional update behavior](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED) lets a single versioned request win concurrent clicks. A separate claim consumes the read before calling Google.

**Evidence.** Eleven new synthetic integration cases passed in a 43-test focused run through the application, tRPC and worker entry points. Duplicate requests and a restarted worker produced one additional lookup, one original insert and one updated outcome. Missing or mismatched results consumed the check. Expired approvals and removed access prevented new reads. A check after inconclusive crash recovery used the final attempt. Web, Telegram and WhatsApp recognized explicit requests without model calls. An unrelated conversation could not select the event.

**Interaction.** An [X design engineering post](https://x.com/hooeem/status/2135683811614564405) highlighted testing across users. The [WAI button pattern](https://www.w3.org/WAI/ARIA/apg/patterns/button/) informed keyboard checks. Existing MIT-licensed [React 19.2.7](https://github.com/facebook/react/releases/tag/v19.2.7) and [React Native 0.88.2](https://github.com/facebook/react-native/releases/tag/v0.88.2) controls keep the action inline. No new package or per-row network request. Browser fixtures check the selected task and version. The offline Expo preview blocks submission.

**Limits.** Only newly claimed plain and Meet bookings on the primary calendar carry the required marker. Consent lasts for one requested check within the original 24-hour approval window. After an interrupted final read, check Calendar manually. Zoom, Teams, secondary calendars and older actions keep their previous behavior. Provider responses were mocked.

## Checking Gmail Sent

For a recently approved personal email with an uncertain outcome, select **Check Gmail Sent** in [desktop Activity](screens/desktop-sent-check.png), [mobile Activity](screens/mobile-sent-check.png) or [Expo](screens/expo-sent-check.png). In the original chat, say “Recheck my sent email” or “Sent email dobara check karo”. If two emails qualify, choose one in Activity. The worker can finish after the app closes. A successful check confirms a matching Sent copy. Delivery to the recipient and whether they read the email remain unknown.

**Provider contract.** On 24 December 2026 Firecrawl retrieved Google's [search guide](https://developers.google.com/workspace/gmail/api/guides/filtering), [message list](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list), [message metadata](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/get), [message resource](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages) and [partial response syntax](https://developers.google.com/workspace/gmail/api/guides/performance). Messages sharing a thread can have different labels. A thread search alone gave insufficient evidence.

**Implementation.** Both immediate recovery and requested checks require exactly one Sent match for the approved RFC 822 Message-ID. An extra page blocks verification. A second GET reads only IDs, labels and five headers. The ID, thread, Sent label, Message-ID, To, Cc, Bcc and subject must agree with the lookup and draft, including a pinned reply thread. The gateway enforces the original account and a timeout. The installed Corsair Gmail 0.1.4 client joins header selectors with commas and caches partial messages. The receipt adapter uses the same Corsair tenant connection with repeated header parameters and a restricted field selection. It never fetches bodies or attachments. No provider text enters the model.

**Evidence.** The old thread match passed mismatched recipients and duplicate headers. A simulated late failure also started an unnecessary lookup past the worker deadline. The corrected focused run passed 44 cases, including 23 Gmail cases in `tests/assistant.integration.ts`. Synthetic provider responses exercised the real HTTP chat, messaging agents, approval router, receipt adapter and database worker. Duplicate clicks, a database reconnect and concurrent wakes led to one requested lookup, one original send and one updated outcome. Changed accounts, lost access and expired consent blocked reads. Mismatched or incomplete evidence stayed uncertain.

**Interaction.** [X design engineering excerpts on control states](https://x.com/alwayspriyesh/status/2110243620737745008) and [testing limits](https://x.com/_kejk/status/2128119578014449761) informed the disabled button and explicit no-resend text. Reused the installed MIT-licensed [React 19.2.7](https://github.com/facebook/react/releases/tag/v19.2.7) and [React Native 0.88.2](https://github.com/facebook/react-native/releases/tag/v0.88.2) controls. No new dependency or per-row fetch. Desktop keyboard and mobile web checks selected the expected task version. The Expo web preview blocked submission while offline.

**Limits.** One requested check per newly claimed personal email, within the original 24-hour window. Missing or rewritten headers, including hidden Bcc, or unavailable OAuth access can leave a real send unconfirmed. Inspect Sent manually before retrying. Scheduled sends use the same immediate receipt lookup and a separate recovery policy. No live Gmail or physical device was used.

## Interrupted scheduled Gmail

If Gmail accepted a Send Later or Undo Send email but the worker stopped before it could save the result, check **Scheduled**. The worker can now find the matching Sent copy after five minutes even when the app is closed. It can never resend from the recovery path. If the outcome stays uncertain, inspect Gmail Sent before scheduling another copy. A Sent copy confirms Gmail recorded the message. It does not confirm delivery to the recipient.

**Research on 24 December 2026.** Firecrawl retrieved [Inngest step execution](https://www.inngest.com/docs/learn/how-functions-are-executed), [PostgreSQL conditional updates](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED), [Prisma update and return](https://www.prisma.io/docs/orm/prisma-client/queries/crud), [Gmail message search](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list) and [metadata retrieval](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/get). Inngest can replay an unfinished step. A successful Gmail request and a local commit are separate operations. The installed Prisma 6.19.3 client supports a conditional update that returns the claimed row. The Inngest 4.5.1 handlers use it to claim the outgoing message and the read independently.

**Policy.** A due send gets a five-minute lease. The existing minute clock can dispatch up to 100 expired send claims separately from ordinary sends. Only an owner-matched, leased row within 24 hours of its scheduled time can enter verification. The worker consumes that claim before calling the [same account-bound receipt reader](#checking-gmail-sent). It checks one message by the scheduled email's stable Message-ID, then verifies the approved headers. A missing receipt, changed account, expired window or interrupted check leaves a manual review. An interrupted check times out after five minutes. Earlier records with no lease get no new read permission.

**Evidence.** A focused run of `tests/assistant.integration.ts` passed 33 cases including ten new scheduled Gmail cases. They exercise the scheduling router, registered send and verification handlers, and assistant clock with local PostgreSQL, a simulated step runner and mocked Gmail. Losing the result commit, reconnecting to the database and racing duplicate wakes produced one original send, one search and one metadata read. Early and cross-user events never dispatched. Cancellation, mismatched recipients, revocation, a changed account, expiry, a second crash, late completion and old rows were covered. No live provider was contacted.

**Limits.** Recovery applies to interrupted sends. A provider error already settled as uncertain still requires manual inspection. See [private scheduled mail notices](#private-scheduled-mail-notices).

## Private scheduled mail notices

In [Personal settings](screens/desktop-mail-preference.png) or [Expo Profile](screens/expo-mail-preference.png), enable scheduled email alerts. Future sends that Gmail cannot confirm produce one [Activity notice](screens/mobile-mail-review.png). On the web, choose **Review in Scheduled** to inspect unconfirmed mail by scheduled time, newest first. Check Gmail Sent before sending again. Marking the notice read leaves the mail untouched.

**Research on 24 December 2026.** Firecrawl retrieved [Apple’s guidance on repeated and sensitive notifications](https://developer.apple.com/design/human-interface-guidelines/notifications), [PostgreSQL Read Committed behavior](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED) and [Prisma transactions](https://www.prisma.io/docs/orm/prisma-client/queries/transactions). The design groups related notices and rechecks each lease during the update. A [design post on X about checkbox feedback](https://x.com/kloss_xyz/status/2018097344345223455) and [W3C checkbox guidance](https://www.w3.org/WAI/ARIA/apg/patterns/checkbox/) informed the labeled control, disabled during save. Reused the installed MIT-licensed [React 19.2.7](https://github.com/facebook/react/releases/tag/v19.2.7) and [React Native 0.88.2](https://github.com/facebook/react-native/releases/tag/v0.88.2) controls and existing feed. No extra polling, UI package or model call.

**Policy.** Off by default. An inconclusive send, unsuccessful recovery or expired claim can create a generic notice in the same transaction as the change to uncertain. Only the owner sees it. No recipient, subject, body or provider error enters Activity. The existing chat preference controls the in-app preview. Telegram and WhatsApp never receive these events. Opting out clears the notice. Opting back in does not replay old mail.

**Evidence.** Four regressions were reproduced before wiring the handlers. The full local run passed 143 integration tests, including seven notice cases in [the application suite](../tests/assistant.integration.ts). Two distinct sends failed concurrently and both stayed uncertain with one unread notice. Duplicate wakes, a stale Mark read, another user, opt-out during lookup, expired leases, a linked Telegram account and confirmed sends were exercised with mocked providers. Chromium covered the keyboard and phone layouts. The Expo web fixture checked the offline control. No real email or device was used.

**On mobile.** [Review scheduled mail in Expo](#scheduled-mail-review-in-expo) remains available after acknowledging the notice.

## Scheduled mail review in Expo

Open **Activity → Review scheduled mail** to see the unconfirmed sends for your account, including older ones. The [phone view](screens/expo-mail-review.png) shows the scheduled time on the device, a subject preview, the first To address and how many additional To entries there were. Compare with the original account’s Gmail Sent folder before sending another copy. Refresh returns to the newest page. Opening the view leaves the alert unread and never contacts Gmail.

**Research on 24 December 2026.** Firecrawl retrieved [PostgreSQL ordering with LIMIT](https://www.postgresql.org/docs/current/queries-limit.html), [row comparison](https://www.postgresql.org/docs/current/functions-comparisons.html), [Prisma pagination](https://www.prisma.io/docs/orm/prisma-client/queries/pagination) and [bound SQL templates](https://www.prisma.io/docs/orm/prisma-client/using-raw-sql/raw-queries). Offset positions shift as new mail arrives. The [protected query](../src/server/api/routers/scheduling.ts) compares scheduled time and ID in PostgreSQL, preserving microseconds. Both the page and its starting row require the signed-in owner and uncertain status. The current Prisma guide describes v7. Local tests exercised the installed 6.19.3 client.

**Interaction.** X excerpts on [button states](https://x.com/Kubai087/status/2128294096821481956) and [error recovery](https://x.com/Damir_Akaza/status/2114686640899699008) informed a disabled refresh while loading and an explicit retry. Reviewed [Expo SDK 58](https://expo.dev/changelog/sdk-58), [React 19.3.0](https://github.com/facebook/react/releases/tag/v19.3.0), [React Native 0.88.2](https://github.com/facebook/react-native/releases/tag/v0.88.2) and [Lucide 1.96.0](https://github.com/lucide-icons/lucide/releases/tag/1.96.0). Kept Expo 58.1.5, React and React Native under MIT and existing per-icon imports under the Lucide package’s ISC license. No new dependency. [ScrollView](https://reactnative.dev/docs/scrollview) renders all children, so the [screen](../mobile/src/MailReview.tsx) renders at most eight rows. [AppState](https://reactnative.dev/docs/appstate) closes it on leaving the foreground.

**Evidence.** The two new [integration cases](../tests/assistant.integration.ts) first failed on the missing client method and route. A second run caught a malformed scalar To value masquerading as an array. After checking its JSON type, all nine focused cases passed. The Expo client called the authenticated tRPC handler with a synthetic session and local PostgreSQL. It returned 104 original messages once each over 13 pages even after a newer insert. Another owner’s cursor, a sent item and a missing cursor returned no rows. A signed-out request failed. Body, other addresses, Bcc, provider error and binding stayed out of the response. [Expo preview tests](../tests/expo-preview.mjs) covered older, newer, refresh, back, a simulated background transition, 390 px light and [320 px dark](screens/expo-mail-review-dark.png).

**Limits and next step.** This is a manual check. No evidence of delivery or resend permission follows from opening the screen. New items require refresh. A removed cursor requires returning to the latest page. Physical Android and iOS app switching, large text and screen readers still need a device run. Individual [review markers](#reviewing-an-unconfirmed-send) now preserve the provider outcome.

## Reviewing an unconfirmed send

After checking Gmail Sent, choose **Mark reviewed** on a single unconfirmed message in [Scheduled](screens/desktop-mail-reviewed.png) or [Expo Activity → Review scheduled mail](screens/expo-mail-review.png). In All, the item stays in place with its review date. **Undo review** restores Needs review. Neither control confirms delivery, retries a send or dismisses an Activity notice. A separate **Mark read** affects the notice.

**Research on 24 December 2026.** Firecrawl retrieved [PostgreSQL Read Committed updates](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED) and [Prisma update and return](https://www.prisma.io/docs/orm/prisma-client/queries/crud). PostgreSQL rechecks the predicate after a competing writer commits. The [router](../src/server/api/routers/scheduling.ts) uses this with Prisma 6.19.3 to advance the revision once. A duplicate can read back the exact resulting revision. Later changes invalidate the request, even if the item has returned to its earlier state.

**Design.** [Apple’s undo guidance](https://developer.apple.com/design/human-interface-guidelines/undo-and-redo), [W3C button guidance](https://www.w3.org/WAI/ARIA/apg/patterns/button/), [React Native accessibility](https://reactnative.dev/docs/accessibility) and [X design engineering excerpts on pending and completed controls](https://x.com/Kubai087/status/2128294096821481956) informed the inline reversal and saving state. Checked release pages for [React 19.2.7](https://github.com/facebook/react/releases/tag/v19.2.7), [React 19.3.0](https://github.com/facebook/react/releases/tag/v19.3.0), [React Native 0.88.2](https://github.com/facebook/react-native/releases/tag/v0.88.2) and [Expo SDK 58](https://expo.dev/changelog/sdk-58). Kept the installed MIT-licensed components. The existing list queries now carry the review state, with no new polling, provider lookup or dependency.

**Evidence.** Three focused checks failed before the new fields and endpoint were connected. The [integration suite](../tests/assistant.integration.ts) passed 147 cases on a fresh loopback database. Simultaneous web and Expo writes returned one date and revision. A replay after reconnect returned the original result. A stale mark after undo and a stale undo after another review were rejected. The original mocked send and receipt lookup counts stayed at one each. Other owners, anonymous calls and every other send status were blocked. A separate regression caught malformed recipient data and a body preview when the subject was missing. Web review now suppresses both. [Phone web](screens/mobile-mail-reviewed.png) and desktop exercised both controls. [Expo preview](screens/expo-mail-review-dark.png) blocked both offline writes.

**Theme regression.** A screenshot from the integrated Expo run showed dark text over dark paper after a theme transition. A repeated run of the same bundle passed, so the original cause could not be pinned to one event. Following [React Native appearance updates](https://reactnative.dev/docs/usecolorscheme) and [React context](https://react.dev/reference/react/useContext), one subscription now supplies the same palette to the status bar, outer background and newly mounted rows. The [Expo test](../tests/expo-preview.mjs) reads the rendered foreground and background of a subject and a recipient, checks the expected light or dark surface, and requires [4.5 to 1 contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html). Four consecutive offline preview runs passed after the change.

**Limits and next step.** Refresh an already open list to see another device’s changes. The review date records the account owner’s action. A reviewed email stays unconfirmed. Physical-device testing is outstanding. Use [Needs review](#finding-older-emails-that-need-review) to find older unreviewed items.

## Finding older emails that need review

Open **Scheduled → Review unconfirmed mail** on [desktop](screens/desktop-needs-review.png) or [mobile web](screens/mobile-needs-review.png), or **Activity → Review scheduled mail** in [Expo](screens/expo-needs-review.png). Select **Needs review** to skip reviewed mail. Changing the filter starts at the newest matching item. Use **Older** and **Newer** within the filter. After marking an item, find it under **All** to undo. Delivery status stays unconfirmed.

**Research on 25 December 2026.** Firecrawl retrieved PostgreSQL guidance on [ordering before a limit](https://www.postgresql.org/docs/current/queries-limit.html) and [row comparisons](https://www.postgresql.org/docs/current/functions-comparisons.html). A filter on the previous 100-row web response could hide every pending item. Both [queries](../src/server/api/routers/scheduling.ts) now filter before the limit and use the same descending time and ID order. Each returns eight rows at most. A ninth tells us whether to offer Older. The owner and unconfirmed status constrain the cursor too. Its review marker can change without losing the next page.

**Design.** [Apple’s segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls) and [X excerpts about stable controls](https://x.com/Kubai087/status/2128294096821481956) informed two equal-width options. Selected state uses [pressed buttons on web](https://www.w3.org/WAI/ARIA/apg/patterns/button/) and [selected state on native](https://reactnative.dev/docs/accessibility). Reviewed the React, React Native and Expo release pages linked above and retained the installed MIT components. No new dependency, timer or model call. Only the active web list fetches.

**Evidence.** Two [regression tests](../tests/assistant.integration.ts) initially failed. All 149 integration cases then passed with mocked providers on a fresh local PostgreSQL fixture. With 105 newer reviewed emails and 11 older pending emails tied on time, web and the Expo HTTP client returned the same first eight pending items. Marking the eighth on the phone left the final three reachable on both clients. Other owners’ cursors, sent and missing anchors yielded no mail. The last item could be reviewed, located in All, and restored with Undo. [Chromium](../tests/browser.mjs) exercised keyboard and phone layouts, including the empty state. The [Expo web preview](../tests/expo-preview.mjs) checked filter changes from an older page, paging within Needs review and returning to All. The preview blocks writes.

**Limits and next step.** Pages reflect the time of each read. Refresh to see changes from another device. Physical Android and iOS checks remain open. You can also [ask in a personal chat](#scheduled-mail-in-personal-chat).

## Scheduled mail in personal chat

Ask “Which sends still need my attention?” or “Mere kitne scheduled emails ka review baaki hai?” in personal web or Expo chat. The answer gives the count and oldest scheduled time in your time zone, then directs you to **Needs review**. Check Gmail Sent before resending. A zero count only means the review queue is clear. With scheduled email alerts enabled, “What needs my attention?” and “Kya pending hai?” also include a count when there is work to review.

**Research on 25 December 2026.** Firecrawl retrieved the public Grok Bot [inbox and briefing examples](https://docs.grok.com/grok-bot/use-cases) and [approval guidance](https://docs.grok.com/grok-bot/approvals-security-and-privacy). The examples motivated a short answer that identifies outstanding work and leaves the decision with the user. This implementation uses [Prisma 6 aggregation](https://www.prisma.io/docs/orm/v6/prisma-client/queries/aggregation-grouping-summarizing) and [PostgreSQL count and min](https://www.postgresql.org/docs/current/functions-aggregate.html). A single read covers the full queue even when reviewed messages occupy the latest page. No model, Gmail lookup or worker wake is needed for a matched question.

**Scope.** The [runtime](../src/server/agent/runtime.ts) accepts complete, attachment-free questions. [The query](../src/server/agent/attention.ts) filters by owner, uncertain status and missing review marker. Only direct questions select a timestamp. Drafts, addresses and provider errors stay out of the answer. Telegram, WhatsApp and organization sessions get directions on direct questions without a scheduled mail lookup. General summaries there omit the mail section. The transcript retains the response. The [context builder](../src/server/agent/context.ts) removes the temporary mail status from later model requests and rolling summaries while preserving adjacent reminders.

**Evidence.** Three [application regressions](../tests/assistant.integration.ts) initially failed. Direct questions reached the mock model and the general summary missed two pending reviews. A fourth test caught the old count entering a later, unrelated model request. Prisma 6.19.3 also rejected an explicit undefined minimum in a count-only query. Omitting the field fixed both failing summary cases. All 154 integration cases then passed against a fresh local PostgreSQL fixture with mocked providers. The [language suite](../src/lib/attention-request.test.ts) covers 17 inputs, including mixed requests, receipt checks and quoted prompts.

| Scenario | Verified behavior on synthetic data |
|---|---|
| Web and Expo through the chat API | The count changed from two to one to zero, then back to one after Undo. The earliest time crossed midnight into 2 December in Kolkata. No draft, model call, provider lookup or outbound message occurred in this flow. |
| Owner and session boundaries | Another user received HTTP 404 for the conversation. Linked chats, an existing personal chat opened under an organization, a missing membership and attachments produced no mail aggregate. |
| General pending summary | Opt-in added a count. A failed aggregate preserved the reminder and reported uncertainty. Opt-out stopped reads. No Activity notice was created. |
| Follow-up context | After seven repeat questions, the transcript still held the original answer. The old count was absent from the next model prompt and the rolling summary. The separate alerts section survived. |

**Limits and next step.** This covers the owner’s scheduled outbox across their accounts. It does not verify delivery, identify unsent drafts, or match arbitrary paraphrases. An explicit [reminder recap](#unread-reminder-recap) now covers recent unread reminder notices. No comparative intelligence score was measured.

## Public job monitoring

Send “Monitor this job” or “Is job pe nazar rakhna” with one supported public URL. The exact shortcut handles either order without inference and proposes a daily check. Review and activate it in Automations. Saving the [desktop](screens/desktop-job-watch.png) or [mobile web](screens/mobile-job-watch.png) form explicitly starts the watch. These read-only integrations need no account token. They never submit applications.

**Public contracts.** The [SmartRecruiters Posting API](https://developers.smartrecruiters.com/docs/posting-api) documents a [single posting endpoint](https://developers.smartrecruiters.com/docs/endpoints#postingspostingid) and [posting fields](https://developers.smartrecruiters.com/docs/objects). The [Ashby public posting API](https://developers.ashbyhq.com/docs/public-job-posting-api) returns a company's published board, including an eligibility flag, job URL, location and workplace type. These are provider contracts. The alert criteria below are Hedwigs decisions.

* SmartRecruiters checks the exact company, numeric ID and posting link. Title suffixes and tracking parameters are omitted from the watch key. A 404 after a verified baseline ends the watch.
* The Ashby form and review show that a check reads a public board. The worker accepts one listed match on the same board and UUID. Only field hashes for the selected opening persist as the comparison baseline. An alert identifies changed fields such as workplace or qualifications. A single omission is silent. Two consecutive absences on verified nonempty boards end the watch. An unavailable, empty, malformed or ambiguous board cannot prove removal.
* Each check uses a fixed API origin, no credential headers, an eight-second timeout, a 12 MiB decoded response cap and no redirects. Ashby boards above 5,000 rows are unsupported. Existing expiry, pause, ownership, budget and delivery rules apply. Large or unverifiable results may block a watch. Changing page templates, custom domains and live notification delivery need more evaluation.

**Verification.** The initial SmartRecruiters regressions failed twice and the six Ashby cases failed before their adapter was added. After implementation 10 command tests and nine focused integration cases passed against synthetic data. The [integration suite](../tests/assistant.integration.ts) exercised chat, Telegram, WhatsApp, approval, cross-user checks, database reconnects, simultaneous wakes and duplicate suppression. A location change produced one update. A temporary Ashby omission produced none. An unrelated posting and embedded instructions were excluded from notices. Both [browser sizes](../tests/browser.mjs) rejected a lookalike host and submitted the canonical IDs for both providers to the fixture.

The interface retains the installed MIT-licensed [React 19.2.7](https://github.com/facebook/react/releases/tag/v19.2.7) and [React Native 0.88.2](https://github.com/facebook/react-native/releases/tag/v0.88.2) controls. A [design engineering post on X](https://x.com/emilkowalski/status/2103516287452483885) suggested stress testing unusual labels and long content. The form keeps a short persistent label and separately described provider hints. No new UI packages or client requests were added.

## Landing page and first chat on 27 December 2026

The homepage restores the [original Hedwigs design](https://github.com/Mayank-saraswal/jacksparrow/blob/1342635/src/app/page.tsx) with locally served [Geist Sans and Geist Mono](https://vercel.com/font) from the existing [1.10.0 release](https://github.com/vercel/geist-font/releases/tag/v1.10.0) under the SIL Open Font License. The headline and inline prompt use the same family. Adjustments to tracking, leading and line breaks are scoped to this page.

[Chromium fixtures](../tests/browser.mjs) checked loaded font faces and headline fit at [1366px](screens/desktop-landing.png), [390px](screens/mobile-landing.png) and [320px](screens/mobile-narrow-dark.png). The section links, FAQ, one-time draft handoff without prompt text in the URL and device-only planner at `/?planner=1` passed with simulated auth. Real provider login and production release remain separate checks.
