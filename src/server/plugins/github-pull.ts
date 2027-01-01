import { providerFetch } from "@/server/scale/scope";
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  isGitHubRepository,
  isGitHubRepositoryLookup,
  pullCiSources,
} from "../../lib/developer-request";
import { parseRetryAfter } from "../rate-limit";
import { readPage } from "./reader-page";

const id = z.int().positive();
const selector = z.strictObject({
  repository: z.string().refine(isGitHubRepository),
  number: id,
});
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const pullBinding = z.strictObject({ scope: digest, identity: digest });
function fingerprint(values: unknown[]) {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}
const visibility = z.enum(["public", "private"]);
const repositorySelector = z.strictObject({
  repository: z.string().refine(isGitHubRepositoryLookup),
});
const pullLookup = z.strictObject({
  pull: selector,
  checks: z.literal([true, "statuses", "both"]).exactOptional(),
  expectedHead: digest.exactOptional(),
});
const lookup = z
  .union([
    repositorySelector.extend({
      expected: digest.exactOptional(),
      forPull: z.literal(true).exactOptional(),
    }),
    pullLookup.extend({ expected: pullBinding.exactOptional() }),
    pullLookup.extend({
      fromRepository: pullBinding,
      expectedPull: digest.exactOptional(),
    }),
  ])
  .refine((input) => {
    if (!("expectedHead" in input)) return true;
    const prior =
      "fromRepository" in input ? input.expectedPull : input.expected;
    return Boolean(input.checks && prior);
  });
export const githubInput = z.union([
  z.strictObject({
    visibility: visibility.exactOptional(),
    continuation: digest.exactOptional(),
  }),
  lookup,
]);
const timestamp = z.iso.datetime({ offset: true });
const asciiName = z.string().regex(/^[!-~]+$/);
const owner = z.object({ id, login: asciiName });
const repository = z.object({ id, full_name: asciiName, owner });
const repositoryList = z
  .array(
    z.object({
      id: id.optional(),
      owner: owner.optional(),
      full_name: z
        .string()
        .regex(/^[a-z0-9][a-z0-9-]{0,38}\/(?!\.{1,2}$)[a-z0-9._-]{1,100}$/i)
        .refine((value) => !/www\./i.test(value)),
      private: z.boolean(),
      visibility: visibility.optional(),
      updated_at: timestamp,
    }),
  )
  .max(11);

type ListedRepository = z.infer<typeof repositoryList>[number];
function verifiedRepositories(
  rows: ListedRepository[],
): rows is (ListedRepository & z.infer<typeof repository>)[] {
  const first = rows[0];
  if (!first?.owner) return false;
  const login = first.owner.login.toLowerCase();
  const ids = new Set<number>();
  const names = new Set<string>();
  let previous = Infinity;
  for (const row of rows) {
    const name = row.full_name.toLowerCase();
    const updated = Date.parse(row.updated_at);
    if (
      !row.id ||
      ids.has(row.id) ||
      names.has(name) ||
      !name.startsWith(login + "/") ||
      row.owner?.id !== first.owner.id ||
      row.owner.login.toLowerCase() !== login ||
      !Number.isFinite(updated) ||
      updated > previous
    )
      return false;
    ids.add(row.id);
    names.add(name);
    previous = updated;
  }
  return true;
}

function repositoryIdentity(
  row: z.infer<typeof repository> & { private: boolean },
) {
  // Updates and archiving can change between listing and asking for details.
  return fingerprint([
    row.owner.id,
    row.id,
    row.full_name.toLowerCase(),
    row.private,
  ]);
}

export function repositoryChoices(
  raw: unknown,
  requested?: z.infer<typeof visibility>,
): string[] {
  let rows: ListedRepository[];
  try {
    rows = githubRepositories(raw, requested);
  } catch {
    return [];
  }
  if (!verifiedRepositories(rows)) return [];
  const displayed = rows.slice(0, 5);
  // Never shift positions by skipping an unsupported name.
  if (!displayed.every((row) => isGitHubRepositoryLookup(row.full_name)))
    return [];
  return displayed.map(repositoryIdentity);
}

function repositoryPrefix(
  rows: ListedRepository[],
  requested?: z.infer<typeof visibility>,
) {
  if (rows.length < 6 || !verifiedRepositories(rows)) return;
  // Bind the five displayed rows and the unseen first row of the next page.
  return fingerprint([requested ?? null, rows.slice(0, 6)]);
}

export function repositoryBinding(
  raw: unknown,
  requested?: z.infer<typeof visibility>,
) {
  if (!Array.isArray(raw) || raw.length !== 6) return;
  return repositoryPrefix(githubRepositories(raw, requested), requested);
}

export function githubRepositories(
  raw: unknown,
  requested?: z.infer<typeof visibility>,
  continuation?: string,
) {
  const rows = (continuation ? repositoryList : repositoryList.max(6)).parse(
    raw,
  );
  // Verify the overflow row too. A mixed page cannot establish the selected list.
  for (const row of rows) {
    if (
      (requested && row.visibility !== requested) ||
      (row.visibility && row.private !== (row.visibility === "private"))
    )
      throw Error("Unverified GitHub repository visibility");
  }
  if (!continuation) return rows;
  if (repositoryPrefix(rows, requested) !== continuation)
    throw Error("Unverified GitHub repository continuation");
  return rows.slice(5);
}

const updatedAt = timestamp.refine((value) => Date.parse(value) <= Date.now());
export const repositorySummary = repositorySelector.extend({
  visibility,
  archived: z.boolean(),
  updatedAt,
  pullAccess: pullBinding.exactOptional(),
});
const changeCount = z.int().nonnegative();
const checkLimit = 10;
const noCounts = z.enum(["permission", "unavailable", "incomplete", "none"]);
function boundedCounts(counts: Record<string, number>) {
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  return total > 0 && total <= checkLimit;
}
const checkSummary = z.union([
  noCounts,
  z
    .strictObject({
      passed: changeCount,
      failed: changeCount,
      pending: changeCount,
      other: changeCount,
    })
    .refine(boundedCounts),
]);
const statusSummary = z.union([
  noCounts,
  z
    .strictObject({
      success: changeCount,
      failure: changeCount,
      error: changeCount,
      pending: changeCount,
    })
    .refine(boundedCounts),
]);
// GitHub reports null while computing merge conflicts.
const mergeable = z.boolean().nullable();
export const pullSummary = selector.extend({
  state: z.enum(["open", "draft", "merged", "closed"]),
  mergeable: mergeable.exactOptional(),
  updatedAt,
  binding: pullBinding.exactOptional(),
  headDigest: digest.exactOptional(),
  checks: checkSummary.exactOptional(),
  statuses: statusSummary.exactOptional(),
  changedFiles: changeCount.exactOptional(),
  additions: changeCount.exactOptional(),
  deletions: changeCount.exactOptional(),
});

const api = "https://api.github.com";
const installationPageSize = 30;
const installationLimit = installationPageSize * 2;
const repositoryPageSize = 10;
const selectedRepositoryLimit = repositoryPageSize * 3;
const maxRetryMinutes = 24 * 60;
export const githubRateLimit = z.strictObject({
  rateLimited: z.literal(true),
  retryMinutes: z.int().positive().max(maxRetryMinutes).exactOptional(),
});
export const githubLookupIssue = z.union([
  githubRateLimit,
  z.strictObject({ installationLimit: z.literal(installationLimit) }),
  z.strictObject({
    selectedRepositoryLimit: z.literal(selectedRepositoryLimit),
  }),
  z.strictObject({
    ciStopped: z.enum(["permission", "unverified", "changed"]),
  }),
]);

const page = z.object({
  error: z.never().optional(),
  errors: z.never().optional(),
});
const userPage = page.extend(owner.shape);
const repositoryDetail = page.extend({
  ...repository.shape,
  owner: owner.extend({ type: z.literal("User").optional() }),
  visibility,
  private: z.boolean(),
  archived: z.boolean(),
  updated_at: timestamp,
});
const installation = z.object({
  id,
  account: owner.extend({ type: z.string() }),
  suspended_at: timestamp.nullable(),
  permissions: z.object({
    pull_requests: z.string().optional(),
    checks: z.string().optional().catch(undefined),
    statuses: z.string().optional().catch(undefined),
    metadata: z.string().optional(),
  }),
  repository_selection: z.enum(["all", "selected"]),
});
const collection = page.extend({ total_count: z.int().nonnegative() });
const installations = collection.extend({
  installations: z.array(installation).max(installationPageSize),
});
const repositories = collection.extend({
  repository_selection: z.literal("selected").optional(),
  repositories: z.array(repository).max(repositoryPageSize),
});

// Missing or malformed counts leave the verified status and other counts intact.
const reportedCount = changeCount.optional().catch(undefined);
// Only a full, nonzero Git object ID can support a head comparison.
const headSha = z
  .string()
  .regex(/^[a-f0-9]{40}$/)
  .refine((sha) => sha !== "0".repeat(40));
const detail = page.extend({
  id: id.exactOptional(),
  number: id,
  base: z.object({ repo: repository }),
  head: z
    .object({
      sha: headSha,
      repo: repository.optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
  state: z.enum(["open", "closed"]),
  draft: z.boolean(),
  merged: z.boolean(),
  mergeable: mergeable.optional().catch(undefined),
  closed_at: timestamp.nullable(),
  merged_at: timestamp.nullable(),
  updated_at: timestamp,
  changed_files: reportedCount,
  additions: reportedCount,
  deletions: reportedCount,
});

const boundDetail = detail.extend({
  base: z.object({
    repo: repository.extend({
      private: z.boolean(),
      visibility: visibility.exactOptional(),
    }),
  }),
});

function pullInRepository(data: unknown, identity: string) {
  const row = boundDetail.parse(data);
  const { repo } = row.base;
  if (
    (repo.visibility && repo.private !== (repo.visibility === "private")) ||
    repositoryIdentity(repo) !== identity
  )
    throw Error("GitHub repository changed");
  return row;
}

type Get = (path: string) => Promise<{ data: unknown; link: string | null }>;

const checkPage = collection.extend({
  message: z.never().optional(),
  check_runs: z.array(z.unknown()),
});
const checkIdentity = z.object({ id, head_sha: headSha });
const checkRun = z.union([
  checkIdentity.extend({
    status: z.enum([
      "queued",
      "in_progress",
      "waiting",
      "requested",
      "pending",
    ]),
    conclusion: z.null(),
  }),
  checkIdentity.extend({
    status: z.literal("completed"),
    conclusion: z.enum([
      "success",
      "failure",
      "timed_out",
      "cancelled",
      "skipped",
      "neutral",
      "action_required",
      "stale",
    ]),
  }),
]);

async function readChecks(
  get: Get,
  slug: string,
  sha: string,
): Promise<z.infer<typeof checkSummary>> {
  const { data, link } = await get(
    `/repos/${slug}/commits/${sha}/check-runs?filter=latest&per_page=${checkLimit}`,
  );
  const result = checkPage.safeParse(data);
  if (!result.success) return "unavailable";
  const { total_count: total, check_runs: runs } = result.data;
  if (link !== null || total > checkLimit || total !== runs.length)
    return "incomplete";
  if (!total) return "none";

  // Summarize only a complete page for this head. Never forward names or logs.
  const counts = { passed: 0, failed: 0, pending: 0, other: 0 };
  const seen = new Set<number>();
  for (const row of runs) {
    const run = checkRun.safeParse(row).data;
    if (run?.head_sha !== sha || seen.has(run.id)) return "unavailable";
    seen.add(run.id);
    if (run.conclusion === null) counts.pending++;
    else if (run.conclusion === "success") counts.passed++;
    else if (run.conclusion === "failure" || run.conclusion === "timed_out")
      counts.failed++;
    else counts.other++;
  }
  return counts;
}

const statusPage = collection.extend({
  message: z.never().optional(),
  sha: headSha,
  repository,
  state: z.enum(["success", "failure", "pending"]),
  statuses: z.array(z.unknown()),
});
const commitStatus = z.object({
  id,
  context: z.string().trim().min(1).toLowerCase(),
  state: z.enum(["success", "failure", "error", "pending"]),
});

async function readStatuses(
  get: Get,
  slug: string,
  sha: string,
  repo: z.infer<typeof repository>,
): Promise<z.infer<typeof statusSummary>> {
  // The combined endpoint returns the latest result per context, not its history.
  const { data, link } = await get(
    `/repos/${slug}/commits/${sha}/status?per_page=${checkLimit}`,
  );
  const result = statusPage.safeParse(data).data;
  if (
    result?.sha !== sha ||
    result.repository.id !== repo.id ||
    result.repository.owner.id !== repo.owner.id ||
    result.repository.owner.login.toLowerCase() !==
      repo.owner.login.toLowerCase() ||
    result.repository.full_name.toLowerCase() !== slug.toLowerCase()
  )
    return "unavailable";
  const { total_count: total, statuses, state } = result;
  if (link !== null || total > checkLimit || total !== statuses.length)
    return "incomplete";
  if (!total) return state === "pending" ? "none" : "unavailable";

  const counts = { success: 0, failure: 0, error: 0, pending: 0 };
  const ids = new Set<number>();
  const contexts = new Set<string>();
  for (const row of statuses) {
    const status = commitStatus.safeParse(row).data;
    if (!status) return "unavailable";
    if (ids.has(status.id) || contexts.has(status.context)) return "incomplete";
    ids.add(status.id);
    contexts.add(status.context);
    counts[status.state]++;
  }
  const combined =
    counts.failure || counts.error
      ? "failure"
      : counts.pending
        ? "pending"
        : "success";
  return state === combined ? counts : "unavailable";
}

// Accept only the immediate next page of the same GitHub collection.
function nextPage(
  link: string | null,
  path: string,
  pageSize: number,
  next: number,
) {
  const allowed = [
    path + "?per_page=" + pageSize + "&page=" + next,
    path + "?page=" + next + "&per_page=" + pageSize,
  ];
  let result: string | undefined;
  for (const part of (link ?? "").split(",")) {
    const match = /^<([^<>\s]+)>;\s*rel="(next|prev|first|last)"$/.exec(
      part.trim(),
    );
    if (!match) throw Error("Malformed GitHub pagination");
    if (match[2] !== "next") continue;
    if (result) throw Error("Ambiguous GitHub pagination");
    result = allowed.find((candidate) => api + candidate === match[1]);
    if (!result) throw Error("Unexpected GitHub page");
  }
  if (!result) throw Error("Missing GitHub page");
  return result;
}

async function personalInstallation(
  get: Get,
  user: z.infer<typeof owner>,
  permission: "metadata" | "pull_requests",
) {
  const path = "/user/installations";
  let target = path + "?per_page=" + installationPageSize;
  const login = user.login.toLowerCase();
  const ids = new Set<number>();
  const accounts = new Set<number>();
  const names = new Set<string>();
  let total: number | undefined;
  for (let n = 1; ids.size < installationLimit; n++) {
    const { data, link } = await get(target);
    const list = installations.parse(data);
    total ??= list.total_count;
    if (
      list.total_count !== total ||
      list.installations.length !==
        Math.min(installationPageSize, total - ids.size)
    )
      throw Error("Inconsistent GitHub installations");
    let match: z.infer<typeof installation> | undefined;
    for (const grant of list.installations) {
      const { account } = grant;
      const name = account.login.toLowerCase();
      if (ids.has(grant.id) || accounts.has(account.id) || names.has(name))
        throw Error("Ambiguous GitHub installation");
      ids.add(grant.id);
      accounts.add(account.id);
      names.add(name);
      if (account.id !== user.id && name !== login) continue;
      // Never page past an owner conflict, suspension or denied grant.
      if (
        account.id !== user.id ||
        name !== login ||
        account.type !== "User" ||
        grant.suspended_at !== null ||
        grant.permissions[permission] !== "read"
      )
        throw Error("Unverified GitHub installation");
      match = grant;
    }
    if (match) return match;
    if (ids.size === total) throw Error("Missing GitHub installation");
    target = nextPage(link, path, installationPageSize, n + 1);
  }
  return null;
}

async function selectedRepositoryId(
  get: Get,
  installation: number,
  slug: string,
  sameOwner: (value: z.infer<typeof owner>) => boolean,
) {
  const prefix = slug.slice(0, slug.indexOf("/") + 1);
  const path = "/user/installations/" + installation + "/repositories";
  let target = path + "?per_page=" + repositoryPageSize;
  const ids = new Set<number>();
  const names = new Set<string>();
  let total: number | undefined;
  for (let n = 1; ids.size < selectedRepositoryLimit; n++) {
    const { data, link } = await get(target);
    const list = repositories.parse(data);
    total ??= list.total_count;
    if (
      list.total_count !== total ||
      list.repositories.length !==
        Math.min(repositoryPageSize, total - ids.size)
    )
      throw Error("Inconsistent GitHub selection");
    let selectedId: number | undefined;
    // Check the whole page, including rows after a possible match.
    for (const repo of list.repositories) {
      const name = repo.full_name.toLowerCase();
      if (
        !sameOwner(repo.owner) ||
        !name.startsWith(prefix) ||
        ids.has(repo.id) ||
        names.has(name)
      )
        throw Error("Ambiguous GitHub selection");
      ids.add(repo.id);
      names.add(name);
      if (name === slug) selectedId = repo.id;
    }
    if (selectedId) return selectedId;
    if (ids.size === total) throw Error("Unverified GitHub repository");
    // A full last page alone doesn't prove there are more results.
    target = nextPage(link, path, repositoryPageSize, n + 1);
  }
  return null;
}

// Stop the whole lookup, including pagination. A plain 403 can mean missing
// access. A reset timestamp alone is also present on normal responses.
class GitHubRateLimit extends Error {
  constructor(readonly waitMs: number) {
    super();
  }
}

function rejectResponse({ status, headers }: Response, at: number): never {
  if (status === 429 || status === 403) {
    const exhausted = headers.get("x-ratelimit-remaining") === "0";
    const retry = parseRetryAfter(headers.get("retry-after"), at) ?? 0;
    if (status === 429 || exhausted || retry > 0) {
      const reset = exhausted ? headers.get("x-ratelimit-reset") : null;
      const resetAt =
        reset && /^\d{1,10}$/.test(reset) ? Number(reset) * 1000 : 0;
      throw new GitHubRateLimit(Math.max(retry, resetAt - at));
    }
  }
  throw Error("Unexpected GitHub response");
}

export async function readGitHub(key: string, input: unknown) {
  const request = githubInput.parse(input);
  const exact = "pull" in request || "repository" in request;
  const signal = AbortSignal.timeout(6000);
  const get = async (path: string) => {
    const response = await providerFetch(api + path, {
      method: "GET",
      cache: "no-store",
      redirect: "error",
      signal,
      headers: {
        Authorization: "Bearer " + key,
        Accept: "application/vnd.github+json",
        "Cache-Control": "no-cache",
        "User-Agent": "Hedwigs",
        "X-GitHub-Api-Version": "2026-03-10",
      },
    });
    const failed = response.status !== 200;
    if (failed) void response.body?.cancel().catch(() => undefined);
    const data = failed ? undefined : await readPage(response);
    // Installation checks and wait estimates need a fresh provider clock.
    // A successful repository list has no clock requirement.
    if (!failed && !exact) return { data, link: null };
    const date = response.headers.get("date");
    const at = Date.parse(date ?? "");
    if (
      !Number.isFinite(at) ||
      new Date(at).toUTCString() !== date ||
      Math.abs(Date.now() - at) > 120_000 ||
      !/^0+$/.test(response.headers.get("age") ?? "0")
    )
      throw Error("Unverified GitHub response time");
    if (failed) rejectResponse(response, at);
    return { data, link: response.headers.get("link") };
  };

  try {
    if (exact) return await lookupOwned(get, request);
    // Page two at six per page would skip the first unseen repository.
    // Re-read a bounded prefix to detect changes across the two turns.
    const path =
      "/user/repos?affiliation=owner&sort=updated&direction=desc&per_page=" +
      (request.continuation ? 11 : 6);
    const filter = request.visibility
      ? "&visibility=" + request.visibility
      : "";
    const { data } = await get(path + filter);
    // Unfiltered Corsair callers can consume partial metadata. Chat still
    // validates the whole page before displaying it.
    return request.visibility || request.continuation
      ? githubRepositories(data, request.visibility, request.continuation)
      : z.array(z.unknown()).max(6).parse(data);
  } catch (error) {
    if (!(error instanceof GitHubRateLimit)) throw error;
    const minutes = Math.ceil(error.waitMs / 60_000);
    return {
      rateLimited: true as const,
      ...(minutes > 0 &&
        minutes <= maxRetryMinutes && { retryMinutes: minutes }),
    };
  }
}

async function lookupOwned(get: Get, input: z.infer<typeof lookup>) {
  const target = "pull" in input ? input.pull.repository : input.repository;
  const slug = target.toLowerCase();
  // Public repository visibility alone doesn't prove installation access.
  const user = userPage.parse((await get("/user")).data);
  const login = user.login.toLowerCase();
  if (login !== slug.split("/")[0]) throw Error("Unexpected GitHub user");
  const sameOwner = (value: z.infer<typeof owner>) =>
    value.id === user.id && value.login.toLowerCase() === login;
  const grant = await personalInstallation(
    get,
    user,
    "pull" in input ? "pull_requests" : "metadata",
  );
  if (!grant) return { installationLimit };
  if ("fromRepository" in input && grant.permissions.metadata !== "read")
    throw Error("GitHub metadata access changed");
  // A same-commit check requires the whole original scope. Don't read even
  // the still-authorized half of a pair after a grant is lost.
  if (
    "expectedHead" in input &&
    pullCiSources(input.checks).some(
      (source) => grant.permissions[source] !== "read",
    )
  )
    return { ciStopped: "permission" as const };

  const selectedId =
    grant.repository_selection === "selected"
      ? await selectedRepositoryId(get, grant.id, slug, sameOwner)
      : undefined;
  if (selectedId === null) return { selectedRepositoryLimit };
  const scope = fingerprint([
    user.id,
    grant.id,
    grant.repository_selection,
    selectedId ?? null,
  ]);

  const matches = (repo: z.infer<typeof repository>) =>
    repo.full_name.toLowerCase() === slug &&
    sameOwner(repo.owner) &&
    (selectedId === undefined || repo.id === selectedId);
  if ("repository" in input) {
    const repo = repositoryDetail.parse((await get("/repos/" + target)).data);
    if (
      !matches(repo) ||
      repo.private !== (repo.visibility === "private") ||
      (input.expected && repositoryIdentity(repo) !== input.expected)
    )
      throw Error("Unexpected GitHub repository");
    return repositorySummary.parse({
      repository: repo.full_name,
      visibility: repo.visibility,
      archived: repo.archived,
      updatedAt: repo.updated_at,
      ...(input.forPull &&
        grant.permissions.pull_requests === "read" && {
          pullAccess: { scope, identity: repositoryIdentity(repo) },
        }),
    });
  }

  // Stop before requesting detail if the original installation changed.
  const { pull: request } = input;
  const previous =
    "fromRepository" in input ? input.fromRepository : input.expected;
  if (previous && previous.scope !== scope)
    throw Error("GitHub installation changed");
  const { data } = await get(
    "/repos/" + request.repository + "/pulls/" + request.number,
  );
  const row =
    "fromRepository" in input
      ? pullInRepository(data, input.fromRepository.identity)
      : detail.parse(data);
  // A fork's head may belong to someone else. Bind the base repository.
  const { repo } = row.base;
  if (row.number !== request.number || !matches(repo))
    throw Error("Unexpected GitHub pull request");
  // A slug and PR number can recur after a repository is replaced.
  const binding = row.id
    ? { scope, identity: fingerprint([repo.id, row.id, row.number]) }
    : undefined;
  const expectedPull =
    "fromRepository" in input ? input.expectedPull : input.expected?.identity;
  if (expectedPull && expectedPull !== binding?.identity)
    throw Error("GitHub pull request changed");
  const closed = row.state === "closed";
  if (
    closed !== (row.closed_at !== null) ||
    row.merged !== (row.merged_at !== null) ||
    (row.merged && (!closed || row.draft)) ||
    (row.closed_at && Date.parse(row.closed_at) > Date.parse(row.updated_at)) ||
    (row.merged_at &&
      row.closed_at &&
      Date.parse(row.merged_at) > Date.parse(row.closed_at))
  )
    throw Error("Inconsistent GitHub pull request");
  const summary = pullSummary.parse({
    ...request,
    ...(binding && { binding }),
    ...(!closed && row.mergeable !== undefined && { mergeable: row.mergeable }),
    ...(binding &&
      row.head && {
        headDigest: fingerprint([binding.identity, row.head.sha]),
      }),
    ...(row.changed_files !== undefined && { changedFiles: row.changed_files }),
    ...(row.additions !== undefined && { additions: row.additions }),
    ...(row.deletions !== undefined && { deletions: row.deletions }),
    state: row.merged
      ? "merged"
      : closed
        ? "closed"
        : row.draft
          ? "draft"
          : "open",
    updatedAt: row.updated_at,
  });
  // Both reads share the verified head and deadline. Run serially so a quota
  // response stops the lookup before another request can leave.
  const head =
    binding && row.head?.repo?.id === repo.id && matches(row.head.repo)
      ? row.head
      : undefined;
  if (input.expectedHead) {
    if (!head) return { ciStopped: "unverified" as const };
    if (summary.headDigest !== input.expectedHead)
      return { ciStopped: "changed" as const };
  }
  for (const source of pullCiSources(input.checks)) {
    if (grant.permissions[source] !== "read") summary[source] = "permission";
    else if (!head) summary[source] = "unavailable";
    else if (source === "statuses")
      summary.statuses = await readStatuses(
        get,
        request.repository,
        head.sha,
        repo,
      );
    else summary.checks = await readChecks(get, request.repository, head.sha);
  }
  return summary;
}
