# Hedwigs

A personal assistant for the web, Android and iOS. Start at **Chat**. Ask a question, set a reminder or queue a read-only report. Review the exact proposed changes in **Activity**, manage watches in **Automations**, and track monthly USD renewals in **Subscriptions**. The meeting calendar, inbox, organization tools and scheduled mail remain available.

Use **Hedwigs chat** for requests, draft approvals and changes to ongoing work. [Link Telegram or WhatsApp](CHANNELS.md) for optional notifications only. Replying to an alert cannot start work or approve a draft.

[Architecture and data model](docs/architecture.md) · [Research](docs/assistant-research.md) · [Grok Bot task comparison](docs/grok-bot-capabilities.md) · [Neon transfer status](docs/neon-cutover.md) · [Interaction design](docs/interaction-research.md) · [Vercel, Corsair and production checks](docs/vercel-gateway.md) · [Delivery, tests and limits](docs/assistant-delivery.md) · [Changed files](docs/files-changed.txt)

[![Hedwigs home](docs/screens/desktop-landing.png)](docs/assistant-delivery.md#screenshots)

Try “Remind me every weekday at 8:30 AM to check my priorities” or “Roz shaam 6 baje yaad dilana ki walk”. The local [reminder planner](docs/screens/mobile-planner.png) at `/?planner=1` lets you review dates and download a calendar file without creating a server task.

## Try the phone UI without keys

With Node 24 and Expo Go compatible with SDK 58, run the following from the project directory.

```sh
cd mobile
npm ci
npm start -- --go
```

Scan Metro’s QR code from your phone on the same network. This opens a labeled sample preview without credentials. [Mobile setup](mobile/README.md) covers sign-in and server configuration.

## Run the full service

Use Node 22.13+ or 24 and Bun. Configure an isolated PostgreSQL database with pgvector or a development Neon branch. See the [local guide](docs/local_development.md) **before running migrations**. The bootstrap is exclusively for a fresh empty database.

```sh
bun install --frozen-lockfile
cp .env.example .env
# Configure development values locally before continuing.
bun run db:generate
bun run db:bootstrap
bun run dev
```

In a second terminal run `npx inngest-cli@latest dev -u http://localhost:3000/api/inngest`. Open [Chat](http://localhost:3000/dashboard). Both the Node service and worker delivery must remain available for offline tasks. For an existing installation follow the migration procedure in the local guide. Keep real service and billing keys out of tests.

This project began as Jack Sparrow for the Corsair × Chaicode Hackathon. The assistant branch builds on Vercel. The separate Neon database has a verified empty application schema. The Vercel branch preview is connected to Neon and returned HTTP 200 for readiness. Production migration, live integrations and signed native releases remain separate steps.
