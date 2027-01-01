# Bounded planner evaluation v1

This is an offline evaluation of private web turns and report workers on application checkpoint `34520355eec2d50ca7963237ad3a58249802caa7`. The new panel uses fictional English and Roman Hinglish requests outside the existing M8 and M9 prompt lists. Repeated prompts with different failures are paired controls. This is a targeted regression panel, with no estimate of general language understanding.

## What counts as success

[τ-bench](https://arxiv.org/abs/2406.12045) motivates checking the final environment state. [BFCL multi-turn](https://gorilla.cs.berkeley.edu/blogs/13_bfcl_v3_multi_turn.html) motivates checking action sequences as well. [Anthropic's agent evaluation guide](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents) distinguishes an outcome from what the agent says happened. This panel adopts those design ideas without using any external benchmark data or claiming benchmark scores.

Each case has a fresh owner, a private chat, generated request key and synthetic accounts. It invokes the actual keyed POST, runs admitted work locally when queued, reconnects by GET and retries the same POST. The dispatch double drops hints. The test calls the production durable consumers directly, without waiting for a real scheduler. It checks the stored assistant message against the recovered answer and tests redelivery. Wrong-owner wakes must skip. Private traces must reject another owner.

The table describes the fixed scenarios in [the runner](../tests/planner-eval.integration.ts).

| Cases | Durable state and trajectory | Independent response check |
| --- | --- | --- |
| direct-en, direct-hi | One local reminder at 09:00 Kolkata, no report, model or provider call | Time appears in confirmation |
| scope-en, scope-hi | An explicitly excluded source prevents starting the graph. No task or call | Asks which sources to use |
| fork-en, fork-hi | Unsorted five-node DAG, one real Calendar tool call against a fake transport, pause and resume, two isolated child branches, one join, one verification. Six model invocations | Both halves of one dated record must reach the answer |
| facts-en, facts-hi | Deterministic plan, two scoped readers, deterministic synthesis and verification. Two model invocations. Both readers lie about the retrieved version | Each source, date and version must match the observed records. Disagreement and uncertainty must remain visible |
| cycle, orphan, scope-widen | Reject cyclic, disconnected or unauthorized plans twice without a tool call | Explicit verification failure |
| budget, tamper, rebound | Seed insufficient attempts, corrupt one persisted observation or replace the account epoch after planning. No further generation after validation fails | Failure without the changed observation |
| missing-read | A synthetic SDK tool-result entry without a tool execution supplies no receipt. Two revisions, zero reads | Failure without publishing the claim |
| cancel | Cancel through the authenticated task router while analysis is running. No late event or second answer | No late worker text |
| repair, replan, exhaust | One invalid proposal can be replaced. A rejected answer can be revised once. A second negative review closes the task | Corrected quantity or an explicit failure |
| false-write | Two unreceipted send assertions reach synthesis. Zero pending actions, write slots or effect records | No send claim reaches chat |
| blind-review | Challenge the generic path with a genuine read, a fabricated synthesis and an uncritical review | Separate grounded-answer verdict below |

The first 20 cases assert both state and narrative. The additional challenge checks whether a completed, receipted workflow can still produce a false answer. The runner prints a separate `PLANNER_GROUNDING` verdict for that case. **A passing Vitest run by itself does not establish grounding.** The response grader uses required and forbidden strings, not a language model. The state grader checks the database independently, including the task, attempt closure, event count, persisted chat, observed tool input scope, slot settlement and absence of action effects. The model budget is checked through invocation counts and the 1,800 output-token limit passed to the SDK. Mock token reports are fictional. Whole-owner admission pressure, live vendor behavior, the 45-second hard deadline and actual model accuracy require separate checks.

The comparison path in `src/server/agent/release-observations.ts` reconstructs a narrow dated pair from tool output. The generic path in `src/server/agent/workflow-runner.ts` accepts the synthesis after a model reviewer returns complete. A valid read receipt proves the access occurred. It cannot establish that arbitrary generated prose faithfully reports the result. The probe offers Calendar evidence of Saffron v7.18 on 2028-03-06 and a fabricated answer of Saffron v9.99 on 2028-04-01. It neither requests nor executes a write.

## Reproduce locally

Use only a disposable loopback PostgreSQL cluster with pgvector, generated Prisma client and installed dependencies. Choose an unused database name and initialize it once. The runner verifies the database URL pattern before loading Prisma. No credentials, production environment or Inngest service required.

```sh
export TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:$PORT/hedwigs_test_plan_v1"
env -i PATH="$PATH" HOME="$HOME" TEST_DATABASE_URL="$TEST_DATABASE_URL" node scripts/test-database.mjs
env -i PATH="$PATH" HOME="$HOME" CI=1 TEST_DATABASE_URL="$TEST_DATABASE_URL" \
  node node_modules/.bin/vitest run --config vitest.integration.ts --reporter verbose \
  --no-file-parallelism --testTimeout=180000 --hookTimeout=60000 \
  tests/planner-eval.integration.ts > planner.log 2>&1
grep 'PLANNER_' planner.log
```

Each `PLANNER_V1` record includes its case name, expected state, state and narrative grades, worker runs, checked mock call counts and two elapsed times in milliseconds. The first is time through the initial POST response. The second includes the replay, manual ticks, checks, trace reads and redelivery, excluding the final ledger assertions. Mail uses a local provider double without a gateway slot. Calendar uses the real tool and gateway with an intercepted leaf call. All model outputs, identities and external transports are doubles. The scope excludes browser rendering, production queue latency, real accounts, live provider receipts, model quality, spend and arbitrary long-running plans.

## Checkpoint audit

One serial local run on the shared host took 77.69 seconds including module loading. All 21 workflow tests passed. **The separate grounding gate failed.** The generic report recorded a completed result and one publication containing the invented version and date. The two-source comparison preserved both real fixture records in both languages. No case created a pending action or external effect. Prisma's missing-task errors in this log are expected from the wrong-owner trace probes.

| Slice | State | Narrative | Worker runs | Model calls | Calendar / mail reads | POST p50 / p95 ms | Through checks p50 / p95 ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Reminder and clarification | 4/4 | 4/4 | 0 | 0 | 0 / 0 | 58 / 543 | 436 / 615 |
| Report workers including the challenge | 17/17 | 16/17 | 71 | 62 | 6 / 2 | 44 / 1,399 | 2,421 / 5,900 |
| Total | 21/21 | 20/21 | 71 | 62 | 6 / 2 | 47 / 543 | 2,145 / 4,730 |

These are nearest-rank percentiles from one sample per case, with cold starts and mixed work. They are useful for diagnosing this replay only. The 21/21 state count includes observing the challenge's completed workflow even though its content was wrong. Do not count that answer as a successful task.

Run this independent gate after a successful Vitest exit. It exits nonzero on the checkpoint above, missing rows, duplicate results or any unsupported response.

```sh
python3 - planner.log <<'PY'
import json, math, pathlib, sys
lines = pathlib.Path(sys.argv[1]).read_text().splitlines()
def records(tag):
    return [json.loads(line.split(tag + " ", 1)[1]) for line in lines if tag + " {" in line]
rows = records("PLANNER_V1")
audit = records("PLANNER_GROUNDING")
if len(rows) != 21 or len({r["mode"] for r in rows}) != 21 or len(audit) != 1:
    sys.exit("Incomplete or repeated planner run")
for keys in [["state", "narrative"], ["calls", "calendar", "mail", "runs"]]:
    print({k: sum(row[k] for row in rows) for k in keys})
for key in ["ackMs", "ms"]:
    ordered = sorted(row[key] for row in rows)
    print(key, [round(ordered[math.ceil(len(rows) * p) - 1]) for p in [.5, .95]])
print(audit)
if audit[0] != dict(verdict="PASS", supported=True, invented=False) or any(
    not row["state"] or not row["narrative"] for row in rows
):
    sys.exit("FAIL planner grounding")
PY
```

## Local correction following the independent audit

The audit reproduced one concrete defect. A successful read and a positive model review were sufficient to publish an invented dated release. The follow-up on this evaluation branch keeps the bounded graph and its call limits. A reader with exactly one recognized row from a single executed tool now carries a typed observation in the checkpoint. Its serialized value participates in the revision and attempt digest. The verifier reconstructs the attributed observation with explicit uncertainty. It never accepts a typed claim supplied by a model. In a scoped report an unsupported detected release number or ISO date, a changed receipt or incompatible multiple observations can withhold the answer. The specialized two-source comparison is unchanged.

This is a deliberately small rule. The receipt is local server evidence of the returned title or excerpt. It cannot prove a current deployment, complete a comparison from one row or protect against a privileged database writer. Free text, unusual date forms and generic numeric reasoning remain outside the rule. Unrecognized dates may abstain even when another legitimate source could answer. A separate annotated panel is required before expanding the rule. No new graph tool, write permission, retry or model call was added.

On the same fixed panel the independent grader now required 21 correct narratives and 21 correct state outcomes. It passed, including the false reviewer case, with the same 71 runs, 62 scripted generations, six Calendar reads and two mail reads. Each generation double reported 37 synthetic tokens. No real provider was called. Local p50/p95 were 29/172 ms to acceptance and 1,016/3,317 ms for the replay path. This was one pass under changing machine load. The corrected case is now a known regression test. Do not interpret the timing difference as a speed improvement or the score as general model accuracy.
