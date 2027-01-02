# Owner test on the existing Production target

This is a time-limited personal test on the existing Jacksparrow project. It uses Next.js source and the existing Production Clerk and Neon settings. It does not enable the public release described in release-gate.md. No Preview keys, new project, CLI upload or prebuilt deployment is needed.

## Before a main merge

1. Compare the reviewed code and the proposed merge tree. Check the GitHub connection to Mayank-saraswal/jacksparrow, root directory, production branch main, Next preset, Node 24, existing Bun lockfile, system environment exposure and absence of install, ignore, build and output overrides. Keep Vercel Authentication on **all deployments including custom domains**, with no public exception or automation bypass. Verify deployment protection independently. Restrict who may edit main and deployment settings. The code cannot attest provider dashboards.
2. Confirm Inngest remains archived and old work drained. Check Vercel marketplace automatic sync, Git hooks and other publication integrations before merging. Disable or exclude this test from automatic sync under separate operator control. If uncertain, hold. The artifact has no Inngest endpoint, webhook handlers, external connector callbacks, scheduled routes or action runtime. Existing inactive credentials can stay configured. No readiness, paid tariff or provider approval is implied.
3. In Clerk **Production**, verify the reviewed Hedwigs instance and issuer. Restrict signups first, disable public registration, then provision only the verified owner through a secure administrative flow. Require a working direct sign-in method without social redirects, sign-up transfers or hosted-account callbacks. Do not share a password, token or key. The application shows only sign-in. Clerk restrictions must also prevent out-of-app signups. No first visitor, email match, organization, link or arbitrary account field grants access.
4. Calculate the owner hash locally over the exact UTF-8 issuer, one newline and the pre-created Clerk subject. Run the following in a private shell, entering the subject only at the hidden prompt.

```sh
python3 -c 'import hashlib,getpass,re; u=getpass.getpass("Owner Clerk subject "); assert re.fullmatch("user_[a-zA-Z0-9]{5,80}",u); print(hashlib.sha256(("https://clerk.hedwigs.site\n"+u).encode()).hexdigest())'
node scripts/owner-source.mjs
```

Use both outputs only for this operator-controlled environment. The second digest covers the project workflows, dependency patches, executable sources, public assets, schema, migration manifest, scripts, build settings and lockfile. Compare against a clean merge candidate on Linux. Recalculate and explicitly approve a new digest for a changed build input. An unrelated documentation-only merge may build without changing the digest. The actual main Git SHA is baked into the artifact, checked at request time and displayed in chat. Use an additional exact HEDWIGS_RELEASE_SHA pin for the first authorized deployment. It overrides rolling main eligibility and must equal the actual Git merge SHA if set.

## One-time database procedure

Use a dedicated trusted operator process outside CI, Vercel, deployment hooks and Railway. Preserve the platform guard variables. Do not download the project environment. Bind only the exact approved Production DIRECT_URL and DATABASE_URL from a secure operator secret store to that process. Never use a connection URI as a command argument. If no such operator binding exists, stop. Verify project weathered-glitter-27790217, branch br-blue-forest-bscnn9u7, the authoritative read-write compute, PG 17, database hedwigs, role hedwigs_owner, empty public schema, vector, no other writers, and working pooled endpoint. Compute metadata alone cannot establish pool connectivity.

Use an exact clean checkout with the reviewed dependencies already installed. Set HEDWIGS_BOOTSTRAP_SHA to its full Git SHA, HEDWIGS_BOOTSTRAP_BRANCH to that production branch ID, HEDWIGS_NEON_DIRECT_HOST to the verified direct endpoint host without credentials, and HEDWIGS_TEST_OWNER_SHA256 to the digest above, only in the operator process.

```sh
sha256sum -c docs/fresh-neon.sha256
node scripts/bootstrap-neon.mjs
node scripts/owner-room.mjs enroll
```

The bootstrap checks both TLS connections before DDL using a transaction lock visible through the pool. The hosted endpoint and role are pinned. Only the exact two verified PG17 cloud_admin default ACL dependencies are expected. No ACLs are removed. The reviewed baseline is followed by real Prisma migrate resolve for the first 20 historical equivalents and migrate deploy for the other 29. Independently verify all 49 completed checksums against the manifest. If baseline commit, Prisma or verification fails, quarantine the branch, preserve diagnostics and inspect the actual ledger before authorizing any further operation. Do not rerun a partial bootstrap or insert a synthetic ledger. Enrollment creates only the reserved owner-test namespace and a new private conversation. It cannot overwrite or reopen a room. No schema delta is needed beyond the pinned migrations.

## Production stage controls

Keep existing credentials where they are. Set the following non-provider controls only after verifying the preceding steps. Set the stage last. Leave HEDWIGS_PRODUCTION_READY and HEDWIGS_PUBLIC_ONLY absent or 0. Keep compaction off and held event flags at 0. Never use SKIP_ENV_VALIDATION. Do not put bootstrap controls or operator scripts into a Vercel build step.

| Production-only control    | Required value                                                     |
| -------------------------- | ------------------------------------------------------------------ |
| HEDWIGS_TEST_OWNER_SHA256  | Owner digest                                                       |
| HEDWIGS_TEST_SOURCE_SHA256 | Independently approved build-input digest                          |
| HEDWIGS_TEST_UNTIL         | UTC ISO instant with milliseconds and Z, less than seven days away |
| HEDWIGS_DRAIN              | 1                                                                  |
| HEDWIGS_TEST_GUARDS        | sso-all+restricted+sync-off, operator acknowledgment only          |
| HEDWIGS_RELEASE_STAGE      | owner-test                                                         |

The Git trigger allows main via vercel.json. The ignored build step skips an unapproved target, missing tools or changed digest. Next rechecks the policy and compiles only JSX Pages Router entries. The ordinary TS App Router and middleware remain in the regular build only. The postbuild guard checks the manifest and forbidden surfaces. An existing deployment does not pick up changes to environment variables. If the merge occurred before the controls were set, request a source deployment from that exact reviewed main commit under the same gates. Never use a deployment bypass or a force flag to defeat the check.

## Offline rehearsal

From a clean Linux checkout with the locked dependencies, Node 24, PostgreSQL 17 and pgvector, Chromium and OpenSSL, provide OFFLINE_PROJECT_ID, OFFLINE_DIRECT_HOST and OFFLINE_INSTANCE using the three non-secret control-plane identifiers for Vercel, Neon and Clerk. Do not supply any real URLs or keys. Run `bash tests/owner-local.sh "$(git rev-parse HEAD)"`. It builds the exact checkout with canaries, starts a disposable database, simulates the stock ACL pair and negative cases, and uses loopback TLS for the browser and database. The Clerk script, token signing keys and status responses are synthetic. Only the non-secret logs and fictional screenshots may leave the isolated output directory.

## Hosted test and stop

Verify the actual deployed SHA, build log, route list and no integration sync. Before routing the canonical host, check that anonymous requests to generated URLs face Vercel Authentication and the app denies noncanonical hosts even with Vercel authorization. If automatic domain assignment is disabled, the generated host cannot serve as a Clerk login test. Have the operator separately approve assignment of the protected test artifact to the existing canonical host only after confirming all-domain protection. Verify anonymous denial again on www.hedwigs.site, the apex and any alias. If protection or routing cannot be established, keep the test unassigned. Never weaken protection to make sign-in work.

Sign in at exactly https://www.hedwigs.site/ with the protected owner. Confirm displayed revision, wrong-user denial, fictional reminder clarification, reload, second-device conflict, erase, session revoke and denied worker paths. Chat uses the real Postgres transcript and deterministic time and routine parsers. Email is a labeled example. No models, recording, dictation, connectors, approvals, tools, scheduled actions, Bots, MCP, external sends, worker publications or browser control are available. Use only fictional text. Input filters cannot identify all sensitive information. The room holds at most 32 turns at once and 100 revisions total. Expiry denies access but does not erase data. Explicit chat erase removes rows while retaining the revision fence. Backups can persist.

For immediate stop, block access in Vercel, revoke Clerk sessions and run `node scripts/owner-room.mjs hold` with the same trusted target and owner bindings. The room lock fences subsequent reads and writes. Verify signed access denial and no new writes. Keep workers archived. Disable future trigger eligibility by withdrawing the test-stage acknowledgment. Never rely on a project env edit alone to invalidate an existing artifact. Do not roll back to an unprotected release, drop the database, automatically restore historical accounts, or treat a Vercel rollback as a database or identity rollback.
