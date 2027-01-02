# Telegram and WhatsApp notifications

Use **Hedwigs chat** on the web or in the app to give instructions, review a draft, approve an action or stop work. Telegram and WhatsApp can receive optional notifications. Replies, forwarded messages and old approval buttons cannot control Hedwigs. If you still see a draft from a linked chat, discard it in **Activity** and ask for a new one in a private Hedwigs chat.

## Link a private destination

1. On the web, go to **Settings → Notification channels**. Choose **Generate link code** for Telegram or WhatsApp. The six-character code is single-use and expires in ten minutes. Keep it private.
2. Complete setup in a private chat on the selected service.
   - For Telegram, scan the QR code or send `/link CODE` to the bot.
   - For WhatsApp, send only the code to the configured business number.
3. Refresh Settings. Under **Offline notifications** on the web or in the app’s **Profile**, choose the linked destination. Linking alone does not select it.

Choose **Activity only** to stop the assistant’s optional offline alerts. Individual reminders can include their text. Other assistant alerts point to Activity or summarize unread counts. Message charges may apply.

Email follow-up reminders and shared-inbox assignment and mention notices use a separate delivery path. They can use any linked destination even with **Activity only** selected. To stop all linked notifications, choose **Unlink** for each service in web Settings. Activity remains available in Hedwigs.

## How delivery works

The two provider webhooks verify requests and handle pairing. A valid code for that service can link a private destination. Ordinary messages do not start an assistant turn or invoke a model. A separate delivery worker checks the current preference, link and notification eligibility before sending. No model key is required for pairing or delivery.

## Telegram setup

1. Create a bot with [@BotFather](https://t.me/botfather); copy the token →
   `TELEGRAM_BOT_TOKEN`.
2. Choose a secret string → `TELEGRAM_WEBHOOK_SECRET`.
3. Register the webhook on your own trusted HTTPS origin. Replace the placeholder with the host for your installation.
   ```
   curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
     -d "url=https://<your-domain>/api/channels/telegram" \
     -d "secret_token=$TELEGRAM_WEBHOOK_SECRET"
   ```
   Telegram sends the secret in the `X-Telegram-Bot-Api-Secret-Token` header,
   which the route verifies.

## WhatsApp setup (Meta Cloud API)

1. In the Meta app dashboard, get the **permanent token** →
   `WHATSAPP_TOKEN`, the **phone number id** → `WHATSAPP_PHONE_NUMBER_ID`, and
   the **app secret** → `WHATSAPP_APP_SECRET`.
2. Choose a verify token → `WHATSAPP_VERIFY_TOKEN`.
3. Set the webhook callback URL to
   `https://<your-domain>/api/channels/whatsapp` and the verify token above.
   Meta calls `GET` once to verify (the route echoes `hub.challenge`), then
   `POST`s messages signed with `X-Hub-Signature-256` (verified via the app
   secret).
4. Subscribe to the **messages** webhook field.

## Retired approval cards

The following archival description applies only to older versions. These callbacks are disabled. Opening an old card or replying to an old draft cannot grant approval, even when the destination is still linked.

- **Telegram**: inline keyboard — Approve / Edit / Reject (`callback_data`
  = `decision:<pendingActionId>`).
- **WhatsApp**: interactive reply buttons with the same ids (max 3).

Tapping **Approve** executes via the shared `executePendingAction` (identical to
the web tray), **Reject** cancels, and **Edit in app** replies with a deep link
to the web Pending Actions tray.
