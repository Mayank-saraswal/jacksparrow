# Hedwigs delivery and evaluation

Release based on `88f9910`, verified on `assistant/neon-runtime`. [Exact file manifest](files-changed.txt) · [Sourced research and sequencing](assistant-research.md) · [Vercel, gateway and seven evaluation areas](vercel-gateway.md) · [Architecture and schema](architecture.md) · [Setup, database transfer and rollback](local_development.md) · [Expo](../mobile/README.md)

The GitHub branch has been published. A fresh Neon database has the verified schema and no production user data. Vercel built the preview. Following branch-only Sensitive configuration, the authenticated Vercel preview health check returned HTTP 200. The [interaction report](interaction-research.md) covers the new landing page and the inbox feature merge. No production traffic or live data was moved. No paid model or live connector action was used for verification. The legacy example environment file contained credential-like Calendly, Zendesk, HubSpot and Clerk webhook values. Those have been cleared in the template. Rotate any that were valid before connecting providers. Previous Git history remains unchanged.

## Recurring reminder and migration checks

See the [Grok Bot comparison](grok-bot-capabilities.md) and [transfer status](neon-cutover.md). The [snapshot test](verification/copy.txt) verified 136 synthetic rows and rollback after a field mismatch. [Planner mode](verification/planner.txt) served the public page in an isolated build and refused account operations. No live user records were accessed. [Desktop](screens/desktop-planner.png) and [phone](screens/mobile-planner.png) captures show the optional maintenance wording. In a normal build open `/?planner=1` for the same device-only calendar tool without the maintenance notice.

The authenticated Vercel preview for `fbe6725` returned HTTP 200 on [home](https://jacksparrow-1zybwhkcj-mayanks-projects-5405b8b5.vercel.app/), [planner](https://jacksparrow-1zybwhkcj-mayanks-projects-5405b8b5.vercel.app/?planner=1) and the database health route `/api/health` with `{"ok":true}`. These checks establish preview reachability and database connectivity only.

## What you can try

| Request or action | Expected experience |
|---|---|
| “Set quiet hours from 10 PM to 7 AM” or “Quiet hours 22:00 se 07:00 tak set karo” | In personal web or Expo chat, delay optional Telegram or WhatsApp alerts every day while Activity stays current. Ask “Show my quiet hours” or say “Quiet hours band karo” to resume. [Evidence](grok-bot-capabilities.md#quiet-hours-for-linked-notifications) |
| “Quiet hours summary chalu karo” or “Turn on quiet hours summary” | After setting quiet hours, group new linked alerts from the quiet window into unread counts. Details stay in Activity. Say “Quiet hours summary band karo” to stop grouping. [Evidence](grok-bot-capabilities.md#quiet-hours-summary) |
| “Subah wali summary ki details dikhao” or “Show my latest quiet hours summary” | Review up to six current unread personal items from the latest grouped notification on web or Expo. The morning request checks local time. Linked chats keep counts only. [Evidence](grok-bot-capabilities.md#latest-quiet-hours-summary-details) |
| “Aur dikhao” or “Show more” | Reply directly to a quiet hours summary page in the same personal chat within 15 minutes. Continue from the last item shown, with up to six more unread previews. [Evidence](grok-bot-capabilities.md#continuing-a-quiet-hours-summary) |
| “Dusre wale ki ek ghante baad yaad dilana” or “Remind me about the second one in an hour” | Reply directly to a personal quiet hours summary page within 15 minutes. Repeat one fully visible unread reminder in Activity and the same chat. [Evidence](grok-bot-capabilities.md#one-time-reminders-from-a-summary) |
| “Wahi reminder shaam 6 baje kar do” or “Move that reminder to 6 PM” | Reply to a one-time reminder confirmation within 15 minutes in the same personal chat. Keep its local date and time zone, or specify today or tomorrow. [Evidence](grok-bot-capabilities.md#moving-a-confirmed-reminder) |
| “Wahi reminder cancel kar do” or “Cancel that reminder” | Reply to the one-time confirmation or its time change in personal web or Expo chat. Cancellation requires an unclaimed future reminder within 15 minutes of the original confirmation. [Evidence](grok-bot-capabilities.md#canceling-a-confirmed-reminder) |
| “Is that reminder still active?” or “Woh reminder abhi bhi active hai kya?” | Ask directly after a confirmation, time change, cancellation or fired one-time reminder in personal web or Expo chat. [Check its current status](grok-bot-capabilities.md#checking-a-reminder-in-chat) without marking the alert read or sending another notification. |
| “Woh reminder agli baar kab aayega?” or “When will that reminder run again?” | Ask within 15 minutes of a recurring reminder confirmation or alert in its personal web or Expo conversation. [Check the next occurrence](grok-bot-capabilities.md#next-occurrence-of-a-recurring-reminder) in the original zone, including the GMT offset. Use Automations for series changes. |
| “Mera next reminder kab hai?” or “When is my next reminder?” | [Find the next personal reminder](grok-bot-capabilities.md#next-personal-reminder) across schedules in web or Expo chat. See up to three reminders tied for the earliest future time in the requesting timezone. Private summary follow-ups stay in Activity and their original chat. |
| “Kal mere kaun-kaun se reminders hain?” or “What reminders do I have tomorrow?” | [Preview tomorrow’s reminders](grok-bot-capabilities.md#tomorrows-personal-reminders) in personal web or Expo chat. Times follow the requesting timezone, with offsets on clock-change days. Up to six entries appear in order. |
| “Aaj mere kaun-kaun se reminders baaki hain?” or “Which reminders are left today?” | [See today’s remaining reminders](grok-bot-capabilities.md#remaining-reminders-today) in personal web or Expo chat. Due checks are flagged separately. The list leaves Activity unread. |
| “Is hafte mere kaun-kaun se reminders baaki hain?” or “What reminders are left this week?” | See [remaining reminders this week](grok-bot-capabilities.md#remaining-reminders-this-week) in personal web or Expo chat. The first six scheduled times through local Sunday include weekday, date and time. |
| “Which reminders did I miss?” or “Aaj kaun se reminders miss hue?” | Recap up to six unread reminder notices. The default window is 24 hours. Today and yesterday use local dates. In a linked chat only reminders already sent to that selected link qualify. [Evidence](grok-bot-capabilities.md#unread-reminder-recap) |
| “Which sends still need my attention?” or “Mere kitne scheduled emails ka review baaki hai?” | In personal web or Expo chat, see the count and oldest scheduled time of unconfirmed emails awaiting review. With scheduled email alerts enabled, “Kya pending hai?” also includes a count. [Evidence](grok-bot-capabilities.md#scheduled-mail-in-personal-chat) |
| Find unreviewed emails in [Scheduled](screens/mobile-needs-review.png) or [Expo](screens/expo-needs-review.png) | Choose **Needs review** to skip reviewed items across all pages. Switch to **All** to see them again. [Evidence](grok-bot-capabilities.md#finding-older-emails-that-need-review) |
| Mark an unconfirmed email reviewed in Scheduled or Expo | In All, a [review date and Undo review](screens/mobile-mail-reviewed.png) appear. The send remains unconfirmed. [Evidence](grok-bot-capabilities.md#reviewing-an-unconfirmed-send) |
| Enable scheduled email alerts in [Personal settings](screens/mobile-mail-preference.png) or [Expo Profile](screens/expo-mail-preference.png) | An unconfirmed send adds one private [Activity notice](screens/desktop-mail-review.png). The web link opens uncertain mail. Expo offers [Activity → Review scheduled mail](screens/expo-mail-review.png) with Older and Newer controls. [Tests and limits](grok-bot-capabilities.md#private-scheduled-mail-notices) |
| “Remind me every Monday at 5 PM to wrap up” | One calendar schedule anchored to the local time. Pause, resume or cancel from Automations. |
| “Remind me tomorrow morning to review my notes” | Acknowledgment with local time. A durable wake produces Activity and a chat result, plus a linked notification if enabled. |
| “Aaj ki agli meeting ka brief do” or “Prepare me for my next meeting today” | [Personal meeting prep](grok-bot-capabilities.md#next-meeting-prep) shows local time, duration, the first overlap, visible RSVP counts and a Calendar link when available. It leaves invitations unchanged. |
| “Aaj ki agli meeting ka brief Gmail ke saath do” or “Prepare me for my next meeting today with Gmail” | [Guest inbox context](grok-bot-capabilities.md#guest-inbox-context) adds the latest matching synced inbox link from the past 30 days for an eligible one-on-one. |
| “Aaj ka brief Gmail aur Calendar ke saath dikhao” | Combine local commitments with Calendar and up to three [synced Gmail priorities](grok-bot-capabilities.md#gmail-priorities-in-a-personal-brief) for this turn. Personal chat only. |
| Approve a meeting on your primary Google Calendar | Hedwigs [checks the time again](grok-bot-capabilities.md#approved-google-calendar-bookings) before booking. If the slot filled up, choose a different time and review a new draft. If the response is lost for a plain or Meet booking, Hedwigs [looks up the same event](grok-bot-capabilities.md#recovering-a-lost-calendar-receipt) once. If the worker stops before it can save the outcome, [a separate read can recover it after five minutes](grok-bot-capabilities.md#interrupted-calendar-bookings). If the result is uncertain, use [Check Calendar again](grok-bot-capabilities.md#checking-a-booking-again) once before approval expiry. If still uncertain, inspect Calendar directly before retrying. |
| “Aaj calendar pe 2 PM se 5 PM ke beech 30 min ka free slot batao” | Search [only those hours](grok-bot-capabilities.md#requested-hours-for-free-time) today. You can also use 14:00 and 17:00. |
| “Kal calendar pe 14:00 se 17:00 tak 30 min ka free slot batao” | Check [tomorrow's availability](grok-bot-capabilities.md#free-time-tomorrow) on your primary Google Calendar. The reply includes the date and time zone. If it shows an exact opening, say “Ye slot hold karo” to [review a personal hold](grok-bot-capabilities.md#holding-a-single-opening). |
| “Remember my working hours are 9 AM to 5 PM” | Save [daily hours](grok-bot-capabilities.md#saved-working-hours) in personal web or Expo chat. Add “on weekdays” to [skip weekend checks](grok-bot-capabilities.md#weekday-working-hours). Ask “Mere working hours kya hain?” to see them or “Forget my working hours” to remove them. Explicit hours override the preference once. |
| “Agle working day calendar pe 30 min ka free slot batao” | Check your [next working day](grok-bot-capabilities.md#next-working-day) using saved shifts. Skip vacations and nonworking days within the next six weeks. |
| “Find me two 30-minute slots on my calendar on my next working day” | Suggest [up to two openings](grok-bot-capabilities.md#two-calendar-options) without overlapping or booking them. For tomorrow, you can [reply with just the hours](grok-bot-capabilities.md#answering-a-calendar-time-question) when asked. |
| “Kal calendar pe 20 min ke do free slots batao” followed by “14:00 se 14:40 tak” | If no hours are saved and tomorrow is available, answer in the same chat within 15 minutes. The range applies only to this lookup. |
| “Hold the second slot” or “Dusra slot book kar do” | After asking for two openings, [choose a personal hold](grok-bot-capabilities.md#holding-a-displayed-calendar-option) by position. If you say “this slot” and both fit, answer the follow-up with “First” or “Doosra wala”. Review the draft before anything is booked. |
| “Is this slot still free?” or “Ye slot abhi bhi free hai?” | [Check the displayed time](grok-bot-capabilities.md#rechecking-this-slot) in the same chat. If there are two options, answer “First” or “Doosra wala”. Checking leaves the calendar unchanged. |
| “Is the second one still free?” or “Dusra slot abhi bhi free hai?” | Immediately after a two-slot search, [check one displayed time again](grok-bot-capabilities.md#rechecking-a-calendar-option) on the same primary Google Calendar. A recheck never reserves the time. |
| “Find another slot” or “Koi aur slot batao” | Immediately after a confirmed conflict, [find a different time](grok-bot-capabilities.md#replacing-a-busy-calendar-option) in the original window. Both previous suggestions are excluded. Nothing is booked. |
| “Find an earlier slot” or “Iske baad ka slot batao” | Ask immediately after a conflict to check [only before or after the busy option](grok-bot-capabilities.md#earlier-or-later-calendar-options) on the same day. The duration stays the same. |
| “Find another slot after 2 PM” or “11 AM se pehle koi aur slot batao” | After a verified conflict, [limit the start or end time](grok-bot-capabilities.md#calendar-replacements-with-a-clock-cutoff) inside the original search. Reply to an unclear time with AM, PM or a complete clock time. |
| “Between 2 PM and 4 PM” or “2 PM se 4 PM ke beech koi aur slot batao” | Immediately after a confirmed conflict, [narrow the search](grok-bot-capabilities.md#replacement-within-a-time-range). If asked for clearer times, send both together in the same chat. |
| “Is the replacement slot still free?” or “Ye naya slot abhi bhi free hai?” | Right after a conflict and a new suggestion, [recheck that time once](grok-bot-capabilities.md#rechecking-a-replacement-slot). If it is free, ask separately for a hold. The original deadline stays in place. |
| “Hold this slot” or “Ye slot book kar do” | Reply immediately after a [free recheck](grok-bot-capabilities.md#holding-a-rechecked-calendar-option) or a [replacement opening](grok-bot-capabilities.md#personal-hold-for-a-replacement-slot). Review the exact time, time zone and account. Only approval can create “Personal hold” on the primary Google Calendar. No guests or video link. |
| “Agle working day calendar pe 11:30 se 13:30 ke beech 30 min ka free slot batao” | Check only [the requested part of each shift](grok-bot-capabilities.md#preferred-hours-on-the-next-working-day). The search skips lunch and stops at the first fit. |
| “30 July se 2 August tak meri chhutti hai” | Save an [inclusive vacation range](grok-bot-capabilities.md#vacation-ranges) for free-slot searches, up to 32 stored dates. |
| “Kal meri chhutti hai” | Skip [one local date](grok-bot-capabilities.md#single-days-off) for calendar openings across personal chats. “Kal ki chhutti hata do” removes it. |
| “Set my Friday working hours to 9 AM to 1 PM” | Changes only Friday in an existing [workweek](grok-bot-capabilities.md#different-hours-by-day). An off-day stays off. |
| “Mere working hours Sunday se Thursday tak 9 AM se 5 PM set karo” | Save [custom working days](grok-bot-capabilities.md#custom-working-days). Friday and Saturday require an explicit time range for a one-time check. |
| “Mere working hours weekdays par 9 AM se 12 PM tak aur 1 PM se 5 PM tak set karo” | Save [split shifts](grok-bot-capabilities.md#split-working-hours). The slot finder skips the lunch break and checks the afternoon only if needed. |
| “Aaj calendar pe 15 min ka free slot batao” or “Find me a 30-minute slot on my Google Calendar today” | Find the [first opening](grok-bot-capabilities.md#personal-free-time) of 5–240 minutes on your primary Google Calendar today. Personal chat only. Nothing is booked. |
| “Aaj ka brief calendar ke saath dikhao” or “Show me today’s brief with Google Calendar” | Personal chat only. Check the next timed events and first overlap on the primary calendar once. [Scope and tests](grok-bot-capabilities.md#calendar-overlaps-in-a-personal-brief) |
| “Aaj ka brief dikhao” or “Show me today’s brief” | Show open reviews and today’s remaining alerts in local time. This leaves schedules unchanged. |
| “Show me today’s brief with this week’s renewal total” or “Aaj ka brief is hafte ke renewal total ke saath dikhao” | [Add an estimated count and USD total](grok-bot-capabilities.md#optional-renewal-total-in-a-personal-brief) through Sunday to one personal web or Expo brief. “Without renewals” omits both totals and renewal alerts. |
| “Aaj ka brief job updates ke saath dikhao” | See which fields changed on [Ashby and SmartRecruiters](grok-bot-capabilities.md#what-changed-in-a-job-posting) or [Greenhouse and Lever](grok-bot-capabilities.md#greenhouse-and-lever-field-changes) watches. [Lever location alerts](grok-bot-capabilities.md#lever-secondary-locations) also fire when a city is added or removed. Open the link for current details. |
| “Bengaluru mein ye job available ho toh mujhe batana” plus a Lever link | Activate a [one-time alert](grok-bot-capabilities.md#one-time-lever-city-alerts) in Automations. Use the full location label. For removal, try “Tell me when this job is no longer listed in Bengaluru” with the link. |
| “Agli job ki locations dikhao” or “Show locations for another job” | When your personal brief offers [another posting](grok-bot-capabilities.md#another-job-in-the-same-brief), ask once in the same chat. Use the new number, for example “Job location 4 track karo”. Both lists expire 15 minutes after the brief. |
| “Job location 2 track karo” or “Watch job location 2” | If a personal job brief offers [Lever location choices](grok-bot-capabilities.md#lever-location-choices), reply in the same chat within 15 minutes. Activate the new alert separately. The original stays active. |
| “Aaj ka brief job aur release updates ke saath dikhao” | See [unread job and GitHub release changes](grok-bot-capabilities.md#unread-watch-updates-in-a-personal-brief) from the past seven days with source links in one personal web or Expo brief. |
| “Give me a morning brief” | A daily check at 09:00 for current reviews and upcoming reminder or renewal alerts. Suppresses empty and unchanged lists. |
| “Remember that my project is Iris” | A private editable fact available to web, linked channels, Expo and the report worker. |
| “Research my inbox and calendar in the background” | A short acknowledgment and persistent bounded read-only report. Missing requested provider evidence blocks completion. |
| “Tell me when someone replies to this email” | With model and mailbox access the assistant can propose a watch. Activate the correct thread in Automations. You can also paste a Gmail link in New automation and optionally specify a sender. [Mail marked as automatic](grok-bot-capabilities.md#automatic-mail-and-reply-watches) and [recognized calendar RSVPs](grok-bot-capabilities.md#calendar-responses-in-gmail) keep the watch open. |
| “Monitor this opening” | Paste one Greenhouse, Lever, SmartRecruiters or Ashby link in Automations. In chat, send “Is job pe nazar rakhna” with the link, then activate the proposed watch. The first check is quiet. [Scope and examples](grok-bot-capabilities.md#public-job-monitoring). |
| “Watch releases for https://github.com/vercel/next.js” | Activate the public repository watch in Automations. The first observation is silent. A later stable release triggers an alert. |
| “Find Priya in Google Contacts” | With consent, look up names and addresses. A Google Slides link can also be read with its separate grant. |
| “Research Gmail and Outlook in the background” | Answer the provider question in the same conversation within 15 minutes to resume a single report. |
| “Draft an email to…” | Review the exact revision and account. Approval schedules one claimed attempt. If its outcome is uncertain, use [Check Gmail Sent](grok-bot-capabilities.md#checking-gmail-sent) once before expiry. It only reads the receipt. |
| Send Later and Undo Send | After [an interrupted Gmail send](grok-bot-capabilities.md#interrupted-scheduled-gmail), look in Scheduled. One automatic check can verify the original Sent copy. If uncertain, inspect Sent before trying again. |
| “Mujhe kal 5:20 baje yaad dilana ki Mira ko call karna” | A single clock question. Answer “shaam” in the same chat within 15 minutes. Activity and Expo return to that conversation. |
| “Kal subah yaad dilana ki chai lana” | Set a 9 am local reminder. “Kya pending hai?” lists upcoming alerts, reviews and current work. |
| “Find the launch plan in Google Drive and summarize the Google Doc” | With both grants, look up files by name and read plain text from the selected result. For a spreadsheet, provide its Google Sheets link, tab and range. |
| Watch a Google Doc in Automations | Choose a document link and optional phrase. The daily monitor sends one phrase alert and stops, or alerts on changed text if no phrase was entered. [Desktop](screens/desktop-document-watch.png) · [Mobile](screens/mobile-document-watch.png) |
| “Is hafte meri kaun-kaun si subscriptions renew hongi?” or “Which subscriptions renew this week?” | [See remaining renewals](grok-bot-capabilities.md#weekly-subscription-estimates) through Sunday in personal web or Expo chat. Estimates use saved monthly USD amounts. No billing account is accessed. |
| Subscriptions | Add a service, USD amount and next renewal. Flip pages, inspect a date and sort by date or amount. The reference totals are fixture data. This feature never makes payments. |

## Evidence

Testing used Node 24.22.3 on Linux, isolated loopback PostgreSQL, an in-memory pgvector instance and synthetic provider responses. The Next.js production build used a dummy public key and skipped environment validation. All results below refer to local checks.

| Evaluation | Actual outcome |
|---|---|
| [TypeScript](verification/typecheck.txt), [lint](verification/lint.txt), [Next build](verification/build.txt) | Passed. Next 15 completed 32 static generation steps. The lint command emits its Next 16 deprecation notice. Standalone output includes the Linux Prisma engine. |
| [Standalone startup](verification/standalone.txt) and [Neon](verification/neon.txt) | The built server returned HTTP 200 on localhost with an isolated full schema and HTTP 503 on the no-vector control. The readiness query also passed independently on Neon. The Vercel preview returned HTTP 200 after its branch-specific database configuration. |
| [Web units](verification/unit.txt) | 223 passed across 29 files. The real AI SDK formats generation and embedding requests against a mock gateway and fails closed on a rate limit. |
| [Integration](verification/integration.txt) | 41 passed across two files. Calls real HTTP chat, Prisma, authenticated SSE handler, tRPC procedures, worker handlers and the Expo network adapter. Inngest delivery, Clerk identity, model and remote provider calls are mocked. A local test also provisions synthetic credentials with the real Corsair SDK and validates the generated OAuth scopes and rejected cross-account callbacks. One case exercises actual AI SDK multi-step generation with a scripted model. An additional 30-message sample checks durable acknowledgments in two languages without generation. The two Prisma missing-row errors in the trace are expected for the competing approval and tenant guard checks. |
| [Fresh database](verification/bootstrap.txt) and [vector ranking](verification/pgvector.txt) | PGlite with pgvector accepted baseline, 20 recorded historical migrations and both new migrations. A repeat bootstrap refused a nonempty schema. Ranking excluded a misfiled account and a second owner. Compatibility rollback preserved fixture rows. |
| [Browser](verification/browser.txt) | Chromium passed 1366 × 850 and 390 × 844 landing, tab focus, draft handoff, mobile drawer, 320px dark layout, chat, navigation, calendar totals, forward and backward turns, sort selector, form inputs and review rendering. Real React components with fixture auth, routing, query and network adapters. |
| [Expo typecheck](verification/expo-typecheck.txt) and [client tests](verification/expo-tests.txt) | Six tests passed covering origin validation, no-token handling, UTF-8 fragments, non-replay on failures, SSE parsing and renewal dates. |
| [Expo Go packager](verification/expo-go-status.txt), [native export](verification/expo-native-export.txt) and [preview](verification/expo-preview.txt) | Metro responded locally. Both native Hermes bundles exported at 3.7 MB each after reducing icon imports from the 12 MB first build. The browser-rendered Expo fixture passed all five tabs. Native installation and real device interaction were not tested. |

### Behavior and performance

* **Task success and recovery** — deterministic assertions passed for closing the response, competing wakes, a disconnected Prisma client, an expired running lease, lost dispatch, budgeted continuation, paused and canceled work, revised drafts, expiry, rejection and access changes. Time-based scenarios advance task due times directly. Worker restarts are simulated with persisted state and reconnection. Live Inngest crash recovery was not exercised.
* **Notification precision** — the Gmail fixture emitted one true notification for one relevant thread. Other-owner, other-thread, sent and repeated events emitted zero extras. The opening fixture suppressed baseline and unchanged content, reported an edit and stopped on removal. One opted-in Telegram call won a delivery race, and unlinking prevented the next. A new morning brief produced no empty or repeated notice. This sample is too small for a real-world precision estimate.
* **Effects and authorization** — concurrent approvals and wakes produced a single mocked send. The timeout case searched Sent using the stable message id and did not replay the write. No prohibited send was observed in the tested cases. A malicious scripted model could at most create a waiting review in interactive mode. The background tool set did not offer that write. This is limited evidence, not a security certification.
* **Response time and cost** — the first deterministic reminder response on loopback took 376 ms. The 30-message sequential warm sample under concurrent build and browser load measured 80.9 ms median and 173.8 ms p95, with 30 persisted reminders and zero generation calls. A previous run measured 15.6 ms median and 30.3 ms p95 under lighter load. This is timing inside the HTTP handler with mocked auth, not network latency. The web build reports 181 kB first-load JavaScript for the landing page, 252 kB for chat and 201 kB for subscriptions. These are build estimates. No paid inference occurred. Real token costs, answer quality, model first token latency, live notification lag, tail latency and hosted uptime remain unmeasured.
* **Product comparison** — keep Inngest for the existing functions, event routing and durable jobs. Use Vercel with region-aware database placement and bounded streams. The [comparison and deployment checks](vercel-gateway.md) separate product observations from hypotheses.
* **Resumption and relevance** — a mailbox stage survives a later calendar failure and database reconnect. The final synthesis gets zero tools and publishes one event. Public job watches tolerate temporary outages. Duplicate GitHub watches reuse a single task and older releases do not alert. A report question has no scheduled wake until an explicit reply. An uploaded instruction in a summary cannot grant tools.

## Reproducing checks

Use a local test cluster with a disposable loopback-only role and permission to create a fresh database. The integration guard accepts only a loopback `postgres` URL with a database name starting with `hedwigs_test`. The database setup command creates the named test DB and will fail if it already exists. The integration suite uses fresh synthetic identities and a random OAuth schema in the test database. It preserves the records. If the test cluster has no pgvector, the loopback fixture substitutes a real array only for this non-vector suite. The separate vector and bootstrap tests use actual pgvector in PGlite. Bootstrap uses loopback port 55445. The standalone check uses database port 55448 and web port 31477. Use localhost consistently for the web bind address and client. Next normalizes 127.0.0.1 to localhost in middleware and can otherwise repeatedly proxy the request on this version. The Railway Docker image binds 0.0.0.0.

```sh
bun install --frozen-lockfile
npm run db:generate
npm run typecheck
npm test
SKIP_ENV_VALIDATION=1 NEXT_TELEMETRY_DISABLED=1 npm run lint -- --no-cache
SKIP_ENV_VALIDATION=1 npx eslint tests/*.integration.ts --no-cache
npm run test:bootstrap
npm run test:vector
node tests/verified-copy.mjs
export TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55432/hedwigs_test_$(date +%s)
npm run test:db
npm run test:integration
# Use installed Chromium, set CHROMIUM_PATH, or install the Playwright browser.
npm run test:browser
# Fixture-only Clerk public key for local standalone testing.
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk SKIP_ENV_VALIDATION=1 NEXT_TELEMETRY_DISABLED=1 npm run build
node tests/standalone.mjs
# Optional separate planner build on localhost
HEDWIGS_PUBLIC_ONLY=1 NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk SKIP_ENV_VALIDATION=1 NEXT_TELEMETRY_DISABLED=1 npm run build
node tests/standalone.mjs --planner
cd mobile
npm ci
npm run typecheck
npm test
npm run export
npx expo export --platform web --output-dir dist-web
cd ..
node tests/expo-preview.mjs
```

Run browser captures only with the fixture Expo export, leaving both mobile public variables empty. Optional calendar demo generation uses `CALENDAR_FRAMES=/tmp/hedwigs-frames npm run test:browser` then `ffmpeg -framerate 30 -i /tmp/hedwigs-frames/%03d.png -c:v libx264 -crf 16 -pix_fmt yuv420p -movflags +faststart hedwigs-calendar.mp4`. Frames sample the browser’s own CSS animation at 30 fps.

## Screenshots

[Desktop landing](screens/desktop-landing.png) · [Phone landing](screens/mobile-landing.png) · [Small phone in dark mode](screens/mobile-narrow-dark.png) · [Drawer](screens/mobile-menu.png) · [Interactive examples](screens/desktop-examples.png)

| UI | Chat | Activity | Subscriptions | Automations |
|---|---|---|---|---|
| Desktop web | [Chat](screens/desktop-chat.png) | [Review](screens/desktop-activity.png) | [Calendar](screens/desktop-calendar.png) | [Watches](screens/desktop-automations.png) |
| Mobile web | [Chat](screens/mobile-chat.png) | [Review](screens/mobile-activity.png) | [Calendar](screens/mobile-calendar.png) | [Watches](screens/mobile-automations.png) |
| Expo web preview | [Chat](screens/expo-chat.png) | [Review](screens/expo-activity.png) | [Calendar](screens/expo-calendar.png) | Covered in the interaction test |

Screens use simulated records and a December 17, 2026 clock. The Expo row shows React Native Web, not simulator screenshots. The calendar is an independent implementation, including reduced motion, local dates and a paper turn. The native and web surfaces differ in layout and animation.

## Remaining limits and next stage

1. First validate Clerk, OAuth grants, provider identities, real webhook redelivery and revocation, worker retry semantics, Docker packaging, live Neon connections and browser reconnection on an isolated staging deployment. Check outstanding drafts and scheduled sends before enabling workers. Credential rotation and an actual data transfer require the account owner’s authorization.
2. Extend inbox replay beyond the current five-minute sweep of 48 hours of cached Gmail changes, per-provider reconciliation for ambiguous calendar, support and CRM operations, and delivery receipts for linked notices. A remote effect cannot be atomically committed with Postgres. Conservative account update timestamps may invalidate a valid draft after a credential refresh. A timeout does not prove that a provider declined an action.
3. Extend source-specific consent, exclusion handling, richer typed provider output schemas, durable multi-step dependencies and independently checked citations. Reports checkpoint up to three source groups and finish with a tool-free synthesis. Recurring work covers defined triggers. Google Doc text and phrase changes, Greenhouse, Lever, SmartRecruiters and Ashby openings, GitHub stable releases, Gmail replies, reminder, briefing and USD renewal are supported, without general web crawling, arbitrary browser control or an autonomous purchasing feature.
4. Test a representative opt-in dataset for model routing, task correctness, source faithfulness, notification usefulness, cost and latency. Monitor queue depth, expired leases, ambiguous outcomes and direct connection count. Add pagination beyond 150 recent tasks and broaden calendar localization. Existing Mem0 inference data and past chats need separate correction or removal. Uploaded text, Markdown or CSV is limited to 24 KB in the composer. Outbound attachments are not supported by assistant email approval.
5. Verify real Expo Go and signed builds on both platforms, add MFA and social sign-in, integrated connector OAuth, native push opt-in with revocation and more native editing controls. Expo currently uses an existing email-code account, links to web connectors and uses linked messaging for closed-app delivery. No APK, IPA or store submission was produced.
