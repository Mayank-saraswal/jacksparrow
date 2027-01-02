# Rehearsing readiness without a hosted change

The release under review is the separate tree at `34520355eec2d50ca7963237ad3a58249802caa7`. No experimental feature is bundled in that review. The tests here do not set flags, access a provider or open a port outside loopback.

## Cold readiness

On Linux, run `python3 ../hed-evaluation/tests/diagnose-startup.py` from the clean, already built review tree. Use only a disposable initialized loopback `TEST_DATABASE_URL` matching the guard. The diagnostic runs the same standalone probe with failure category counters in a temporary copy. It returns nonzero for any failed trial. A ten-refusal limit with 300 ms sleep is an attempt limit. Scheduling means its wall-clock duration can exceed three seconds. The separate HTTP deadline remains eight seconds per fetch. No retries, assertions or timeouts were relaxed.

The original result was 9/10 under load. That one missed connection was followed by six successful health responses. In the controlled reproduction, one CPU was used for the launcher, server and local competitors. The host remained shared. Each row below includes five different server launches, one initial request per launch followed where possible by six parallel warm probes. Zero competitors means no local stress loops in that row. Concurrent jobs elsewhere on the shared host were possible.

| Loopback | Competing CPU loops | Passed | Ten refusals followed by a refused warm request | First fetch timed out | Verified warm HTTP 200 |
| --- | ---: | ---: | ---: | ---: | ---: |
| localhost | 0 | 4 | 0 | 1 | 24 |
| localhost | 3 | 0 | 5 | 0 | 0 |
| 127.0.0.1 | 3 | 1 | 4 | 0 | 6 |
| 127.0.0.1 | 0 | 5 | 0 | 0 | 30 |

This was a failed readiness gate. A separate run of the original uninstrumented probes also passed 9/10 with no injected competitors and 1/10 under injected contention. Nine instrumented failures never reached a listening server within the probe. The other lost an initial HTTP request after eight refusals. The Next readiness message arrived 6,914 ms after launch on that trial. A timed-out fetch alone does not localize latency to the application or database. No received health response was a 503. Successful warm responses cannot repair a missed cold probe. Avoid simultaneous builds and startup checks on a saturated runner. Re-test cold readiness with representative resource limits and endpoint instrumentation before claiming capacity or promoting any candidate. Neither host spelling is a demonstrated fix.

## Two-host protection contract

Run `node --test tests/protected-artifact.mjs`. The script accepts only injected observations from a trusted operator. The synthetic fixtures never contact Vercel. Every request must be correlated with independent deployment metadata for its URL and immutable SHA. Verify the generated alias and unique deployment URL separately. An unexplained challenge, redirect, network error, stale alias or mismatched revision fails closed. The first pass requires anonymous denial at the platform. The second requires operator access yielding the exact health response with revision, maintenance and no cache. Keep any future access secret outside the application, test output and process logs.

These hosts cannot establish production Clerk sign-in. A controlled same-root domain or an explicitly managed canonical cutover needs its own guard. Reconfirm fresh private keys, signing, bootstrap, rollback capability and actual auth there. Leave Inngest archived pending actual authentication and a direct signed canonical endpoint with the reviewed manifest and no stale runs. Review-branch Git rules are not proof of hosted protection. Generic previews previously inherited sensitive values. No remote publication is safe on the strength of these checks alone.
