import {
  getOAuthAccessToken,
  type KeyBuilderContext,
  type OAuthConfig,
} from "corsair/core";
import { z } from "zod";
import { deploymentStates } from "../../lib/developer-request";
import { readPage } from "./reader-page";

// GitHub App permissions and Vercel Integration scopes are configured at
// registration. Neither should be expanded with OAuth App write scopes.
export const developerOAuth = {
  github: {
    providerName: "GitHub",
    authUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    scopes: [],
  },
  vercel: {
    providerName: "Vercel",
    authUrl: "https://vercel.com/integrations",
    tokenUrl: "https://api.vercel.com/v2/oauth/access_token",
    scopes: [],
  },
  railway: {
    providerName: "Railway",
    authUrl: "https://backboard.railway.com/oauth/auth",
    tokenUrl: "https://backboard.railway.com/oauth/token",
    scopes: ["openid", "project:viewer", "offline_access"],
  },
} satisfies Record<string, OAuthConfig>;

type Reader = keyof typeof developerOAuth;
type Context = KeyBuilderContext<{ authType: "oauth_2" }>;

export function vercelSlug(slug = process.env.VERCEL_READER_SLUG) {
  return slug && slug.length <= 100 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)
    ? slug
    : undefined;
}

export const installationId = /^icfg_[A-Za-z0-9]{1,100}$/;
const team = z
  .string()
  .regex(/^team_[A-Za-z0-9]{1,100}$/)
  .nullable();
const bearer = z.string().regex(/^[!-~]+$/);
const vercelKey = z.strictObject({ accessToken: bearer, teamId: team });
export const deploymentScope = z.enum([
  "read:deployment",
  "read:deployment read:integration-configuration",
  "read:integration-configuration read:deployment",
]);
const installationToken = z.object({
  error: z.never().optional(),
  access_token: bearer,
  token_type: z.literal("Bearer"),
  expires_in: z.literal(3600),
  installation_id: z.string().regex(installationId),
  team_id: team,
  scope: deploymentScope,
});

const requestOptions = {
  cache: "no-store",
  redirect: "error",
} as const;

// Only the installation ID is persisted. Bind each temporary token and
// optional team to the same exchange, never to caller-supplied identifiers.
async function vercelAuthorization({ keys }: Context) {
  const id = await keys.get_access_token();
  if (!id || !installationId.test(id)) throw Error("Invalid installation");
  const { client_id, client_secret } = await keys.get_integration_credentials();
  if (!client_id || !client_secret) throw Error("Missing integration");
  const response = await fetch(developerOAuth.vercel.tokenUrl, {
    ...requestOptions,
    method: "POST",
    headers: {
      Authorization:
        "Basic " +
        Buffer.from(client_id + ":" + client_secret).toString("base64"),
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    signal: AbortSignal.timeout(4000),
    body: new URLSearchParams({
      grant_type: "client_credentials",
      installation_id: id,
    }),
  });
  const grant = installationToken.parse(await readPage(response));
  if (grant.installation_id !== id) throw Error("Installation mismatch");
  return JSON.stringify({
    accessToken: grant.access_token,
    teamId: grant.team_id,
  });
}

async function authorize(id: Reader, ctx: Context) {
  if (id === "vercel") return vercelAuthorization(ctx);
  if (id === "github") {
    // GitHub Apps can opt out of expiring user tokens. A missing expiry
    // alone must never cause an expired, refreshable token to be reused.
    const expiry = await ctx.keys.get_expires_at();
    if (expiry === null && (await ctx.keys.get_refresh_token()) === null)
      return bearer.parse(await ctx.keys.get_access_token());
  }
  return getOAuthAccessToken(ctx, {
    plugin: id,
    tokenUrl: developerOAuth[id].tokenUrl,
    tokenAuthMethod: id === "railway" ? "basic" : "body",
  });
}

const empty = z.strictObject({});
const filtered = z.strictObject({ state: z.enum(deploymentStates) });
type ListInput<Id extends Reader> =
  | z.infer<typeof empty>
  | (Id extends "vercel" ? z.infer<typeof filtered> : never);

async function fetchPage(id: Reader, key: string, input: ListInput<Reader>) {
  // An explicit state, even undefined, must never become an unfiltered read.
  const args =
    id === "vercel" && "state" in input
      ? filtered.parse(input)
      : empty.parse(input);
  const options = { ...requestOptions, signal: AbortSignal.timeout(6000) };
  const headers = (token: string) => ({
    Authorization: "Bearer " + token,
    Accept: "application/json",
  });
  if (id === "github")
    return fetch(
      "https://api.github.com/user/repos?affiliation=owner&sort=updated&direction=desc&per_page=6",
      {
        ...options,
        method: "GET",
        headers: {
          ...headers(key),
          Accept: "application/vnd.github+json",
          "User-Agent": "Hedwigs",
          "X-GitHub-Api-Version": "2026-03-10",
        },
      },
    );
  if (id === "vercel") {
    const { accessToken, teamId } = vercelKey.parse(JSON.parse(key));
    const query =
      (teamId ? "&teamId=" + teamId : "") +
      (args.state ? "&state=" + args.state : "");
    return fetch("https://api.vercel.com/v7/deployments?limit=6" + query, {
      ...options,
      method: "GET",
      headers: headers(accessToken),
    });
  }
  return fetch("https://backboard.railway.com/graphql/v2", {
    ...options,
    method: "POST",
    headers: { ...headers(key), "Content-Type": "application/json" },
    body: JSON.stringify({
      query: "{ externalWorkspaces { projects { name } } }",
    }),
  });
}

function reader<Id extends Reader>(id: Id) {
  return {
    id,
    options: { authType: "oauth_2" as const },
    oauthConfig: developerOAuth[id],
    async keyBuilder(ctx: Context, source: "endpoint" | "webhook") {
      if (
        source !== "endpoint" ||
        ctx.authType !== "oauth_2" ||
        !ctx.tenantId ||
        ctx.tenantId === "default" ||
        ctx.tenantId.startsWith("org:")
      )
        throw Error("Unsupported reader authorization");
      return authorize(id, ctx).catch(() => {
        throw Error("Could not authorize reader");
      });
    },
    // Corsair's default handler logs caller input.
    errorHandlers: {
      DEFAULT: { match: () => true, handler: async () => ({ maxRetries: 0 }) },
    },
    endpointMeta: {
      "items.list": { riskLevel: "read" as const, description: "List items" },
    },
    endpoints: {
      items: {
        async list({ key }: { key: string }, input: ListInput<Id>) {
          try {
            if (!key) throw Error("Missing authorization");
            const page = await readPage(await fetchPage(id, key, input));
            if (Array.isArray(page) !== (id === "github"))
              throw Error("Invalid page");
            return page;
          } catch {
            throw Error("Could not verify reader results");
          }
        },
      },
    },
  };
}

export function developerReaders() {
  return [reader("github"), reader("vercel"), reader("railway")] as const;
}
