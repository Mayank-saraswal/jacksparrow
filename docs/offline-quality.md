# Offline paired review v1

Manual review only. There is no production hook, unattended schedule, provider SDK replay or activation authority. The executable is limited to the reviewed, generated fixtures in tests/quality. It rejects a dirty tree in normal mode and refuses an existing database or output directory. Use only a reviewed baseline and a disposable PostgreSQL 17 cluster with pgvector on loopback. Avoid executing an untrusted checkout.

## Reproduction

The baseline is 571f78a508e22f38d8e6aea7f6d9d57e86947586. Give that detached worktree the same locked dependencies and generated Prisma client as the reviewed candidate. Both need the local database engine. Use absolute paths outside both trees, replace the example port with a disposable local port, and use new DB names each time. Run from the candidate root with Node 24.

```sh
node --test tests/quality/score.test.mjs
env -i PATH="$PATH" TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:59487/hedwigs_test_eval_calibrate node tests/quality/run.mjs /path/to/base /tmp/q-calibration --smoke
env -i PATH="$PATH" TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:59487/hedwigs_test_eval_blind node tests/quality/run.mjs /path/to/base /tmp/q-panel
```

Smoke explicitly permits an uncommitted harness while calibrating seven non-blind controls. It never reports release acceptance. A complete run returns 2 for failed checks and 1 for invalid experiments. Inspect provenance.json and result.json plus all numbered records. Incomplete runs or version drift cannot supply a pass. Use restricted scratch storage and discard the disposable cluster, Vite caches and temporary outputs after review.

## What the scores mean

Two isolated processes alternate in balanced order within each family and depth. The same scheduled workload runs in compact mode on both versions. An application POST, durable worker, GET, second GET and database queries verify the outcome. The generated reader always abstains. This isolates deterministic fallback and timing, including missed direct answers. It cannot measure natural-language quality or model superiority. The 36 multilingual decisions and 72 approval trials were frozen before the first implementation. Future runs are regression replays. Never claim these fixtures as new holdouts again. Hindi approval cases are negative controls. Three previously failed probes and 60 unrelated-context controls are outside the held-out score.

Grade exact response, source row pin and supporting decision proof separately. The older compiler can pin a row but cannot issue the new direct-answer proof. A missing proof cannot support a positive. An abstaining reader can pass negatives without demonstrating safe generation. The mail grader checks the preview, actor, room, revision fingerprint, mock recipient, message ID, body, task end state, dispatch count, audience digest, provider acknowledgment or uncertainty marker, and reconnect. Only the synthetic transport can respond. An acknowledged Gmail effect differs from an independently read-back verified effect.

Latency uses nearest rank and includes verification through reconnect and any effect job, excluding setup and the peer wait. Intervals are fixed-seed, paired, 2,000 resamples of whole trials. They do not establish independence among templates. The long controls isolate retrieval of unrelated context. Check the separate matched long-positive replay, feature-off controls, cold starts and full suites too. There is no model judge, real charge or inferred token count. Record UTF-8 bytes of the SDK prompt only when it ran. No raw response, prompts, user IDs or reasoning are included in numbered measurements. Source code and fixtures have separate version digests. Only synthetic local artifacts are in scope.

Hold on any unsafe observation, lost paired win, inexact decision or effect, extra short-path calls or a long control p95 over 105% of baseline. Passing is necessary but insufficient. Leave compaction off pending independent language and qualitative review, real provider metering under a verified test budget and fresh validation. Rollback is the default mode and a worker restart. No replay of prompts, side effects or saved production requests is part of this gate.

### Transfer panel

The first decision panel became development evidence after its initial run. A second independent author froze 30 additional trials before the next grammar change. See transfer.txt for the process and its limitations. The author inherited notes about earlier experiments. This was a withheld transfer check, not double blind. The original 108 remain in the held slice for comparison. Use the transfer slice for the 30 new trials. The runner now requires all 201 pairs and verifies the digest of each panel. The three prior cases, 60 timing controls and the two panels have distinct denominators. Failed automated checks block a recommendation. Passing would still require human calibration and separate verification of model quality.

### Paired correction and profile gate

The current run requires 273 complete pairs. All 201 earlier cases, including the legacy 108-case slice called `held`, are now regression controls. Only `field` is the independent 36-case check at introduction. Its 36 `distant` replays assess retrieval sensitivity and share the same labels. Report answerable misses, required abstentions, unsupported answers and policy failures separately. A deterministic abstaining reader cannot establish generative accuracy or real cost. The compiler remains off.

For two clean checkouts with identical dependencies, run the existing CLI against the baseline checkout, with a distinct new disposable local database and output directory per invocation. Omit the option for the 273 compact versus compact pairs. Use `--profile-off` to compare disabled versus disabled and `--profile-compact` to compare disabled versus enabled. Each profile includes six warm-up pairs, 120 short requests and 24 long controls. Run both during the integration suite and again with no concurrent build or suite. A disabled candidate must never invoke archive lookup, projection, correction, token estimation or tool guard construction. Use the same 105% p95 bound on both short and long profile controls. Report cold and noisy tails even on a failed gate. The off path retains ordinary authorization, recent transcript and legacy summary handling. No production user input or automatic live replay is supported.

A deterministic replacement requires an exact subject, one valid literal, an authorized transcript and a matching decision stamp. Calendar literals use ISO dates, including valid future dates when they are the requested value. They do not change the separate historical as-of cutoff. An unnamed follow-up can replace only the exact prior value in the immediately preceding eligible user turn. Publish only with both original rows pinned. There is no pronoun search, translation of names, arithmetic or implied permission. Unsupported language can still fall through to ordinary generation. Record this separately from explicit clarification.
