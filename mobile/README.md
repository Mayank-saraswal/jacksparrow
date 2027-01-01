# Hedwigs for iOS and Android

Expo SDK 58, React Native 0.88, Clerk Expo 4, SecureStore and the existing Hedwigs API. Use Node 24 and npm inside this directory. Native source is separate from Next.js. The root service uses Bun.

## Open a preview

```sh
cd mobile
npm ci
npm start -- --go
```

Use the latest compatible Expo Go on the same network. Scan the QR code with Camera on iOS or the Expo Go scanner on Android. With both public variables absent, the app opens a local, labeled preview. Preview records are synthetic. Messages show a preview response and mutations stay disabled. If the store version of Expo Go does not support SDK 58, use a compatible development build with Xcode on macOS or the Android SDK. SDK compatibility and store availability depend on the device.

## Connect your own instance

1. Start the matching web API and workers. Use a trusted HTTPS origin reachable from your phone. Device localhost is the phone. For an Android emulator, development mode also allows `http://10.0.2.2:3000`. Browser preview is intended for fixture QA. Real cross-origin browser requests may need additional CORS configuration.
2. Enable Native API in [Clerk Native applications](https://dashboard.clerk.com/~/native-applications). Enable email verification codes for existing users. Use the same Clerk instance as the server. Never place a server secret, OAuth credential, database URL or AI key in this app.
3. Copy `.env.example` to `.env`. Set `EXPO_PUBLIC_API_URL` to the API origin without a path. Set `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` to the public Clerk key. Restart Metro with `npm start -- --go --clear`. Sign in with an existing account and its email code. Verify resume and sign-out on a test device. Social-only users, sign-up, SSO and additional MFA steps need further native work. A separate browser session may be required for OAuth management.
4. Chat streams via Expo fetch. The client batches tRPC queries, refreshes on foreground and listens for authorized invalidations. It sends the Clerk token in request headers only. Review exact drafts and reply in chat. Activity keeps outcomes and a link to the draft conversation. Activate, pause, resume or stop watches. Create reminders with local date and time, start a morning brief or add USD subscriptions in Renewals. Use chat or the web for complex watches and draft edits. App data lives in memory apart from Clerk’s token cache. Offline work runs on the server. Closed-app alerts use an explicitly linked chat. No APNs or FCM setup is included.

## Review scheduled mail

In Activity, tap **Review scheduled mail**. Only unconfirmed sends appear. Choose [Needs review](../docs/screens/expo-needs-review.png) to skip reviewed mail, including on older pages. Switch to **All** to find a reviewed item and undo the marker. Changing filters starts at the newest page. Use Older and Newer to move through pages and Refresh to see recent changes. Compare the subject, scheduled time and first To address with Gmail Sent before sending another copy. A blank subject stays blank in the API and appears as “No subject” on screen.

The view works independently of the optional Profile alert. Details load on demand. Back and leaving the foreground close the view. Opening it never sends, cancels or marks anything read. Try the [offline example](../docs/screens/expo-mail-review.png) with no credentials. Connected use requires the matching server with `scheduling.reviewPage` and `scheduling.setReviewed`.

Use **Mark reviewed** after checking one item. **Undo review** removes that marker. Both leave delivery unconfirmed and the Activity notice unchanged. Refresh after changing a marker on another device or if saving could not be confirmed. Preview mode shows sample states and blocks saving.

## Verification

```sh
npm run typecheck
npm test
npm run export
npx expo export --platform web --output-dir dist-web
# From the root after installing web dependencies and Chromium
node tests/expo-preview.mjs
```

The export produces Hermes JavaScript bundles. Native installation, signing, permission prompts, Clerk sessions, deep links and store distribution need an actual build and device checks. No EAS service was used. Bundle identifiers in app.json are proposed defaults. Confirm ownership before any release. The four small calendar brand paths are generated from Simple Icons by `node scripts/icons.mjs`. Brand marks remain the property of their respective owners.
