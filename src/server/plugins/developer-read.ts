import {
  getOAuthAccessToken,
  type KeyBuilderContext,
  type OAuthConfig,
} from "corsair/core";
import { createHash } from "node:crypto";
import { z } from "zod";
import { isVercelBranchName } from "../../lib/developer-request";
import {
  deploymentId,
  deploymentSummary,
  productionStage,
  vercelInput,
} from "./deployment-summary";
import { githubInput, readGitHubPull } from "./github-pull";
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
const vercelKey = z.strictObject({
  accessToken: bearer,
  teamId: team,
  userId: z.string().min(1).optional(),
});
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
  user_id: z.string().nullish(),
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
    ...(!grant.team_id && grant.user_id && { userId: grant.user_id }),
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
type ListInput<Id extends Reader> = Id extends "vercel"
  ? z.infer<typeof vercelInput>
  : Id extends "github"
    ? z.infer<typeof githubInput>
    : z.infer<typeof empty>;

const noErrors = { error: z.never().optional(), errors: z.never().optional() };
const deploymentIdentity = z.object({
  ...noErrors,
  ownerId: z.string().min(1).optional(),
  team: z.object({ id: team.unwrap() }).optional(),
  projectId: z.string().min(1).optional(),
  target: z.unknown().optional(),
  customEnvironment: z.unknown().optional(),
  gitSource: z.unknown().optional(),
  meta: z.unknown().optional(),
});

// Vercel matches any of these sources. Require agreement within each row,
// but allow different deployments of one commit to have different refs.
const gitFields = z.record(z.string(), z.unknown()).nullish();
const gitEvidence = z.object({
  gitSource: gitFields,
  meta: gitFields,
});
const providers = ["github", "gitlab", "bitbucket", "cursorOrigin", "git"];

function gitValue(
  { gitSource, meta }: z.infer<typeof gitEvidence>,
  field: "sha" | "ref",
) {
  const suffix = field === "sha" ? "CommitSha" : "CommitRef";
  const values = [
    gitSource?.[field],
    ...providers.map((provider) => meta?.[provider + suffix]),
  ];
  let result: string | undefined;
  for (const value of values) {
    if (value === undefined) continue;
    if (typeof value !== "string") throw Error("Invalid deployment Git data");
    const current = field === "sha" ? value.toLowerCase() : value;
    if (result !== undefined && result !== current)
      throw Error("Conflicting deployment Git data");
    result = current;
  }
  return result;
}

function checkScope(
  row: z.infer<typeof deploymentIdentity>,
  { teamId, userId }: z.infer<typeof vercelKey>,
  args: z.infer<typeof vercelInput>,
) {
  const owner = teamId ?? userId;
  if (
    (row.team && row.team.id !== teamId) ||
    (owner && row.ownerId && row.ownerId !== owner) ||
    (!teamId && row.ownerId?.startsWith("team_"))
  )
    throw Error("Unexpected deployment owner");
  if ("deploymentId" in args) return;
  const { target, branch, commitSha } = args;
  // Vercel returns explicit null for preview. A missing target is ambiguous.
  if (
    target &&
    (row.customEnvironment != null ||
      row.target !== (target === "preview" ? null : "production"))
  )
    throw Error("Unexpected deployment target");
  if (!branch && !commitSha) return;
  const git = gitEvidence.parse(row);
  if (commitSha && gitValue(git, "sha") !== commitSha)
    throw Error("Unverified deployment commit");
  const ref = gitValue(git, "ref");
  if (branch && ref !== branch) throw Error("Unverified deployment branch");
  return ref;
}
const checkedPage = z.object({
  ...noErrors,
  deployments: z
    .array(
      deploymentSummary
        .omit({
          environment: true,
          verifiedBranch: true,
          verifiedCommitSha: true,
        })
        .extend({
          ...deploymentIdentity.shape,
          id: deploymentId.optional(),
          uid: deploymentId.optional(),
          createdAt: deploymentSummary.shape.created.optional(),
          state: deploymentSummary.shape.state.optional(),
          readyState: deploymentSummary.shape.state.optional(),
        }),
    )
    .max(6),
  pagination: z.object({ next: z.number().nullish() }).optional(),
});

const deploymentDetail = deploymentIdentity.extend({
  id: deploymentId,
  uid: deploymentId.optional(),
  name: deploymentSummary.shape.name,
  createdAt: deploymentSummary.shape.created,
  created: deploymentSummary.shape.created.optional(),
  readyState: deploymentSummary.shape.state,
  readySubstate: z.unknown().optional(),
  state: deploymentSummary.shape.state.optional(),
  status: deploymentSummary.shape.state.optional(),
  errorLink: z.string().nullish(),
  project: z.object({ id: z.string(), name: z.string() }).nullish(),
});

async function readVercel(key: string, input: unknown) {
  const args = vercelInput.parse(input);
  const grant = vercelKey.parse(JSON.parse(key));
  const { accessToken, teamId, userId } = grant;
  const options = {
    ...requestOptions,
    method: "GET",
    headers: {
      Authorization: "Bearer " + accessToken,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(6000),
  };
  const get = async (path: string) =>
    readPage(await fetch("https://api.vercel.com" + path, options));
  const getDetail = async (id: string, withGit = false) => {
    const query = new URLSearchParams();
    if (teamId) query.set("teamId", teamId);
    if (withGit) query.set("withGitRepoInfo", "true");
    const detail = deploymentDetail.parse(
      await get(
        "/v13/deployments/" + id + (query.size ? "?" + query.toString() : ""),
      ),
    );
    if (
      detail.id !== id ||
      (detail.uid && detail.uid !== id) ||
      (detail.created !== undefined && detail.created !== detail.createdAt) ||
      (detail.state && detail.state !== detail.readyState) ||
      (detail.status && detail.status !== detail.readyState)
    )
      throw Error("Inconsistent deployment detail");
    const ref = checkScope(detail, grant, args);
    // Never follow a provider link or fetch logs to infer a reason.
    const ignoredBuildStep =
      detail.readyState === "CANCELED" &&
      detail.errorLink ===
        "https://vercel.com/docs/platform/projects#ignored-build-step";
    return { detail, ref, ignoredBuildStep };
  };

  if ("deploymentId" in args) {
    const ownerId = teamId ?? userId;
    if (!ownerId || /\s/.test(ownerId))
      throw Error("Missing installation owner");
    const { detail, ignoredBuildStep } = await getDetail(args.deploymentId);
    // Public detail can include a team and project. Require the owner view.
    if (
      detail.ownerId !== ownerId ||
      !detail.projectId ||
      /\s/.test(detail.projectId) ||
      (args.project && args.project !== detail.name) ||
      (detail.project &&
        (detail.project.id !== detail.projectId ||
          detail.project.name !== detail.name))
    )
      throw Error("Unverified deployment context");
    // Preserve the verified build state if Vercel omits or adds a substate.
    const verifiedPromotion =
      detail.readyState === "READY" &&
      detail.target === "production" &&
      detail.customEnvironment == null
        ? productionStage.safeParse(detail.readySubstate).data
        : undefined;
    return {
      deploymentId: detail.id,
      ...(verifiedPromotion && { verifiedPromotion }),
      deployment: {
        name: detail.name,
        state: detail.readyState,
        created: detail.createdAt,
        ...(verifiedPromotion && { environment: "production" }),
      },
      ignoredBuildStep,
    };
  }

  const { project, target, branch, commitSha } = args;
  const state = "state" in args ? args.state : undefined;
  const latest = "explainLatest" in args;
  const query = new URLSearchParams({ limit: latest ? "1" : "6" });
  if (teamId) query.set("teamId", teamId);
  if (state) query.set("state", state);
  if (project) query.set("projectId", project);
  if (target) query.set("target", target);
  if (branch) query.set("branch", branch);
  if (commitSha) query.set("sha", commitSha);
  const page = await get("/v7/deployments?" + query.toString());
  if (!commitSha && !branch && !target && !project && !latest) return page;

  const { deployments: rows, pagination } = checkedPage.parse(page);
  let ownerId: string | undefined;
  let projectId: string | undefined;
  // Retain original refs for the detail check even if unsafe to display.
  const refs = rows.map((row) => checkScope(row, grant, args));
  const deployments = rows.map((row, index) => {
    const ref = refs[index];
    ownerId ??= row.ownerId;
    projectId ??= row.projectId;
    const summary = deploymentSummary.parse({
      ...row,
      ...(target && { environment: target }),
      ...(ref && isVercelBranchName(ref) && { verifiedBranch: ref }),
      ...(commitSha && { verifiedCommitSha: commitSha }),
      state: row.readyState ?? row.state,
    });
    if (
      (project &&
        (row.name !== project ||
          (row.projectId && row.projectId !== projectId))) ||
      (state && summary.state !== state) ||
      (row.ownerId && row.ownerId !== ownerId) ||
      (row.createdAt !== undefined && row.createdAt !== summary.created) ||
      (row.state && row.state !== summary.state)
    )
      throw Error("Inconsistent deployment");
    return summary;
  });
  if (!latest) return { deployments, pagination };

  // The latest in this scope can be READY even after a previous cancellation.
  const [row] = rows;
  const [summary] = deployments;
  if (!row || !summary) {
    if (pagination?.next != null) throw Error("Incomplete page");
    return { deployments: [], ignoredBuildStep: false };
  }
  const id = row.id ?? row.uid;
  if (rows.length !== 1 || !id || (row.uid && row.uid !== id))
    throw Error("Inconsistent deployment");
  // Compare the project and build separately. Never retain provider IDs or
  // trust identity fields supplied by the page.
  const identity =
    project &&
    row.ownerId &&
    row.ownerId === (teamId ?? userId) &&
    !/\s/.test(row.ownerId) &&
    row.projectId &&
    !/\s/.test(row.projectId)
      ? {
          project: createHash("sha256")
            .update(JSON.stringify([row.ownerId, row.projectId]))
            .digest("hex"),
          deployment: createHash("sha256").update(id).digest("hex"),
        }
      : undefined;
  if (summary.state !== "CANCELED")
    return {
      deployments,
      ignoredBuildStep: false,
      ...(identity && { identity }),
    };

  const {
    detail,
    ref: detailRef,
    ignoredBuildStep,
  } = await getDetail(id, branch !== undefined || commitSha !== undefined);
  const [listRef] = refs;
  const expectedProject = row.projectId ?? detail.projectId;
  if (
    detail.name !== summary.name ||
    (detail.project &&
      (detail.project.name !== summary.name ||
        (expectedProject && detail.project.id !== expectedProject))) ||
    detail.createdAt !== summary.created ||
    detail.readyState !== summary.state ||
    (listRef !== undefined &&
      detailRef !== undefined &&
      detailRef !== listRef) ||
    (row.ownerId && detail.ownerId && row.ownerId !== detail.ownerId) ||
    (row.projectId && detail.projectId && row.projectId !== detail.projectId)
  )
    throw Error("Deployment context mismatch");
  return {
    deployments,
    ignoredBuildStep,
    ...(identity && detail.ownerId && detail.projectId && { identity }),
  };
}

async function fetchPage(id: "github" | "railway", key: string) {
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
            if (id === "github") {
              const args = githubInput.parse(input);
              if ("pull" in args)
                return await readGitHubPull(key, args.pull, args.expected);
            } else if (id === "railway") empty.parse(input);
            const page =
              id === "vercel"
                ? await readVercel(key, input)
                : await readPage(await fetchPage(id, key));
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
