// Operator-side preparation. Never return a key, URL, header or provider body.
// The seal detects mixed environments and changes after a review. It does not
// authenticate the person who administers the deployment.
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const fields = [
  "VERCEL_GIT_COMMIT_REF",
  "VERCEL_GIT_COMMIT_SHA",
  "HEDWIGS_DRAIN",
  "HEDWIGS_PRODUCTION_READY",
  "HEDWIGS_CONTEXT_MODE",
  "HEDWIGS_SIGNED_EVENTS",
  "HEDWIGS_GMAIL_RECONCILE",
  "HEDWIGS_RELEASE_STAGE",
  "HEDWIGS_RELEASE_SHA",
  "HEDWIGS_CLERK_INSTANCE_ID",
  "HEDWIGS_NEON_DIRECT_HOST",
  "DATABASE_URL",
  "DIRECT_URL",
  "APP_URL",
  "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
  "CLERK_SECRET_KEY",
  "CLERK_WEBHOOK_SIGNING_SECRET",
  "CORSAIR_KEK",
  "INNGEST_EVENT_KEY",
  "INNGEST_SIGNING_KEY",
  "HEDWIGS_FAST_MODEL",
  "HEDWIGS_REASONING_MODEL",
  "LITELLM_API_KEY",
  "HEDWIGS_GATEWAY_CONTRACT",
];

/** @param {NodeJS.ProcessEnv} env */
export function binding(env) {
  return createHash("sha256")
    .update(JSON.stringify(fields.map((k) => [k, env[k] || null])))
    .digest("hex");
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @param {typeof fetch} request
 */
export async function reviewIdentity(env, request) {
  const fail = () => {
    throw Error("Fresh Clerk production identity unverified");
  };
  if (
    env.NODE_TLS_REJECT_UNAUTHORIZED ||
    !/^ins_[a-zA-Z0-9]+$/.test(env.HEDWIGS_CLERK_INSTANCE_ID ?? "") ||
    !/^sk_live_[a-zA-Z0-9_-]+$/.test(env.CLERK_SECRET_KEY ?? "") ||
    !/^[0-9a-f]{40}$/.test(env.HEDWIGS_RELEASE_SHA ?? "") ||
    !["verify", "active"].includes(env.HEDWIGS_RELEASE_STAGE ?? "")
  )
    fail();
  try {
    const reply = await request("https://api.clerk.com/v1/instance", {
      method: "GET",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: { Authorization: "Bearer " + (env.CLERK_SECRET_KEY ?? "") },
    });
    if (reply.status !== 200 || reply.redirected) fail();
    const instance = await reply.json();
    if (
      instance?.id !== env.HEDWIGS_CLERK_INSTANCE_ID ||
      instance.environment_type !== "production"
    )
      fail();
    return binding(env);
  } catch {
    return fail();
  }
}

// This command is separate from Next builds and bootstrap. It only runs
// with explicit operator action. Pipe its output directly into a secret store.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (
    process.argv.length !== 3 ||
    process.argv[2] !== "--check-current-instance" ||
    process.stdout.isTTY
  )
    throw Error("Explicit protected operator session required");
  process.stdout.write(await reviewIdentity(process.env, fetch));
}
