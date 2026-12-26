import "server-only";
import { generateOAuthUrl } from "corsair/oauth";
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import { corsair } from "@/server/corsair";
import {
  developerOAuth,
  deploymentScope,
  installationId,
  vercelSlug,
} from "./developer-read";
import { readPage } from "./reader-page";

type Developer = keyof typeof developerOAuth;

export function isDeveloper(plugin: string): plugin is Developer {
  return Object.hasOwn(developerOAuth, plugin);
}

// The default Corsair exchange neither forwards the PKCE verifier nor
// retains Vercel installation IDs. Authenticate the exact state generated
// at connect, including its tenant, plugin and timestamp, before exchanging.
function proof(
  secret: string,
  state: string,
  verifier: string,
  redirectUri: string,
) {
  return createHmac("sha256", secret)
    .update(
      JSON.stringify(["hedwigs-connect-v1", state, verifier, redirectUri]),
    )
    .digest("base64url");
}

export async function developerRedirect(
  plugin: Developer,
  tenantId: string,
  redirectUri: string,
) {
  const { url, state } = await generateOAuthUrl(corsair, plugin, {
    tenantId,
    redirectUri,
  });
  const secret = await corsair.keys[plugin].get_client_secret();
  if (!secret) throw Error("Reader not configured");
  const verifier = randomBytes(32).toString("base64url");
  const cookie = verifier + "." + proof(secret, state, verifier, redirectUri);
  if (plugin === "vercel") {
    const slug = vercelSlug();
    if (!slug) throw Error("Missing integration slug");
    const install = new URL("https://vercel.com/integrations/" + slug + "/new");
    install.searchParams.set("state", state);
    return { url: install, cookie, state };
  }
  const authorize = new URL(url);
  authorize.searchParams.set("code_challenge_method", "S256");
  authorize.searchParams.set(
    "code_challenge",
    createHash("sha256").update(verifier).digest("base64url"),
  );
  if (plugin === "github") authorize.searchParams.delete("scope");
  else authorize.searchParams.set("prompt", "consent");
  return { url: authorize, cookie, state };
}

const token = z.string().min(1).max(16384).regex(/^\S+$/);
const grant = z.object({
  token_type: z.string().regex(/^bearer$/i),
  access_token: token,
  expires_in: z.int().positive().max(86400).optional(),
  refresh_token: token.optional(),
  scope: z.string().optional(),
  installation_id: z.string().optional(),
  error: z.never().optional(),
});

export async function connectDeveloper(
  plugin: Developer,
  tenant: string,
  redirectUri: string,
  state: string,
  code: string,
  cookie: string | undefined,
  params: URLSearchParams,
) {
  if (
    !cookie ||
    !/^[\w-]{43}\.[\w-]{43}$/.test(cookie) ||
    params.getAll("state").length !== 1 ||
    params.getAll("code").length !== 1 ||
    params.has("error") ||
    code.length > 4096 ||
    (plugin === "railway" &&
      params.has("iss") &&
      (params.getAll("iss").length !== 1 ||
        params.get("iss") !== "https://backboard.railway.com"))
  )
    return false;
  const keys = corsair.keys[plugin];
  const [clientId, secret] = await Promise.all([
    keys.get_client_id(),
    keys.get_client_secret(),
  ]);
  if (!clientId || !secret) return false;
  const verifier = cookie.slice(0, 43);
  const expected = proof(secret, state, verifier, redirectUri);
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(cookie.slice(44))))
    return false;

  const body = new URLSearchParams({ code, redirect_uri: redirectUri });
  if (plugin !== "vercel") {
    body.set("grant_type", "authorization_code");
    body.set("code_verifier", verifier);
  }
  const headers = new Headers({
    Accept: "application/json",
    "Content-Type": "application/x-www-form-urlencoded",
  });
  if (plugin === "railway") {
    headers.set(
      "Authorization",
      "Basic " + Buffer.from(clientId + ":" + secret).toString("base64"),
    );
  } else {
    body.set("client_id", clientId);
    body.set("client_secret", secret);
  }
  const config = developerOAuth[plugin];
  const response = await fetch(config.tokenUrl, {
    method: "POST",
    headers,
    body,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  });
  const result = grant.parse(await readPage(response));
  const account = corsair.withTenant(tenant)[plugin].keys;
  if (plugin === "vercel") {
    // Never store or use the initial access token, callback teamId or next URL.
    const id = result.installation_id;
    if (
      !id ||
      !installationId.test(id) ||
      !vercelSlug() ||
      (result.scope !== undefined &&
        !deploymentScope.safeParse(result.scope).success)
    )
      return false;
    await account.set_access_token(id);
    return true;
  }
  if (plugin === "railway") {
    const scopes = result.scope?.trim().split(/\s+/).sort().join(" ");
    if (
      !result.expires_in ||
      !result.refresh_token ||
      scopes !== [...config.scopes].sort().join(" ")
    )
      return false;
  } else if (
    result.scope !== "" ||
    Boolean(result.expires_in) !== Boolean(result.refresh_token)
  ) {
    return false;
  }
  // Clear stale grant fields when reconnecting a non-expiring GitHub App.
  await account.set_refresh_token(result.refresh_token ?? null);
  await account.set_expires_at(
    result.expires_in
      ? String(Math.floor(Date.now() / 1000) + result.expires_in)
      : null,
  );
  await account.set_access_token(result.access_token);
  return true;
}
