import { ownerSource } from "./owner-source.mjs";
import { settings } from "../src/owner/policy.mjs";
import { binding } from "./production-binding.mjs";
// Build-time Vercel interlock. Never return credentials or parsed connection
// strings. The only exported build metadata is a public revision and stage.
/** @param {NodeJS.ProcessEnv} env */
export function releasePolicy(env) {
  const fail = () => {
    throw new Error("Hedwigs release hold. See docs/release-gate.md.");
  };
  const ref = env.VERCEL_GIT_COMMIT_REF?.replace(/^refs\/heads\//, "");
  const prod = env.VERCEL_ENV === "production";
  const hosted = env.VERCEL === "1" || !!env.VERCEL_ENV;
  if (
    ref === "hedwigs-review-9b038ba-c41e" ||
    ref === "hedwigs-review-20270101-core" ||
    ref === "local/hedwigs-combined-review" ||
    ref === "local/hedwigs-production-budget" ||
    ref === "local/hedwigs-effect-recovery" ||
    ref === "local/hedwigs-reviewed-eval" ||
    ref === "local/hedwigs-protected-review" ||
    ref === "local/hedwigs-reviewed-fix" ||
    ref === "local/hedwigs-production-owner" ||
    (hosted && !ref) ||
    (hosted &&
      ((env.HEDWIGS_CONTEXT_MODE && env.HEDWIGS_CONTEXT_MODE !== "off") ||
        (env.HEDWIGS_SIGNED_EVENTS && env.HEDWIGS_SIGNED_EVENTS !== "0") ||
        (env.HEDWIGS_GMAIL_RECONCILE && env.HEDWIGS_GMAIL_RECONCILE !== "0")))
  )
    fail();
  if (!prod) {
    if (
      hosted &&
      (env.HEDWIGS_RELEASE_BINDING ||
        env.HEDWIGS_CLERK_INSTANCE_ID ||
        env.HEDWIGS_NEON_DIRECT_HOST ||
        env.INNGEST_EVENT_KEY ||
        env.HEDWIGS_GATEWAY_CONTRACT ||
        env.LITELLM_API_KEY)
    )
      fail();
    if (
      ref === "main" ||
      ref === "local/hedwigs-production-candidate" ||
      env.HEDWIGS_RELEASE_STAGE ||
      env.HEDWIGS_RELEASE_SHA
    )
      fail();
    if (
      hosted &&
      (env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.startsWith("pk_live_") ||
        env.CLERK_SECRET_KEY?.startsWith("sk_live_") ||
        env.INNGEST_SIGNING_KEY?.startsWith("signkey-prod-"))
    )
      fail();
    return { stage: "local", revision: "" };
  }
  const stage = env.HEDWIGS_RELEASE_STAGE;
  if (stage === "owner-test") {
    const { p, seal } = settings(env);
    if (p.source !== ownerSource()) fail();
    return { stage, revision: p.revision, seal };
  }
  const revision = env.HEDWIGS_RELEASE_SHA;
  if (
    // Only the manually selected merge revision can be staged or activated.
    ref !== "main" ||
    env.VERCEL !== "1" ||
    (env.VERCEL_TARGET_ENV && env.VERCEL_TARGET_ENV !== "production") ||
    !/^ins_[a-zA-Z0-9]+$/.test(env.HEDWIGS_CLERK_INSTANCE_ID ?? "") ||
    env.HEDWIGS_RELEASE_BINDING !== binding(env) ||
    // A fresh install starts without optional integrations or inherited SDK overrides.
    Object.keys(env).some(
      (k) =>
        env[k] &&
        (/^(?:GOOGLE|MICROSOFT|SUPABASE|NEXT_PUBLIC_SUPABASE|SLACK|HUBSPOT|NOTION|LINEAR|JIRA|ZOOM|TEAMS|CAL|CALENDLY|FIREFLIES|ZENDESK|INTERCOM|TODOIST|ASANA|DODO|MEM0|TELEGRAM|WHATSAPP|PAGERDUTY)_/.test(
          k,
        ) ||
          /^(?:NEXT_PUBLIC_)?CLERK_(?:API_URL|PROXY_URL|DOMAIN|JWT_KEY|PEM_PUBLIC_KEY|IS_SATELLITE|SIGN_IN_URL|SIGN_UP_URL)$/.test(
            k,
          ) ||
          [
            "SENTRY_DSN",
            "DEMO_EMAILS",
            "LITELLM_MODEL",
            "HEDWIGS_BOOTSTRAP_SHA",
            "NODE_TLS_REJECT_UNAUTHORIZED",
          ].includes(k)),
    ) ||
    !revision ||
    !/^[a-f0-9]{40}$/.test(revision) ||
    revision !== env.VERCEL_GIT_COMMIT_SHA ||
    !stage ||
    !["verify", "active"].includes(stage) ||
    env.SKIP_ENV_VALIDATION ||
    env.HEDWIGS_PUBLIC_ONLY === "1" ||
    env.APP_URL !== "https://www.hedwigs.site" ||
    !/^[a-zA-Z0-9+/]{43}=$/.test(env.CORSAIR_KEK ?? "") ||
    Buffer.from(env.CORSAIR_KEK ?? "", "base64").toString("base64") !==
      env.CORSAIR_KEK ||
    !/^sk_live_\S+$/.test(env.CLERK_SECRET_KEY ?? "") ||
    !/^pk_live_\S+$/.test(env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "") ||
    !/^whsec_\S+$/.test(env.CLERK_WEBHOOK_SIGNING_SECRET ?? "") ||
    env.OPENAI_API_KEY ||
    env.INNGEST_DEV ||
    env.INNGEST_ENABLE_UNAUTHED_SYNC ||
    env.INNGEST_ENV ||
    env.INNGEST_SERVE_HOST ||
    env.INNGEST_DEVSERVER_URL ||
    env.NEXT_PUBLIC_INNGEST_BASE_URL ||
    env.INNGEST_BASE_URL ||
    env.INNGEST_API_BASE_URL ||
    env.INNGEST_EVENT_API_BASE_URL ||
    env.INNGEST_SERVE_ORIGIN ||
    env.INNGEST_SERVE_PATH ||
    env.INNGEST_SIGNING_KEY_FALLBACK
  )
    return fail();
  const frontend = Buffer.from(
    env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.slice(8) ?? "",
    "base64",
  ).toString();
  if (!/^clerk\.(?:www\.)?hedwigs\.site\$$/.test(frontend)) fail();

  // Check both connections before assigning a stage. The actual project and
  // branch still require independent operator verification in Neon.
  try {
    const pooled = new URL(env.DATABASE_URL ?? "");
    const direct = new URL(env.DIRECT_URL ?? "");
    if (
      !/^ep-[a-z0-9-]+\.(?:c-\d+\.)?ap-southeast-1\.aws\.neon\.tech$/.test(
        direct.hostname,
      ) ||
      direct.hostname.includes("-pooler.") ||
      direct.hostname !== env.HEDWIGS_NEON_DIRECT_HOST ||
      pooled.hostname !== direct.hostname.replace(".", "-pooler.") ||
      [pooled, direct].some(
        (url) =>
          !["postgres:", "postgresql:"].includes(url.protocol) ||
          !url.username ||
          !!url.hash ||
          (url.searchParams.has("channel_binding") &&
            url.searchParams.get("channel_binding") !== "require") ||
          (url.searchParams.has("pgbouncer") &&
            url.searchParams.get("pgbouncer") !== "true") ||
          !url.password ||
          url.pathname !== "/hedwigs" ||
          (url.port && url.port !== "5432") ||
          url.searchParams.getAll("sslmode").length !== 1 ||
          !["require", "verify-full"].includes(
            url.searchParams.get("sslmode") ?? "",
          ) ||
          [...url.searchParams.keys()].some(
            (key) =>
              url.searchParams.getAll(key).length !== 1 ||
              (["connect_timeout", "connection_limit", "pool_timeout"].includes(
                key,
              ) &&
                !/^[1-9]\d{0,2}$/.test(url.searchParams.get(key) ?? "")) ||
              ![
                "sslmode",
                "channel_binding",
                "pgbouncer",
                "connection_limit",
                "pool_timeout",
                "connect_timeout",
              ].includes(key),
          ),
      )
    )
      fail();
  } catch {
    return fail();
  }
  if (stage === "verify") {
    if (
      env.HEDWIGS_DRAIN !== "1" ||
      env.HEDWIGS_PRODUCTION_READY === "1" ||
      env.INNGEST_SIGNING_KEY ||
      env.INNGEST_EVENT_KEY ||
      env.HEDWIGS_GATEWAY_CONTRACT ||
      env.LITELLM_API_KEY ||
      env.MEM0_API_KEY
    )
      fail();
  } else if (
    env.HEDWIGS_PRODUCTION_READY !== "1" ||
    env.HEDWIGS_DRAIN !== "0" ||
    !env.INNGEST_EVENT_KEY?.trim() ||
    !/^signkey-prod-\S+$/.test(env.INNGEST_SIGNING_KEY ?? "") ||
    !env.LITELLM_API_KEY?.trim() ||
    !env.HEDWIGS_FAST_MODEL?.trim() ||
    !env.HEDWIGS_REASONING_MODEL?.trim()
  )
    fail();
  return { stage, revision };
}
