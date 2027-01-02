# Voice review fixture

## Boundary

`src/server/offline/voice.ts` is an offline test broker. Only the integration fixture imports it. There is no HTTP handler, client feature, audio device, network transport, real speech recognition, speech synthesis or credential. It runs under `offlineOnly()` against disposable loopback PostgreSQL. The fixture supplies trusted session and permission snapshots, a test transport delay and a synchronous playback sink. Each broker has a single lifetime. Process exit discards everything.

The web Bot composer in `src/app/(app)/dashboard/_components/bot-desk.tsx` and Expo's `mobile/src/BotDesk.tsx` submit an audience revision with a text request. `mobile/src/Home.tsx` and `mobile/src/client.ts` also support bound reply references. Sending text through `src/app/api/chat/route.ts` can start work. `consumeReply` in `src/server/agent/approval-proof.ts` has its own authorization contract. The broker never invokes those paths. A review draft has no action, approval reference, chat envelope or dispatch method. Interrupting playback cannot cancel an application task.

## Contract

1. Bind a foreground fixture identity, permission, device and session, owner deletion version, membership epoch, room audience, enabled Bot revision and requested duration. The single-use challenge expires after 30 seconds. Start requires the exact review and affirmative consent. A permission grant alone cannot start capture.
2. Read the real owner, conversation, membership, room and Bot rows at admission, each reconnect, each draft publication and before each cue. Apply the existing workspace membership and room privacy checks. A missing, busy, stale or inaccessible row fails closed. Recheck the local actor, deadline, link and item around asynchronous delivery. A later revocation cannot retract a draft that already reached its recipient.
3. Feed only generated 8 kHz mono PCM16LE tones. Each item requires three ordered 80 ms frames of 1,280 bytes. The first selects one of three fixed rainbow questions in English, Roman Hinglish or Hindi. A marker and a strong final tone yield a review draft. A weak final tone asks for repetition without a draft. Confidence is a fixture label with no measured recognition accuracy. Results carry the synthetic origin, opaque item ID and connection epoch.
4. Reject free text, metadata, arbitrary waveforms, shared buffers, gaps and replay. Wipe each exact-size input view even on rejection and each borrowed output buffer on return. Other sizes and unsupported buffer types remain caller-owned. No payload logging or durable transcript storage. The sink receives at most two generated cues per reviewed item and must respect its abort signal.
5. Stop immediately on withdrawal. New speech, explicit interruption and connection loss abort prior playback synchronously. Pending waits race the abort signal, including a transport that never settles. A fresh affirmative reconnect rotates the link and discards old speech. It never extends consent. Up to two reconnects and eight items fit a session of 1–30 seconds. Wall time and total media duration are independently bounded. These limits apply per broker.

## Reproduction

With an isolated migrated `hedwigs_test_*` loopback database and the existing integration-test environment, run `node node_modules/.bin/vitest run --config vitest.integration.ts --no-file-parallelism tests/voice-offline.integration.ts`. Tests create fictional rooms through `/api/bots`, simulate Clerk identity and deny fetch, model, account and Inngest calls. They check invalidation during delivery, deletion and restoration, member removal and regrant, Bot disablement, transport faults and interruption, plus an unchanged pending approval and zero new messages, Bot turns or tasks.

## Evidence and live prerequisites

- [Realtime conversations](https://developers.openai.com/api/docs/guides/realtime-conversations) and [voice activity detection](https://developers.openai.com/api/docs/guides/realtime-vad) describe interruption and client playback handling. The fixture takes explicit speech-start events and drops pending cues. No remote audio history exists to truncate.
- [Realtime transcription](https://developers.openai.com/api/docs/guides/realtime-transcription) motivates matching results to items even when events arrive out of order. Actual language quality, word error rates, media latency and device echo remain unmeasured.
- [Browser capture permissions](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia), [track shutdown](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamTrack/stop) and [Expo Audio](https://docs.expo.dev/versions/latest/sdk/audio/) describe additional production requirements. A real implementation would need secure capture context, foreground permission and withdrawal UI, verified track teardown, authenticated transport, cross-process admission limits, sensitive-input handling and device testing before any enrollment.
