# Memory consent evaluation v1

This is a synthetic product regression suite for the deterministic memory path at application baseline `3452035`. The English and Roman Hinglish names, decisions and dates were composed independently for this evaluation. Hold out these whole conversations from prompt tuning. The supported command forms were inspected, so this measures behavior on new examples of known grammar. It cannot establish general language understanding.

## Reproduce

Use a freshly migrated, disposable loopback PostgreSQL database with pgvector, the repository dependencies and generated Prisma client. The test refuses non-loopback URLs and database names outside the `hedwigs_test` prefix. The test creates randomized fictional owners and retains local transcripts for assertions. Discard this test database after inspection. Use isolated writable home and temporary directories.

```sh
env -i PATH="$PATH" HOME=/workspace/scratch/grounded/home TMPDIR=/workspace/scratch/grounded/tmp CI=1 \
  TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:59483/hedwigs_test_grounded_memeval \
  node node_modules/.bin/vitest run --config vitest.integration.ts --reporter verbose \
  --no-file-parallelism --testTimeout=180000 --hookTimeout=60000 tests/consent-memory.integration.ts
```

## Independent oracles

- Issue keyed requests to `src/app/api/chat/route.ts`, run `src/server/scale/worker.ts#runIntent` locally and reconnect through GET. Compare the response with stored user and assistant messages. Check intent owner, workspace, conversation, state, attempts and call ledger. Measure nearest-rank p50 and p95 of in-process POST through GET, excluding administrative queries and the separately controlled race.
- Compare the authenticated Settings view with Postgres records. Check source-message binding, command SHA-256, text, version, effective ranges and evidence references independently of any “saved” message. The permitted side effects are local intent, transcript, memory, supporting metadata and the synthetic scope changes. Reject new tasks, pending actions, action receipts and calls to instrumented external interfaces.
- Exercise ordinary mentions, ambiguity, opt-out, quoted instructions, authority language and attached material. Conversation history may still contain user-authored text. An ordinary statement must not become a durable saved note. A candidate remains visible to its owner but cannot answer a factual question.
- Check inclusive starts and exclusive ends of saved decisions, a correction to the active version, historical abstention, conflicts and a withdrawn choice. Revalidate stale selections using `src/server/memory/recall.ts#assertEvidence`.
- Race duplicate requests, workers and versioned forget. Retry the same source through `src/server/memory/records.ts#rememberFrom`. A source tombstone must prevent recreation, a mismatched source must fail, and the context compiler must omit a forgotten value even though the original transcript still exists.
- Use the Bots API for private rooms, a sibling, a group and a membership revision. Test workspace revocation independently. A changed audience must invalidate selected evidence before publication.

Clerk is a fictional authenticated identity. Inngest dispatch is intercepted. No inference or embedding credentials are configured. The tests fail on intercepted model, embedding, connector, channel or fetch calls. They do not test live authorization, language model behavior, remote memory deletion, production latency or external billing. The temporal and abstention slices draw on [LongMemEval](https://arxiv.org/abs/2410.10813). These are original scenarios and scores are not comparable with that benchmark.

## Known limitation and interpretation

The first expanded run passed 16 of 17 scenarios. The missing capability was a model-free answer to “Toh kya final hua?” after a same-turn retraction. In `src/server/agent/runtime.ts`, an exact subject takes the deterministic `cite` path. A topic-free follow-up goes to `generate`, which returns “AI is unavailable” before compiling context when no model is configured. Keep that limitation visible in the results. The final test records this degraded response, invokes the real `contextFor` separately using the persisted incoming message ID, and requires the selected context to contain both replacements and exclude the withdrawn value. It also requires a successful exact-subject chat answer in the original thread and abstention elsewhere. Passing the offline contract does not resolve the missing conversational answer.

Two intentional negative checks trigger Prisma record-not-found logging when the command mismatches its source and after removal of workspace membership. Both must reject. The tests exercise a nonempty attachment and ordinary user-scoped note commands. They do not assess downstream consumers of free-form transcript content, working-hours preferences, linked-channel history or all sensitive-data formats.

## Local result

The final isolated run passed 17/17 offline contract tests in 38.08 seconds. The 41 timed turns measured 123.1 ms p50 and 1,499.6 ms p95. This is a mixed sample on a shared host with a local worker and simulated identity. The concurrent duplicate case was checked separately. All ten non-save cases had zero source and memory rows. No instrumented external call, new task, pending action or effect receipt was observed. One conversational answer remained unavailable without a model as described above.
