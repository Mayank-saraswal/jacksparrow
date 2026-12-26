import { createHash } from "node:crypto";
import { z } from "zod";
import { isGitHubRepository } from "../../lib/developer-request";
import { readPage } from "./reader-page";

const id = z.int().positive();
const selector = z.strictObject({
  repository: z.string().refine(isGitHubRepository),
  number: id,
});
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const pullBinding = z.strictObject({ scope: digest, identity: digest });
function fingerprint(values: (number | string | null)[]) {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}
export const githubInput = z.union([
  z.strictObject({}),
  z.strictObject({ pull: selector, expected: pullBinding.exactOptional() }),
]);
const timestamp = z.iso.datetime({ offset: true });
export const pullSummary = selector.extend({
  state: z.enum(["open", "draft", "merged", "closed"]),
  updatedAt: timestamp.refine((value) => Date.parse(value) <= Date.now()),
  binding: pullBinding.exactOptional(),
});

const page = z.object({
  error: z.never().optional(),
  errors: z.never().optional(),
});
const asciiName = z.string().regex(/^[!-~]+$/);
const owner = z.object({ id, login: asciiName });
const userPage = page.extend(owner.shape);
const repository = z.object({ id, full_name: asciiName, owner });
function uniqueIds(rows: { id: number }[]) {
  return new Set(rows.map((row) => row.id)).size === rows.length;
}
const installations = page.extend({
  installations: z
    .array(
      z.object({
        id,
        account: owner.extend({ type: z.string() }),
        suspended_at: timestamp.nullable(),
        permissions: z.object({ pull_requests: z.string().optional() }),
        repository_selection: z.enum(["all", "selected"]),
      }),
    )
    .max(30)
    .refine(uniqueIds),
});
const api = "https://api.github.com";
const pageSize = 10;
const pageLimit = 3;
const selectedRepositoryLimit = pageSize * pageLimit;
export const limitedPull = z.strictObject({
  selectedRepositoryLimit: z.literal(selectedRepositoryLimit),
});
const repositories = page.extend({
  total_count: z.int().nonnegative(),
  repository_selection: z.literal("selected").optional(),
  repositories: z.array(repository).max(pageSize),
});

const detail = page.extend({
  id: id.exactOptional(),
  number: id,
  base: z.object({ repo: repository }),
  state: z.enum(["open", "closed"]),
  draft: z.boolean(),
  merged: z.boolean(),
  closed_at: timestamp.nullable(),
  merged_at: timestamp.nullable(),
  updated_at: timestamp,
});

// Authorize only the immediate next page of this installation. The bearer
// token must never be sent to an arbitrary continuation URL.
function nextSelection(link: string | null, path: string, next: number) {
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

async function selectedRepositoryId(
  get: (path: string) => Promise<{ data: unknown; link: string | null }>,
  installation: number,
  slug: string,
  sameOwner: (value: z.infer<typeof owner>) => boolean,
) {
  const prefix = slug.slice(0, slug.indexOf("/") + 1);
  const path = "/user/installations/" + installation + "/repositories";
  let target = path + "?per_page=" + pageSize;
  const ids = new Set<number>();
  const names = new Set<string>();
  let total: number | undefined;
  for (let n = 1; n <= pageLimit; n++) {
    const { data, link } = await get(target);
    const list = repositories.parse(data);
    total ??= list.total_count;
    if (
      list.total_count !== total ||
      list.repositories.length !== Math.min(pageSize, total - ids.size)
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
    if (ids.size === total) break;
    // A full last page alone doesn't prove there are more results.
    target = nextSelection(link, path, n + 1);
    if (n === pageLimit) return null;
  }
  throw Error("Unverified GitHub repository");
}

export async function readGitHubPull(
  key: string,
  pull: z.infer<typeof selector>,
  expected?: z.infer<typeof pullBinding>,
) {
  const request = selector.parse(pull);
  const slug = request.repository.toLowerCase();
  const signal = AbortSignal.timeout(6000);
  const get = async (path: string) => {
    const response = await fetch(api + path, {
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
    const data = await readPage(response);
    // The last change may be old even when the response is current.
    const date = response.headers.get("date");
    const at = Date.parse(date ?? "");
    if (
      !Number.isFinite(at) ||
      new Date(at).toUTCString() !== date ||
      Math.abs(Date.now() - at) > 120_000 ||
      !/^0+$/.test(response.headers.get("age") ?? "0")
    )
      throw Error("Unverified GitHub response time");
    return { data, link: response.headers.get("link") };
  };

  // Public repository visibility alone doesn't prove installation access.
  const user = userPage.parse((await get("/user")).data);
  const login = user.login.toLowerCase();
  if (login !== slug.split("/")[0]) throw Error("Unexpected GitHub user");
  const sameOwner = (value: z.infer<typeof owner>) =>
    value.id === user.id && value.login.toLowerCase() === login;
  const grants = installations.parse(
    (await get("/user/installations?per_page=30")).data,
  );
  const matches = grants.installations.filter(
    ({ account }) =>
      account.id === user.id || account.login.toLowerCase() === login,
  );
  const [grant] = matches;
  if (
    matches.length !== 1 ||
    !grant ||
    !sameOwner(grant.account) ||
    grant.account.type !== "User" ||
    grant.suspended_at !== null ||
    grant.permissions.pull_requests !== "read"
  )
    throw Error("Unverified GitHub installation");

  const selectedId =
    grant.repository_selection === "selected"
      ? await selectedRepositoryId(get, grant.id, slug, sameOwner)
      : undefined;
  if (selectedId === null) return { selectedRepositoryLimit };

  // Stop before requesting detail if the original installation changed.
  const scope = fingerprint([
    user.id,
    grant.id,
    grant.repository_selection,
    selectedId ?? null,
  ]);
  if (expected && expected.scope !== scope)
    throw Error("GitHub installation changed");
  const row = detail.parse(
    (await get("/repos/" + request.repository + "/pulls/" + request.number))
      .data,
  );
  // A fork's head may belong to someone else. Bind the base repository.
  const { repo } = row.base;
  if (
    row.number !== request.number ||
    repo.full_name.toLowerCase() !== slug ||
    !sameOwner(repo.owner) ||
    (selectedId !== undefined && repo.id !== selectedId)
  )
    throw Error("Unexpected GitHub pull request");
  // A slug and PR number can recur after a repository is replaced.
  const binding = row.id
    ? { scope, identity: fingerprint([repo.id, row.id, row.number]) }
    : undefined;
  if (expected && expected.identity !== binding?.identity)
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
  return pullSummary.parse({
    ...request,
    ...(binding && { binding }),
    state: row.merged
      ? "merged"
      : closed
        ? "closed"
        : row.draft
          ? "draft"
          : "open",
    updatedAt: row.updated_at,
  });
}
