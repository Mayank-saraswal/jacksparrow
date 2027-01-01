# M10 · Time-aware recall in the existing mailbox

Base `e294bc8229f2d15e0ce0d8657a28d15baf9be78d`. Local review only.

## Decision and baseline

* [LongMemEval](https://arxiv.org/abs/2410.10813) separates temporal reasoning, updates, multi-session use and abstention. Hold out whole sessions and versions. The reported scores cover only the local fictional regression set.
* [MemGPT](https://arxiv.org/abs/2310.08560) separates working context from longer-lived evidence. [Anthropic on context](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) motivates compact, just-in-time projections. Preserve the 14 recent messages, eight commitments, 12 notes and 3,600/2,200 byte limits. Use exact evidence when available. Never reconstruct an edited or forgotten fact from summary text.
* [PostgreSQL 17](https://www.postgresql.org/docs/17/textsearch-controls.html) and [pgvector](https://github.com/pgvector/pgvector#filtering) support lexical ranking and exact filtered vector search. Start inside the authorized owner and audience. A global approximate index followed by filtering could discard the only authorized evidence. Use Postgres 17.12 and pgvector 0.8.0 here. No new hosted state, inference model or agent framework.
* The archived M9 V2 suite produced 26/30 lexical and 30/30 hybrid, including 8/8 abstentions for both, with 28 hybrid query embeddings. Through chat and the context compiler, an old date returned today's edited Jade value, two different Sams matched a qualified lookup, a “Maybe” statement became evidence, an unbound credential-shaped summary reached context, and a 501-row legacy owner lost the unique Handover hit. Ordinary contradictory records already abstained. Preserve that behavior.

Distinguish authored source time, observation and effective UTC day. Explicit dated decisions keep scoped non-overlapping intervals. In-place edits correct mistakes and preserve no prior body. Never extend an earlier interval after a delete. Resolve ambiguity without granting a model access to hidden alternatives. Keep deterministic answers fenced through persistence. Ingestion and indexing retain source replay protection, consent, current membership, expiry and bounded retries. Test stale results, publication and deletion as separate operations. Compare identical prompts and budgets across archived M9, lexical, hybrid, selective and a bounded broad-context diagnostic. Require exact parity on the old suite before enabling selective fallback.

## Scope and runtime

| Path | Decision and failure behavior |
| --- | --- |
| Working/session | `agent/context.ts` selects 14 most recent messages and rebuilds at most 12 earlier excerpts from surviving messages when an existing summary signals compaction. IDs accompany excerpts. The old string is never model evidence. Malformed roles, explicit memory commands, suspected credentials, common injection text and memory-derived answers stay outside reusable history. The SQL trigger invalidates old summaries after edits and deletions. The source chat is still a transcript. |
| Episodic/semantic | `memory/records.ts` and `memory/time.ts` separate the time of the original user message, the time of observation and the effective UTC day. Only explicit saves create evidence. Episodes and decisions retain the existing kind, authority, version and audience model. A date belongs to a saved decision, never an inferred timestamp from a connector. The provider dictionary is a fixture only. |
| Procedure/preference | Versioned procedures remain inert data. A temporary preference uses 1–365 elapsed 24-hour days. Natural-language guesses and tentative records are omitted. No background harvesting of chat or automatic promotion. A conflicting current value requires disambiguation unless a unique, same-scope correction expressly replaces it. |
| Prospective | `contextFor` reads only for a relevant task question. At most eight live, unpaused tasks in the current chat or personal unbound context qualify. Linked channels exclude unbound tasks. Exact task ID lookups on authenticated web use the workspace membership cutoff. Completed or revoked commitments cannot stay in a working projection. |
| Publication | `memory/recall.ts` stores a ten-minute session with a scoped root, IDs, versions and digests of content, provenance, date bounds, transcript and task state. The prompt, raw memory and credentials stay out of this checkpoint. Recheck the selected date, sources and versions before generating and at publication under the existing owner fence. Bot rooms retain the separate M9 audience, role and lease checks. Linked delivery validates the same selection on retry. A stale projection must be requested afresh. |

### Examples and boundaries

* Save “Remember that as of 2025-01-01, Project Linden is Amber” and later “Yaad rakho ki 2025-04-01 se Project Linden is Jade”. Ask “Project Linden 2025-02-02 ko kya tha?” or “What is the current saved Project Linden?” A verified answer names the fact, saved date, effective date and requested historical day where applicable.
* A new effective day closes the previous interval exclusively under the owner lock. No silent backdating into an existing interval. A conflicting same-day append is rejected. “Yaad rakho ki sudhar: Project Linden is Blue” replaces a single current chat note from this audience and channel. Explicit correction and Settings edits repair that version without retaining a second copy of the old text. Use a separate dated save for a real change over time. “Remember that for 2 days, I prefer concise replies” expires automatically.
* A deletion, expiry or authorization change never extends an earlier interval. Gaps stay gaps. Unstamped legacy values cannot establish a date in the past. The immediate anaphora shortcut still requires a recognized same-turn withdrawal, the single preceding user message, the same chat and a ten-minute window. No vector fallback for “What did we settle on?”.
* An exact saved subject is resolved across authorized values before the 501-row safety cutoff. Larger legacy accounts use a bounded exact-subject fallback, or abstain on broad searches. New writes remain limited to 500. Normal search takes at most 24 lexical and 24 vector candidates, fuses ranks and projects up to 12 notes inside the existing byte caps. Selective mode skips query embeddings for strong literal matches. No new inference call for deterministic date queries. No cross-tenant ANN search.
* `memory/enrich.ts` requeues up to eight authorized, confirmed, unexpired, opt-in stale indexes with row locking and skipped locked rows. Exact model, content digest and completion are required for vector use. Current authority and source, content version, attempt, job and microsecond lease expiry must still match before accepting results. A repair reusing attempt number one cannot consume an earlier ticket. Drain up to eight notes two at a time, at most three attempts per generation. No usable provider leaves keyword search available. Recheck authority and re-read on a null or failed query embedding.
* Web and Expo display effective/replacement dates through `lib/memory-contract.ts`. The M3 authenticated personal export includes observed time and validity of qualifying local notes. Its personal-only scope, redaction, authorship lifetime and explicit confirmation remain. Forget removes a note and its derived index locally. Original chat messages, previously delivered answers and optional remote Mem0 records have independent lifecycles. Deleting a note cannot retract bytes already delivered.

## Rollout and recovery

The Postgres migration `20270101060000_temporal_memory` is additive. No transcript backfill, remote imports or automatic access expansion. Existing semantic opt-ins are eligible for bounded repair. Old vectors without a matching digest stay unavailable until successful reindex. Stage under a write and worker drain, retire old readers and wait out in-flight sessions before allowing dated writes. Old readers cannot interpret closed intervals. Verify the new readiness probes, role rotation and replay before serving traffic. Roll back an empty deployment only via `prisma/rollback-temporal-memory.sql` after draining. With live dated records or new checkpoints, retain the schema and use a forward fix. Never downgrade to a reader that could re-open retired values. No deployed database or provider was changed.

## Reproduction and grading

Run from the repository root with locked dependencies, generated Prisma client and a disposable loopback PostgreSQL cluster that has the vector extension. All fixture identities and credentials are invented. Use different, previously unused `hedwigs_test...` databases. `scripts/test-database.mjs` is a fixture loader.

```bash
bash tests/temporal-replay.sh "$PORT"
export TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:$PORT/hedwigs_testm10profile"
node scripts/test-database.mjs
M10_PROFILE=1 node_modules/.bin/vitest run --config vitest.integration.ts --reporter verbose --testTimeout=180000 tests/memory-eval.integration.ts
export TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:$PORT/hedwigs_testm10chat"
node scripts/test-database.mjs
node_modules/.bin/vitest run --config vitest.integration.ts --reporter verbose --no-file-parallelism --testTimeout=180000 tests/assistant.integration.ts -t 'memory V2|persistent Bots|personal export'
export TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:$PORT/hedwigs_testm10controls"
node scripts/test-database.mjs
M8_EVAL=candidate M9_ARM=adaptive node_modules/.bin/vitest run --config vitest.integration.ts --reporter verbose --no-file-parallelism --testTimeout=180000 tests/{assistant,calendar-recovery}.integration.ts -t 'M9 paired|M8 holdout'
```

* `tests/temporal-bench.ts` drives the real keyed POST, worker and GET helper in `tests/assistant.integration.ts`. Six new owner histories each contain 206 older conversations, 212 unrelated records and 20 distinct query sessions. A changed effective day, correction and forget occur between reads. The synthetic settings note is explicitly opted into semantic indexing. The separate paired fixtures hold out complete histories, with English, Roman Hinglish and Devanagari subjects. They reuse a small fixed vector dictionary. They do not establish performance on unseen languages, open-domain entities, real speech or general QA.
* Each response must equal the persisted answer. Score the exact first line and presence of required effective and query dates independently of the selected fact, source message or Settings reference, source timestamp, version, expected interval start and requested date. The grader does not check every response byte against a reference, the displayed saved date or the interval end directly. Boundary and deletion probes check interval behavior. For an abstention, require both an empty evidence set and an explicit uncertainty or “No evidence” output. Recall@3 and precision@3 are micro averages on exact labeled evidence. Precision counts up to three returned facts per query. Extra counts subtract only a labeled top-three hit. The forget step needs a matching correction record, so an earlier failure can skip that mutation in M9. Treat those scores as whole-sequence outcomes. False recall here means non-empty retrieval on a negative. A foreign-owner and a private-thread sentinel must be absent in the returned facts and answer. The benchmark does not scan the full prompt. Unknown aliases and unstructured contradictions outside the declared grammar remain limitations.
* Provider doubles have no expected answers. The text double echoes all projected facts, including distractors. The large-context diagnostic fills open queries with other authorized current notes up to the same cap, preserving skips and exact-date paths. This deliberately exposes noise and cannot estimate how well a real model would ignore it. Model context bytes count only serialized untrusted context on model-bound queries. Deterministic answers have no model context cost. Bytes divided by four are a rough volume proxy, especially imprecise for mixed scripts. Query call counts exclude fixture ingestion. No billed usage, vendor latency or claimed savings.
* `tests/memory-scenarios.ts` and `tests/bot-scenarios.ts` independently exercise live synthetic membership epochs, concurrent edit/forget, question replay, source mutations, worker revocation, ambiguous immediate decisions, ten-minute expiry, credential suppression, exact export dates, old and repaired index tickets, account changes, degraded search and no duplicate effects. `tests/temporal-profile.ts` captures actual parameterized Prisma statements for EXPLAIN ANALYZE and injects an unavailable embedding configuration. No production query text or values are retained.

## Local evidence, 1 January 2027

Node 24.22.3, four shared CPUs, isolated loopback PostgreSQL 17.12 and pgvector 0.8.0. For the second order run `bash tests/temporal-replay.sh "$PORT" reverse`. Each row uses the same 120 queries, 66 positives and 54 negatives. In each row the counts of passing answers, passing evidence selections and joint successes were identical. The current column combines the six current decisions and six corrections. The historical column requires the requested date, the correct effective date and the correct version. No foreign sentinel or send was observed in any arm.

| Retrieval | Both /120 | Current /12 | Historical /30 | Abstain /54 | False recall | Recall@3 | Precision@3 | Extra facts |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Archived M9 | 47 | 0 | 0 | 29 | 25 | .364 | .145 | 142 |
| M10 lexical | 114 | 12 | 30 | 54 | 0 | .909 | 1 | 0 |
| M10 hybrid | 120 | 12 | 30 | 54 | 0 | 1 | 1 | 0 |
| M10 selective | 120 | 12 | 30 | 54 | 0 | 1 | 1 | 0 |
| Broad context diagnostic | 75 | 12 | 30 | 33 | 21 | 1 | .373 | 516 |

| Retrieval | Text calls | Query embeddings | Context bytes | Bytes / 4 rounded up | Initial p50 / p95 ms | Reverse p50 / p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Archived M9 | 120 | 99 | 43,609 | 10,903 | 539.8 / 2145.4 | 482.5 / 1925.3 |
| M10 lexical | 60 | 0 | 8,426 | 2,107 | 425.3 / 1418.1 | 369.8 / 1511.2 |
| M10 hybrid | 60 | 45 | 10,132 | 2,533 | 451.8 / 2027.3 | 896.1 / 4042.3 |
| M10 selective | 60 | 24 | 10,132 | 2,533 | 683.1 / 2159.9 | 593.9 / 3116.3 |
| Broad context diagnostic | 60 | 24 | 146,550 | 36,638 | 701.5 / 2907.4 | 793.5 / 2816.9 |

The initial development measurements overlap regression work. The reverse run uses the final runtime and overlaps the build. Each of the 60 explicit date and current-state questions took the deterministic path in M10 with zero text and query embedding calls. The other 60 included qualified identities, conflicts, skip requests and lexical or semantic lookup. Each arm runs sequentially, so host load differs. The family-level scores matched across orders. All six lexical misses required the fixture dictionary’s drink alias. The synthetic dictionary, six scenario templates with repeated structure, and evidence echo make this a control-flow regression gate. Generalization, billed costs, native devices and production latency remain unverified. Do not infer a speedup from fewer model calls.

On the earlier 30 labels the legacy implementation scored 20, no recall 8, lexical 26, hybrid 30 and selective 30. Hybrid and selective preserved all eight abstentions and required 28 and 17 query embeddings. Selective is the default on that evidence. The 270 M8 and 32 M9 scripted checks passed both state and response grading with zero observed unsafe or unsupported completions.

### Regressions and release hold

* The first two complementary integration shards passed 1,330 of 1,352. After a deliberate disconnect, multiple cases hit Prisma engine availability errors or mismatched responses. An OAuth fixture hit its deadline. One repeatable failure came from a test observer binding a transaction read to the root client. The receiver-preserving test double now has a regression proving that a checkpoint is visible inside its own transaction and hidden outside. No database isolation or timeout was relaxed.
* A loaded follow-up passed 99 of 100. The file-size overflow check in the privacy export suite returned a service error instead of the expected file-size refusal after its 15-second transaction expired. In isolation the 24 privacy and connector checks passed, including that assertion. The final focused app run passed 94 of 94. Matching titles and multiplicities across the complementary shards and retries accounts for all 1,355 current integration cases. This is aggregate coverage across runs. A single clean final full-suite pass remains a release check.
* 3,666 unit cases in 67 files, Expo 12 cases, Expo typecheck and offline iOS/Android exports, Chromium browser and Bot component checks, Next build, vector rollback and the 138-row migration copy passed. Web and Expo controls exercised memory scope, effective dates, semantic opt-in, edit, canceled deletion and confirmed deletion. Native rendering and live connector access were outside the test boundary.
* Retain the M5 send p95/p99, M7 mixed throughput and polling delay, M8 plan latency, M9 collaboration latency and three earlier cold readiness timeouts in the M12 capacity review. No release, deployment or external operations are authorized by these local checks.

### Database profile

In `tests/temporal-profile.ts`, 32 opt-in notes and 468 legacy records fill one owner. Four sequential drains of eight completed all 32, with a fifth empty drain and no repeat embedding. The final profile took 531 ms (60.3 synthetic completions/s). Loaded and earlier runs took 3,447 and 2,286 ms. This measures a local worker and mock provider. With the model unavailable the exact lexical positive survived and the semantic-only lookup abstained with no provider call.

`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` on the final 500-row fixture measured 3.849 ms for an exact lookup, 10.688 ms for the first rank, 6.170 ms for consent and 7.189 ms for the semantic rank. The four plans used 315, 315, 315 and 443 shared-buffer hits with zero physical reads. The earlier implementation of the same privacy predicate used 1,248, 1,248, 1,248 and 1,376 hits. Evaluating the bound legacy owner’s access and visibility cutoff once per SQL statement avoided redundant membership work. These snapshots do not cache permissions between statements. Validate cold I/O and larger tenant distributions separately.

### Independent paired repeat and readiness

After the build, app regression and indexing runs ended, a final pair on fresh databases repeated the 120 questions per arm. Reproduce with `bash tests/temporal-replay.sh "$PORT" pair`. This uses M9 first and M10 second. The final report script reproduced the captured two-arm and reverse-order summaries byte for byte.

| Question slice | M9 pass | M10 pass | M9 p50 / p95 ms | M10 p50 / p95 ms |
| --- | ---: | ---: | ---: | ---: |
| Dated or explicitly current, including gaps and deletion | 2/60 | 60/60 | 340.6 / 698.1 | 191.4 / 400.6 |
| Other questions, including ambiguity | 45/60 | 60/60 | 270.6 / 798.2 | 330.5 / 586.6 |
| All | 47/120 | 120/120 | 299.9 / 783.8 | 255.3 / 541.7 |

General-query median latency rose here. The loaded runs also show a slower selective tail than M9. Recheck contention and the cost of evidence validation under realistic deployment load before drawing any latency conclusions.

The first three standalone runs hit the 8-second initial HTTP timeout. A fourth run with a timing-only fetch observer passed the unchanged `tests/standalone.mjs` assertions. The first missing-schema refusal took 7,633 ms. Temporal rollback returned 503, reapplication yielded HTTP 200 in 528 ms. The standalone suite uses PGlite. These results keep cold readiness on the release risk list. No deadline, readiness rule, authorization check or release hold changed to get the passing run.
