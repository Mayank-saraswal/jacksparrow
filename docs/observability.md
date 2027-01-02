# Observability

Server diagnostics use fixed categories. Per-process provider metrics stay in
memory. External error reporting and paging remain opt-in.

| Concern | Source | Configuration |
| --- | --- | --- |
| Provider counters | `src/server/observability/provider-attempts.ts` | Local only |
| Error reports | `src/server/observability/sentry.ts` | `SENTRY_DSN` |
| On-call alerts | `src/server/observability/pagerduty.ts` | `PAGERDUTY_ROUTING_KEY` |
| Structured diagnostics | `src/server/logger.ts` | Always on |

## Provider attempts v1

`scale/capacity.ts` records a database admission refusal or the first local
completion callback per reservation. The monotonic clock starts immediately
before the admission query. Duration includes admission, preflight checks
and the callback interval, which may include SDK or tool time. It excludes
the settlement query. Earlier refusals, lost callbacks and process failures
can leave gaps. Even an `ok` callback can precede failed settlement, a stale
lease, an invalid receipt or a later task failure. Only durable ledgers
and task state determine outcome, billing, permissions and recovery.

An operator inside the server process can inspect `providerAttempts.snapshot()`
or poll `providerAttempts.flush(sink)` from outside request scopes. There is no
route, background task, default transport or new external destination. Keep
these process-wide counters away from tenant views. Authenticated owner
diagnostics continue through `scale/metrics.ts`.

* The application passes fixed operation and outcome categories, elapsed
  milliseconds, normalized token counters and an optional estimate. The
  collector independently accepts seven operations and thirteen outcomes,
  at most 91 series. Neither provider names nor model identifiers are labels.
  There is no raw event buffer.
* `latencyUpperMs` gives inclusive upper bounds for non-cumulative buckets.
  Each row has a final overflow bucket. Summing its buckets yields `attempts`.
  Each token field and USD micro estimate has its own `samples` denominator.
  `knownSum` covers only those samples and stays null with no measurements.
  Cache and reasoning subtotals overlap other counters. The observer never
  assigns a billed amount.
* One batch accepts 16,384 observations. Flush returns immediately, detaches
  that batch and schedules the supplied JSON consumer once. A stalled sink
  occupies its single slot. Further flushes return false while collection
  continues up to one additional batch. Process-lifetime `dropped` counts
  record invalid samples, overfill and failed batch sizes. There is no retry.
  Without an operator poll, the first full window remains available and
  later samples count as overfill. A restart discards all windows.

## Sentry and PagerDuty

An isolated Sentry Node client sends only fixed job, webhook and severity
categories when `SENTRY_DSN` is configured. The application discards the
underlying exception. A fully prepared event avoids global hooks, request
enrichment, traces, breadcrumbs and attachments. The SDK adds protocol
metadata and send time. Its transport buffer holds at most 16 entries.
This deliberately sacrifices raw stack traces and per-user lookup.

Only the `onFailure` handlers for `backfill-integration`,
`corsair-webhook-received` and `fireflies-transcript-ready` can send one of
three fixed retry-exhaustion summaries to the existing PagerDuty endpoint.
Transport authentication stays in the request envelope. A bad webhook by
itself does not page. A Sentry alert routing rule for the same job might
duplicate the existing direct alert. Keep pipeline tags limited to the
known `fn` names and the fixed `corsair-webhook.process` scope.

## Structured diagnostics

`logger.{debug,info,warn,error}` emits one JSON line for a recognized diagnostic.

```json
{ "level": "warn", "msg": "mem0.search failed", "statusClass": "4xx", "ts": "…" }
```

Only a coarse HTTP status class can be added to a fixed diagnostic.
Unlisted messages and additional fields are discarded.

## Verification

Run `node node_modules/vitest/vitest.mjs run src/server/observability src/server/scale/usage.test.ts`.
Scoped tests use synthetic identities, mocked SQL, the actual capacity adapter
and Sentry envelope encoder, and no external transport. This checks the
specified diagnostics. Third-party framework logging, database diagnostics,
connector records and durable product audit are separately governed.
