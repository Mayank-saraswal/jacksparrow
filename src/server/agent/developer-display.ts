import { z } from "zod";
import {
  developerPrefix,
  isGitHubRepositoryLookup,
  isVercelBranchName,
  isVercelCommitSha,
  isVercelProjectName,
  pullCiSources,
  type DeveloperRecheck,
  type DeveloperRequest,
} from "@/lib/developer-request";
import {
  deploymentSummary,
  latestDeploymentPage,
  singleDeploymentPage,
} from "@/server/plugins/deployment-summary";
import {
  githubRepositories,
  pullSummary,
  repositorySummary,
} from "@/server/plugins/github-pull";
import { label } from "./reader-label";

const name = z.string().trim().min(1).max(1024);
const vercel = z.object({
  error: z.never().optional(),
  deployments: z.array(deploymentSummary).max(6),
  pagination: z.object({ next: z.number().nullish() }).optional(),
});
const railway = z.object({
  // A GraphQL response can include successful partial data alongside errors.
  errors: z.never().optional(),
  data: z.object({
    externalWorkspaces: z.array(
      z.object({
        projects: z.array(z.object({ name })),
      }),
    ),
  }),
});

// PROMOTED persists even when a newer build takes over production traffic.
function promotionNote(
  stage: z.infer<typeof singleDeploymentPage>["verifiedPromotion"],
  hi: boolean,
) {
  switch (stage) {
    case "STAGED":
      return hi
        ? "STAGED · Is build par production traffic nahi aa raha hai."
        : "STAGED · This build isn’t serving production traffic.";
    case "ROLLING":
      return hi
        ? "ROLLING · Production ka kuch traffic is build par aa raha hai."
        : "ROLLING · Vercel reports a partial rollout to production.";
    case "PROMOTED":
      return hi
        ? "PROMOTED · Vercel ne is build ko production mein promote kiya tha. Abhi ka traffic verify nahi hua."
        : "PROMOTED · Vercel promoted this build to production. Current traffic is unverified.";
    default:
      return hi
        ? "Production promotion verify nahi hua."
        : "Production promotion unverified.";
  }
}

const pullHeader = "GitHub · PR `";

function pullChecks(
  { checks, headDigest, binding }: z.infer<typeof pullSummary>,
  hi: boolean,
) {
  if (checks === "permission")
    return hi
      ? "CI dekhne ke liye GitHub App ko Checks ki read permission chahiye."
      : "The GitHub App needs Checks read permission to show CI.";
  if (!checks || checks === "unavailable")
    return hi
      ? "Is PR ke latest commit ke checks verify nahi hue."
      : "I couldn’t verify check runs for the latest PR commit.";
  if (!binding || !headDigest) throw Error("Unverified PR head");
  if (checks === "incomplete")
    return hi
      ? "GitHub se poore CI results nahi mile. Saare checks GitHub par dekho."
      : "The CI results are incomplete. See GitHub for the full list.";
  if (checks === "none")
    return hi
      ? "PR ke latest commit par koi check run nahi mila."
      : "No check runs found for the latest PR commit.";
  const { passed, failed, pending, other } = checks;
  return hi
    ? `PR ke latest commit par checks · ${passed} pass · ${failed} fail · ${pending} pending · ${other} baaki`
    : `Latest PR commit checks · ${passed} passed · ${failed} failed · ${pending} pending · ${other} other`;
}

function pullStatuses(
  { statuses, headDigest, binding }: z.infer<typeof pullSummary>,
  hi: boolean,
) {
  if (statuses === "permission")
    return hi
      ? "GitHub App ko Commit statuses ki read permission chahiye."
      : "The GitHub App needs Commit statuses read permission.";
  if (!statuses || statuses === "unavailable")
    return hi
      ? "Is PR ke latest commit ke statuses verify nahi hue."
      : "I couldn’t verify statuses for the latest PR commit.";
  if (!binding || !headDigest) throw Error("Unverified PR head");
  if (statuses === "incomplete")
    return hi
      ? "Saare commit statuses nahi mile. Poori list GitHub par dekho."
      : "The commit statuses are incomplete. See GitHub for the full list.";
  if (statuses === "none")
    return hi
      ? "PR ke latest commit par koi status nahi mila."
      : "No commit statuses found for the latest PR commit.";
  const { success, failure, error, pending } = statuses;
  return hi
    ? `Commit statuses · ${success} pass · ${failure} fail · ${error} error · ${pending} pending`
    : `Commit statuses · ${success} succeeded · ${failure} failed · ${error} error${error === 1 ? "" : "s"} · ${pending} pending`;
}

// Aggregate counts can't identify the same job across two reads.
function pullCiAnswer(
  pr: z.infer<typeof pullSummary>,
  sources: ReturnType<typeof pullCiSources>,
  question: NonNullable<DeveloperRecheck["ciQuestion"]>,
  hi: boolean,
) {
  let unknown = false;
  let pending = false;
  for (const source of sources) {
    const counts = pr[source];
    if (typeof counts !== "object") {
      unknown = true;
      continue;
    }
    const failures =
      "failed" in counts ? counts.failed : counts.failure + counts.error;
    if (failures > 0)
      return hi
        ? "PR ke latest commit par CI failure hai."
        : "The latest PR commit has a CI failure.";
    if ("other" in counts && counts.other) unknown = true;
    if (counts.pending) pending = true;
  }
  if (!unknown && !pending)
    return hi
      ? "PR ke latest commit par saare requested CI results pass hain."
      : "All requested CI results passed on the latest PR commit.";
  if (question === "allPassed") {
    if (!unknown)
      return hi
        ? "PR ke latest commit par kuch CI results abhi pending hain."
        : "Some requested CI results are still pending on the latest PR commit.";
    return hi
      ? "PR ke latest commit par saare requested CI results pass hue ya nahi, abhi confirm nahi hua."
      : "I can’t confirm that all requested CI results passed on the latest PR commit.";
  }
  return hi
    ? "PR ke latest commit par CI fail ho raha hai ya nahi, abhi confirm nahi hua."
    : "I can’t confirm whether CI is failing on the latest PR commit.";
}

function pullConflicts(
  mergeable: z.infer<typeof pullSummary>["mergeable"],
  hi: boolean,
) {
  // GitHub computes the test merge asynchronously. Branch rules apply separately.
  switch (mergeable) {
    case null:
      return hi
        ? "GitHub abhi merge conflicts check kar raha hai."
        : "GitHub is checking for merge conflicts.";
    case false:
      return hi
        ? "GitHub ko merge conflict mila."
        : "GitHub reports merge conflicts.";
    case true:
      return hi
        ? "GitHub ko merge conflict nahi mila. Reviews aur checks abhi bhi zaroori ho sakte hain."
        : "GitHub reports no merge conflicts. Reviews and checks may still be required.";
    default:
      return hi
        ? "Merge conflicts ka result nahi mila."
        : "Merge conflict status unavailable.";
  }
}

function pullChanges(
  { changedFiles, additions, deletions }: z.infer<typeof pullSummary>,
  hi: boolean,
) {
  if (
    changedFiles === undefined &&
    additions === undefined &&
    deletions === undefined
  )
    return hi ? "Changes ke counts nahi mile" : "Change counts unavailable";

  function count(
    value: number | undefined,
    unit: string,
    verb: string,
    missing: string,
  ) {
    if (value === undefined) return missing;
    return `${value} ${unit}${value === 1 ? "" : "s"} ${verb}`;
  }
  return [
    count(
      changedFiles,
      "file",
      hi ? "badli" : "changed",
      hi ? "File count nahi mila" : "File count unavailable",
    ),
    count(
      additions,
      "line",
      hi ? "judi" : "added",
      hi ? "Additions nahi mile" : "Additions unavailable",
    ),
    count(
      deletions,
      "line",
      hi ? "hati" : "deleted",
      hi ? "Deletions nahi mile" : "Deletions unavailable",
    ),
  ].join(" · ");
}

// This recovers a candidate only. The caller verifies the account-bound reply.
export function displayedPullRepository(
  answer: string,
  number: number,
): string | undefined {
  const prefix = developerPrefix + pullHeader;
  if (!answer.startsWith(prefix) || !Number.isSafeInteger(number) || number < 1)
    return;
  const end = answer.indexOf("#", prefix.length);
  if (end < 0 || !answer.startsWith("#" + number + "` · ", end)) return;
  const repository = answer.slice(prefix.length, end);
  if (isGitHubRepositoryLookup(repository)) return repository;
}

export function developerDisplay(
  request: DeveloperRequest,
  raw: unknown,
  timeZone?: string | null,
  ciQuestion?: DeveloperRecheck["ciQuestion"],
): string {
  const { plugin, hinglish: hi } = request;
  const zone = timeZone ?? "UTC";
  const stamp = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
  let heading: string;
  let rows: string[];
  let more = false;
  if (plugin === "github") {
    if ("pull" in request) {
      const pr = pullSummary.parse(raw);
      if (
        pr.repository !== request.pull.repository ||
        pr.number !== request.pull.number
      )
        throw Error("Unexpected GitHub pull request");
      const state = {
        open: "Open",
        draft: "Draft",
        merged: "Merged",
        closed: hi ? "Closed (merge nahi hua)" : "Closed without merging",
      }[pr.state];
      const header = [
        pullHeader + pr.repository + "#" + pr.number + "`",
        state,
        (hi ? "Aakhri update " : "Last updated ") +
          stamp.format(Date.parse(pr.updatedAt)),
      ].join(" · ");
      const sources = pullCiSources(request.checks);
      if (
        (pr.checks && !sources.includes("checks")) ||
        (pr.statuses && !sources.includes("statuses"))
      )
        throw Error("Unexpected CI results");
      const lines = [header];
      if (ciQuestion && sources.length)
        lines.push(pullCiAnswer(pr, sources, ciQuestion, hi));
      for (const source of sources)
        lines.push(
          source === "checks" ? pullChecks(pr, hi) : pullStatuses(pr, hi),
        );
      lines.push(pullChanges(pr, hi));
      if (pr.state === "open" || pr.state === "draft")
        lines.push(pullConflicts(pr.mergeable, hi));
      return lines.join("\n");
    }
    if ("repository" in request) {
      const repo = repositorySummary.parse(raw);
      if (repo.repository.toLowerCase() !== request.repository.toLowerCase())
        throw Error("Unexpected GitHub repository");
      const archive = hi
        ? repo.archived
          ? "Archive ho chuka hai"
          : "Archive nahi hua hai"
        : repo.archived
          ? "Archived"
          : "Not archived";
      // Build the link from the verified slug. GFM drops trailing underscores
      // from bare URLs unless the path ends with a slash.
      return (
        [
          "GitHub · `" + repo.repository + "`",
          repo.visibility === "private" ? "Private" : "Public",
          archive,
          (hi ? "Aakhri update " : "Last updated ") +
            stamp.format(Date.parse(repo.updatedAt)),
        ].join(" · ") +
        "\n\nhttps://github.com/" +
        repo.repository +
        "/"
      );
    }
    const { visibility } = request;
    const title =
      visibility === "private"
        ? "Private repositories"
        : visibility === "public"
          ? "Public repositories"
          : "Repositories";
    heading = hi
      ? `GitHub · Aapke ${visibility ? visibility + " " : ""}repos · Aakhri update`
      : `GitHub · ${title} you own · Last updated`;
    // Allow only validated owner/repo slugs. Inline code preserves underscores.
    rows = githubRepositories(raw, visibility).map(
      (repo) =>
        "`" +
        repo.full_name +
        "` · " +
        (repo.private ? "Private" : "Public") +
        " · " +
        stamp.format(Date.parse(repo.updated_at)),
    );
  } else if (plugin === "vercel") {
    const { project, state, target, branch, commitSha } = request;
    // Two valid names may differ only past the normal 80-character label limit.
    if (project !== undefined && !isVercelProjectName(project))
      throw Error("Invalid project name");
    if (branch !== undefined && !isVercelBranchName(branch))
      throw Error("Invalid branch name");
    if (commitSha !== undefined && !isVercelCommitSha(commitSha))
      throw Error("Invalid commit SHA");
    const source = [
      "Vercel",
      project && "`" + project + "`",
      branch && "Branch `" + branch + "`",
      commitSha && "Commit `" + commitSha + "`",
      target && (target === "production" ? "Production" : "Preview"),
    ]
      .filter(Boolean)
      .join(" · ");
    const describe = (deployment: z.infer<typeof deploymentSummary>) => {
      // Every row, including the sixth overflow entry, goes through this check.
      if (project !== undefined && deployment.name !== project)
        throw Error("Unexpected deployment project");
      if (target !== undefined && deployment.environment !== target)
        throw Error("Unexpected deployment environment");
      if (branch !== undefined && deployment.verifiedBranch !== branch)
        throw Error("Unexpected deployment branch");
      if (commitSha !== undefined && deployment.verifiedCommitSha !== commitSha)
        throw Error("Unexpected deployment commit");
      // READY alone cannot establish that Vercel promoted a build.
      const traffic =
        target === "production" && deployment.state === "READY"
          ? hi
            ? " (traffic verify nahi hua)"
            : " (traffic unverified)"
          : "";
      return [
        !project && label(deployment.name, hi),
        commitSha &&
          !branch &&
          deployment.verifiedBranch &&
          "Branch `" + deployment.verifiedBranch + "`",
        deployment.state + traffic,
        stamp.format(deployment.created),
      ]
        .filter(Boolean)
        .join(" · ");
    };
    const details = (
      title: string,
      deployment: z.infer<typeof deploymentSummary>,
      ignoredBuildStep: boolean,
    ) => {
      const summary = source + " · " + title + "\n\n" + describe(deployment);
      if (deployment.state !== "CANCELED") return summary;
      if (!ignoredBuildStep)
        return (
          summary +
          (hi
            ? "\n\nCancellation ka reason verify nahi hua."
            : "\n\nI couldn’t verify the reason for cancellation.")
        );
      return (
        summary +
        (hi
          ? "\n\nVercel ne Ignored Build Step ka link diya hai. Is step ka exit code 0 ho toh Vercel build skip karta hai."
          : "\n\nVercel points to the Ignored Build Step. When this step returns exit code 0, Vercel skips the build.")
      );
    };
    if ("deploymentId" in request) {
      const result = singleDeploymentPage.parse(raw);
      if (result.deploymentId !== request.deploymentId)
        throw Error("Unexpected deployment ID");
      const summary = details(
        "Deployment `" + result.deploymentId + "`",
        result.deployment,
        result.ignoredBuildStep,
      );
      return result.deployment.state === "READY" || "checkPromotion" in request
        ? summary + "\n\n" + promotionNote(result.verifiedPromotion, hi)
        : summary;
    }
    if (request.explainLatest) {
      const { deployments, ignoredBuildStep } = latestDeploymentPage.parse(raw);
      const latest = deployments[0];
      if (!latest)
        return hi
          ? source + " par koi deployment nahi mila."
          : "No deployments found on " + source + ".";
      return details(
        hi ? "Sabse naya deployment" : "Latest deployment",
        latest,
        ignoredBuildStep,
      );
    }
    const page = vercel.parse(raw);
    // A mismatched page cannot establish which deployments are missing.
    // Check even the overflow entry before disclosing any project names.
    if (state && page.deployments.some((row) => row.state !== state))
      throw Error("Unexpected deployment state");
    heading = [
      source,
      state ?? "Deployments",
      hi ? "Kab banaye gaye" : "Created",
    ].join(" · ");
    more = page.pagination?.next != null;
    rows = page.deployments.map(describe);
  } else {
    heading = hi
      ? "Railway · Workspaces ke projects"
      : "Railway · Projects across workspaces";
    const projects = railway
      .parse(raw)
      .data.externalWorkspaces.flatMap((w) => w.projects);
    more = projects.length > 5;
    rows = projects.slice(0, 5).map((project) => label(project.name, hi));
  }
  const lines = [heading, ...rows.slice(0, 5).map((row) => "• " + row)];
  if (more || rows.length > 5)
    lines.push(
      hi
        ? "Adhuri list · aur entries ho sakti hain."
        : "Partial list · more entries may be available.",
    );
  else if (!rows.length)
    lines.push(hi ? "Koi entry nahi mili." : "No entries found.");
  return lines.join("\n\n");
}
