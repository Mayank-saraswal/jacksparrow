import { createHash } from "node:crypto";
/** @param {string|undefined} value */
export const hash = (value) =>
  createHash("sha256")
    .update(value ?? "")
    .digest("hex");
export const origin = "https://www.hedwigs.site";
export const issuer = "https://clerk.hedwigs.site";
export const instanceHash =
  "db6490e2734004e2e936d52b8c9669a255b73cff62c134bb8ed7f7b1c9d37fa8";
const projectHash =
  "0e531b26bff4050847c8339cae2ee9b5a89c719a1340e2aa6bc5a1e40a47da2f";
// Control-plane read/write endpoint on the reviewed fresh production branch.
const directHash =
  "f4e587d00b071b746ce585c077707b1777ee7ff4ee1f96ea58eda29c0c52a22e";
/** @param {unknown} ok @returns {asserts ok} */
export function requireCheck(ok) {
  if (!ok) throw Error("Hedwigs release hold. Owner test unavailable.");
}
/** @param {object} v @param {string} names */
export const exact = (v, names) =>
  v &&
  !Array.isArray(v) &&
  typeof v === "object" &&
  Object.keys(v).length === names.split(" ").length &&
  names.split(" ").every((n) => Object.hasOwn(v, n));

/** @param {string|undefined} value */
function target(value) {
  const u = new URL(value ?? "");
  requireCheck(
    ["postgresql:", "postgres:"].includes(u.protocol) &&
      !u.hash &&
      (!u.port || u.port === "5432") &&
      u.pathname === "/hedwigs" &&
      !!u.username &&
      !!u.password &&
      ["require", "verify-full"].includes(
        u.searchParams.get("sslmode") ?? "",
      ) &&
      [...u.searchParams].every(
        ([k, v]) =>
          u.searchParams.getAll(k).length === 1 &&
          (k === "sslmode" ||
            (k === "channel_binding" && v === "require") ||
            (k === "pgbouncer" && v === "true") ||
            (["connect_timeout", "connection_limit", "pool_timeout"].includes(
              k,
            ) &&
              /^[1-9]\d{0,2}$/.test(v))),
      ),
  );
  return u;
}
// No hosted stage inherits the previous QA project's bindings. Production
// provider keys may coexist but never enter these options or the client.
/** @param {NodeJS.ProcessEnv} env */
export function settings(env) {
  try {
    const source = env.HEDWIGS_TEST_SOURCE_SHA256,
      owner = env.HEDWIGS_TEST_OWNER_SHA256,
      expires = env.HEDWIGS_TEST_UNTIL;
    const revision = env.VERCEL_GIT_COMMIT_SHA,
      pk = env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
    const now = Date.now();
    requireCheck(
      !!source &&
        /^[0-9a-f]{64}$/.test(source) &&
        !!owner &&
        !!expires &&
        !!revision &&
        !!env.CLERK_SECRET_KEY &&
        env.VERCEL === "1" &&
        env.VERCEL_ENV === "production" &&
        env.VERCEL_TARGET_ENV === "production" &&
        hash(env.VERCEL_PROJECT_ID) === projectHash &&
        env.VERCEL_GIT_PROVIDER === "github" &&
        env.VERCEL_GIT_REPO_OWNER?.toLowerCase() === "mayank-saraswal" &&
        env.VERCEL_GIT_REPO_SLUG === "jacksparrow" &&
        env.VERCEL_GIT_COMMIT_REF?.replace(/^refs\/heads\//, "") === "main" &&
        !env.VERCEL_GIT_PULL_REQUEST_ID &&
        /^[a-f0-9]{40}$/.test(revision) &&
        (!env.HEDWIGS_RELEASE_SHA || env.HEDWIGS_RELEASE_SHA === revision) &&
        env.APP_URL === origin &&
        env.HEDWIGS_RELEASE_STAGE === "owner-test" &&
        env.HEDWIGS_DRAIN === "1" &&
        env.HEDWIGS_TEST_GUARDS === "sso-all+restricted+sync-off" &&
        /^[0-9a-f]{64}$/.test(owner) &&
        !/^0+$/.test(owner) &&
        new Date(expires).toISOString() === expires &&
        Date.parse(expires) > now &&
        Date.parse(expires) <= now + 7 * 86400000 &&
        !env.SKIP_ENV_VALIDATION &&
        !env.HEDWIGS_BOOTSTRAP_SHA &&
        !env.NODE_TLS_REJECT_UNAUTHORIZED &&
        [
          env.HEDWIGS_PRODUCTION_READY,
          env.HEDWIGS_PUBLIC_ONLY,
          env.HEDWIGS_SIGNED_EVENTS,
          env.HEDWIGS_GMAIL_RECONCILE,
        ].every((v) => !v || v === "0") &&
        (!env.HEDWIGS_CONTEXT_MODE || env.HEDWIGS_CONTEXT_MODE === "off") &&
        (!env.HEDWIGS_CLERK_INSTANCE_ID ||
          hash(env.HEDWIGS_CLERK_INSTANCE_ID) === instanceHash) &&
        !Object.keys(env).some(
          (k) =>
            env[k] &&
            /^(?:NEXT_PUBLIC_)?CLERK_(?:API_URL|PROXY_URL|DOMAIN|JWT_KEY|PEM_PUBLIC_KEY|IS_SATELLITE|SIGN_IN_URL|SIGN_UP_URL|.*REDIRECT_URL)$/.test(
              k,
            ),
        ) &&
        /^sk_live_[a-zA-Z0-9_-]{16,150}$/.test(env.CLERK_SECRET_KEY) &&
        pk ===
          "pk_live_" + Buffer.from("clerk.hedwigs.site$").toString("base64url"),
    );
    const direct = target(env.DIRECT_URL),
      pool = target(env.DATABASE_URL);
    requireCheck(
      hash(direct.hostname) === directHash &&
        (!env.HEDWIGS_NEON_DIRECT_HOST ||
          env.HEDWIGS_NEON_DIRECT_HOST === direct.hostname) &&
        pool.hostname === direct.hostname.replace(".", "-pooler.") &&
        direct.username === pool.username &&
        direct.username === "hedwigs_owner",
    );
    const p = { source, owner, expires, revision, issuer };
    return {
      p,
      seal: hash(JSON.stringify(p)),
      origin,
      pk,
      sk: env.CLERK_SECRET_KEY,
      db: {
        host: pool.hostname,
        port: 5432,
        database: "hedwigs",
        user: decodeURIComponent(pool.username),
        password: decodeURIComponent(pool.password),
        ssl: { rejectUnauthorized: true },
        enableChannelBinding: true,
        connectionTimeoutMillis: 2800,
        query_timeout: 2500,
        application_name: "hedwigs_owner_test",
      },
    };
  } catch {
    throw Error("Hedwigs release hold. Owner test unavailable.");
  }
}
