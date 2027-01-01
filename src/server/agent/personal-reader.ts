import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { createHash } from "node:crypto";
import {
  ciRecheckCommand,
  developerRecheck,
  developerPrefix,
  developerTurn,
  isGitHubRepositoryLookup,
  pullCiSources,
  type DeveloperRecheck,
  type DeveloperRequest,
  type PullNumber,
  type RepositoryChoice,
  type RepositoryContinuation,
} from "@/lib/developer-request";
import { developerDisplay, displayedPullRepository } from "./developer-display";
import type { MicrosoftRequest } from "@/lib/microsoft-request";
import { getTenant } from "@/server/scale/tenant";
import { db } from "@/server/db";
import { accountKey } from "./binding";
import { cannotScheduleCi, scheduleCiRecheck } from "./ci-recheck";
import {
  deploymentTag,
  previousReply,
  pullTag,
  repositoryPullTag,
  repositoryTag,
} from "./follow-up";
import {
  githubInput,
  githubLookupIssue,
  githubRateLimit,
  pullBinding,
  pullSummary,
  repositoryBinding,
  repositoryChoices,
  repositorySummary,
} from "@/server/plugins/github-pull";
import {
  deploymentSummary,
  latestDeploymentPage,
  latestIdentity,
  vercelInput,
} from "@/server/plugins/deployment-summary";
import type { Identity } from "./goals";
import { microsoftDisplay } from "./microsoft-display";
import { gateTools, temporarilyBusy } from "./policy";

const readers = {
  github: ["githubRepositories", "GitHub"],
  vercel: ["vercelDeployments", "Vercel"],
  railway: ["railwayProjects", "Railway"],
  onedrive: ["oneDriveRoot", "OneDrive"],
  outlookcalendar: ["outlookAgenda", "Outlook Calendar"],
  powerbi: ["powerBIWorkspaces", "Power BI"],
} as const;

function isDeveloperRequest(
  request: MicrosoftRequest | DeveloperRequest,
): request is DeveloperRequest {
  return (
    request.plugin === "github" ||
    request.plugin === "vercel" ||
    request.plugin === "railway"
  );
}

type Question = { id: string; content: string };
const latestSnapshot = latestIdentity.extend({
  created: deploymentSummary.shape.created,
});
type Snapshot = z.infer<typeof latestSnapshot>;
const snapshotDigest = z.string().regex(/^[a-f0-9]{64}$/);
const pullSnapshot = z.strictObject({
  binding: pullBinding,
  updated: z.int().nonnegative(),
  status: snapshotDigest,
  repositoryIdentity: snapshotDigest.optional(),
  headDigest: snapshotDigest.optional(),
  ciDigests: z.array(z.union([snapshotDigest, z.literal("0")])).max(2),
});
type PullSnapshot = z.infer<typeof pullSnapshot>;
const repositoryPage = z.strictObject({
  next: snapshotDigest.optional(),
  choices: z.array(snapshotDigest).max(5),
});
type Comparison = {
  latest?: Snapshot;
  pull?: PullSnapshot;
  pullAccess?: z.infer<typeof pullBinding>;
  repositories?: z.infer<typeof repositoryPage>;
};

export function repositoryRestart(hi: boolean) {
  return hi
    ? "Pichhli GitHub list verify nahi hui. Wahi filter laga kar repos ki list phir se maango."
    : "I couldn’t continue the previous GitHub list. Ask for your repositories again with the same filter.";
}

function repositoryHint(page: z.infer<typeof repositoryPage>, hi: boolean) {
  const hints: string[] = [];
  if (page.choices.length)
    hints.push(
      hi ? "“Pehla GitHub repo dikhao”" : "“Show the first GitHub repo”",
    );
  if (page.next)
    hints.push(
      hi ? "“Agle 5 GitHub repos dikhao”" : "“Show the next 5 GitHub repos”",
    );
  return hi
    ? "15 minute ke andar agle message mein " + hints.join(" ya ") + " likho."
    : "Within 15 minutes, reply with " + hints.join(" or ") + ".";
}

function refreshHint(pull: PullSnapshot | undefined, hi: boolean) {
  // Offer the all-pass question only when every requested source was verified.
  if (pull?.ciDigests.length && !pull.ciDigests.includes("0"))
    return hi
      ? "15 minute ke andar agle message mein “Kya ab sab pass ho gaye?” ya “Dobara check karo” likho. Isi chat mein ek update ke liye “Isi commit ka CI 5 minute baad check karo” likho."
      : "Within 15 minutes, reply with “Did they all pass?” or “Check again”. For one update here, say “Recheck CI on this commit in 5 minutes”.";
  return hi
    ? "15 minute ke andar agle message mein “Dobara check karo” bol sakte ho."
    : "To refresh this status, send “Check again” as your next message within 15 minutes.";
}

function pullStatus(binding: z.infer<typeof pullBinding>, state: string) {
  return createHash("sha256")
    .update(binding.identity)
    .update(state)
    .digest("hex");
}

function ciDigests(
  summary: z.infer<typeof pullSummary>,
  checks: PullNumber["checks"],
) {
  if (!summary.headDigest) return [];
  return pullCiSources(checks).map((source) => {
    const result = summary[source];
    // Leave the slot in place when a read is missing or partial. An empty
    // verified page is comparable and keeps the original single-source digest.
    if (result !== "none" && typeof result !== "object") return "0";
    const values = source === "checks" ? [result, null] : [null, result];
    return createHash("sha256")
      .update(JSON.stringify([summary.headDigest, ...values]))
      .digest("hex");
  });
}

// A number-only lookup inherits the repository's Metadata grant and visibility
// checks. Bind the original PR before fetching check runs or statuses on refresh.
function pullChecks({ pull, pullAccess }: Comparison) {
  if (pull?.repositoryIdentity)
    return {
      expectedPull: pull.binding.identity,
      fromRepository: {
        scope: pull.binding.scope,
        identity: pull.repositoryIdentity,
      },
    };
  if (pullAccess) return { fromRepository: pullAccess };
  if (pull) return { expected: pull.binding };
}

function comparePull(
  before: PullSnapshot,
  after: PullSnapshot,
  hi: boolean,
  checks: PullNumber["checks"],
) {
  if (
    before.binding.scope !== after.binding.scope ||
    before.binding.identity !== after.binding.identity ||
    after.updated < before.updated
  )
    return;
  const statusChanged = before.status !== after.status;
  const headChanged =
    before.headDigest && after.headDigest
      ? before.headDigest !== after.headDigest
      : undefined;
  // A tied PR timestamp cannot establish a state or head change. CI can
  // finish independently on the same commit.
  if (
    (after.updated === before.updated && (statusChanged || headChanged)) ||
    (statusChanged && before.status === pullStatus(before.binding, "merged"))
  )
    return;
  const changed = hi ? "badal gaya" : "changed";
  const same = hi ? "wahi hai" : "unchanged";
  const status = "PR Status " + (statusChanged ? changed : same);
  if (headChanged === undefined) return status;
  const comparison =
    status + " · Latest commit " + (headChanged ? changed : same);
  if (headChanged) return comparison;
  const lines = [comparison];
  for (const [i, source] of pullCiSources(checks).entries()) {
    const prior = before.ciDigests[i];
    const current = after.ciDigests[i];
    if (!prior || !current || prior === "0" || current === "0") continue;
    const label =
      source === "statuses" ? "Commit status counts" : "CI check counts";
    const delta =
      prior === current
        ? hi
          ? "wahi hain"
          : "unchanged"
        : hi
          ? "badal gaye"
          : "changed";
    lines.push(label + " " + delta);
  }
  return lines.join("\n");
}

function compareLatest(before: Snapshot, after: Snapshot, hi: boolean) {
  if (before.project !== after.project) return;
  if (before.deployment === after.deployment) {
    if (before.created !== after.created) return;
    return hi ? "Wahi deployment" : "Same deployment";
  }
  if (after.created > before.created)
    return hi ? "Naya deployment" : "Newer deployment";
  return hi ? "Alag deployment" : "Different deployment";
}

// Keep names out of the cursor. The first repository digest binds pagination
// (0 if unavailable), followed by one identity per displayed choice.
function cursorFields({
  latest,
  pull,
  repositories,
  pullAccess,
}: Comparison): [string, ...(string | number)[]] {
  if (pullAccess)
    return [repositoryPullTag, pullAccess.scope, pullAccess.identity];
  if (repositories)
    return [repositoryTag, repositories.next ?? "0", ...repositories.choices];
  if (pull)
    return [
      pullTag,
      pull.updated,
      pull.binding.scope,
      pull.binding.identity,
      pull.status,
      // Keep the repository slot distinct from the optional head. Older
      // status-only cursors end at status or repositoryIdentity.
      ...(pull.repositoryIdentity || pull.headDigest
        ? [pull.repositoryIdentity ?? "0"]
        : []),
      ...(pull.headDigest ? [pull.headDigest] : []),
      ...pull.ciDigests,
    ];
  if (latest)
    return [deploymentTag, latest.created, latest.project, latest.deployment];
  return [deploymentTag];
}

function developerCursor(
  at: number,
  question: Question,
  answer: string,
  account: string,
  snapshot: Comparison,
) {
  const [tag, ...fields] = cursorFields(snapshot);
  const comparison = fields.length ? ":" + fields.join(":") : "";
  const digest = createHash("sha256")
    .update(
      JSON.stringify([at, question.id, question.content, answer, account]),
    )
    .update(comparison)
    .digest("hex");
  return tag + at + ":" + digest + comparison;
}

function previousProvider(
  last: Awaited<ReturnType<typeof previousReply>>,
  request: ReturnType<typeof developerTurn>,
) {
  if (last?.cursor?.startsWith(pullTag)) return "github";
  if (last?.cursor?.startsWith(deploymentTag)) return "vercel";
  if (last?.role !== "assistant" || !last.content.startsWith(developerPrefix))
    return;
  // Without a cursor this can only choose a hint. Repository names inside
  // ordinary lists cannot turn a later message into a provider lookup.
  if (request && ("pull" in request || "pullNumber" in request))
    return "github";
  if (request && "plugin" in request && request.plugin === "vercel")
    return "vercel";
  const retry = developerRecheck(last.requestContent ?? "");
  if (retry)
    return (
      retry.explicit ??
      (last.content.startsWith(developerPrefix + "GitHub")
        ? "github"
        : "vercel")
    );
}

type DeveloperFollowUp =
  | DeveloperRecheck
  | RepositoryContinuation
  | RepositoryChoice
  | PullNumber;

function followUpRequest(
  prior: ReturnType<typeof developerTurn>,
  answer: string,
  followUp: DeveloperFollowUp,
): DeveloperRequest | undefined {
  if (!prior) return;
  if ("pullNumber" in prior && "explicit" in followUp) {
    const repository = displayedPullRepository(answer, prior.pullNumber);
    if (!repository) return;
    return {
      plugin: "github",
      hinglish: followUp.hinglish,
      pull: { repository, number: prior.pullNumber },
      ...(prior.checks && { checks: prior.checks }),
    };
  }
  if ("pullNumber" in followUp) {
    if (!("repository" in prior || "repositoryPosition" in prior)) return;
    // Both lookup paths produce a canonical link. The account-bound cursor
    // must verify the whole answer before this candidate can reach GitHub.
    const repository = /^https:\/\/github\.com\/(\S+)\/$/m.exec(answer)?.[1];
    if (!repository || !isGitHubRepositoryLookup(repository)) return;
    return {
      plugin: "github",
      hinglish: followUp.hinglish,
      pull: { repository, number: followUp.pullNumber },
      ...(followUp.checks && { checks: followUp.checks }),
    };
  }
  // A second page supports choices on that page, never another page fetch.
  if ("repositoryPosition" in followUp && "moreRepositories" in prior)
    return { plugin: "github", hinglish: followUp.hinglish };
  if ("plugin" in prior) return prior;
}

function ciSource(checks: PullNumber["checks"], hi: boolean) {
  if (checks === "both")
    return hi
      ? "CI checks aur commit statuses"
      : "CI checks and commit statuses";
  return checks === "statuses" ? "commit statuses" : "CI checks";
}

function pullRestart(hi: boolean, request?: PullNumber) {
  if (request?.checks) {
    const ci = ciSource(request.checks, hi);
    return hi
      ? `GitHub PR check nahi kiya. Repo ke saath phir poochho, jaise “GitHub PR owner/repo#${request.pullNumber} ke ${ci} dikhao”.`
      : `GitHub PR wasn’t checked. Include the repository, for example “Show ${ci} for GitHub PR owner/repo#${request.pullNumber}”.`;
  }
  return hi
    ? "GitHub PR check nahi kiya. Repo aur PR number ke saath phir poochho, jaise “Mere GitHub PR owner/repo#42 ka status batao”."
    : "GitHub PR wasn’t checked. Include the repository and PR number, for example “Show my GitHub PR owner/repo#42”.";
}

// Anchor the worker to the consent turn, even after more messages arrive.
// The original question and account must still verify against the spent cursor.
export async function readScheduledCi(
  identity: Identity & { conversationId: string },
  incomingId: string,
  cursor: string,
) {
  const consent = await db.chatMessage.findFirst({
    where: {
      id: incomingId,
      role: "user",
      conversationId: identity.conversationId,
      conversation: {
        userId: identity.userId,
        workspace: null,
        NOT: { title: { startsWith: "channel:" } },
      },
    },
    select: { content: true },
  });
  const command = consent && ciRecheckCommand(consent.content);
  if (!command || !("minutes" in command) || !cursor.startsWith(pullTag)) return;
  const result = await recheckDeveloper(identity, incomingId, {
    hinglish: command.hinglish,
    timed: { cursor },
  });
  if (typeof result === "string") return result;
}

export async function recheckDeveloper(
  identity: Identity & { conversationId: string },
  incoming: string | Question,
  intent:
    | DeveloperFollowUp
    | { hinglish: boolean; timed: { minutes: number } | { cursor: string } },
) {
  const { hinglish } = intent;
  const timed = "timed" in intent ? intent.timed : undefined;
  const followUp: DeveloperFollowUp =
    "timed" in intent
      ? {
          hinglish,
          explicit: "github",
          sameCommit: true,
          ciQuestion: "allPassed",
        }
      : intent;
  const byNumber = "pullNumber" in followUp;
  const choosing = "repositoryPosition" in followUp;
  const fromList = "moreRepositories" in followUp || choosing;
  const explicit = fromList || byNumber ? "github" : followUp.explicit;
  const { userId, conversationId } = identity;
  const incomingId = typeof incoming === "string" ? incoming : incoming.id;
  const last = await previousReply(db, userId, conversationId, incomingId);
  const waking = timed && "cursor" in timed;
  if (waking && (last?.role !== "assistant" || last.cursor !== null)) return;
  const cursor = waking ? timed.cursor : last?.cursor;
  const prior = last?.requestContent ?? "";
  const priorTurn = developerTurn(prior);
  const request = followUpRequest(priorTurn, last?.content ?? "", followUp);
  const { ciQuestion, sameCommit } = "explicit" in followUp ? followUp : {};
  let retry = byNumber ? followUp : undefined;
  if (ciQuestion) {
    // Neither question can select a provider or add CI to a plain PR read.
    if (!request || !("pull" in request) || !request.checks) return;
    retry = {
      hinglish,
      checks: request.checks,
      pullNumber: request.pull.number,
    };
  }
  const provider = explicit ?? previousProvider(last, priorTurn);
  if (!provider) return;
  const tag = byNumber
    ? repositoryPullTag
    : fromList
      ? repositoryTag
      : provider === "github"
        ? pullTag
        : deploymentTag;
  const missing =
    timed && !waking
      ? cannotScheduleCi(hinglish)
      : fromList
        ? repositoryRestart(hinglish)
        : provider === "github"
          ? pullRestart(hinglish, retry)
          : hinglish
            ? "Vercel check nahi kiya. Apni deployment ki ID daal kar poochho “Mera Vercel deployment dpl_Example ka status batao”."
            : "I didn’t check Vercel. Use your deployment ID in “Show my Vercel deployment dpl_Example”.";
  if (
    !last ||
    (!waking && last.expired) ||
    !cursor?.startsWith(tag) ||
    !last.requestId ||
    request?.plugin !== provider ||
    (provider === "github" && !fromList && !("pull" in request))
  )
    return missing;
  const [stamp, , ...comparison] = cursor.slice(tag.length).split(":");
  const at = Number(stamp);
  const age = Date.now() - at;
  // The interactive window applies at consent. The task has its own expiry.
  if (!Number.isSafeInteger(at) || age < 0 || (!waking && age >= 15 * 60_000))
    return missing;
  let latest: Snapshot | undefined;
  let pull: PullSnapshot | undefined;
  let pullAccess: Comparison["pullAccess"];
  let repositories: Comparison["repositories"];
  if (byNumber) {
    const [scope, identity] = comparison;
    pullAccess = pullBinding.safeParse({ scope, identity }).data;
    if (!pullAccess) return missing;
  } else if (fromList) {
    if (
      request.plugin !== "github" ||
      "pull" in request ||
      "repository" in request
    )
      return missing;
    const [next, ...choices] = comparison;
    repositories = repositoryPage.safeParse({
      next: next === "0" ? undefined : next,
      choices,
    }).data;
    if (!repositories || (!choosing && !repositories.next)) return missing;
  } else if ("pull" in request) {
    const [
      updated,
      scope,
      identity,
      status,
      repository,
      headDigest,
      ...ciDigests
    ] = comparison;
    const repositoryIdentity = repository === "0" ? undefined : repository;
    // Never downgrade a number-only lookup to an ordinary PR recheck.
    if (
      Boolean(repositoryIdentity) !==
      Boolean(priorTurn && "pullNumber" in priorTurn)
    )
      return missing;
    pull = pullSnapshot.safeParse({
      updated: Number(updated),
      binding: { scope, identity },
      status,
      repositoryIdentity,
      headDigest,
      ciDigests,
    }).data;
    if (!pull) return missing;
    // Same-commit questions need every original source to be verified.
    // Ordinary latest-commit questions can recover from a partial read.
    if (
      ciQuestion &&
      (!pull.headDigest ||
        pull.ciDigests.length !== pullCiSources(request.checks).length ||
        !pull.ciDigests.some((digest) => digest !== "0") ||
        (sameCommit && pull.ciDigests.includes("0")))
    )
      return missing;
  } else if (!request.deploymentId) {
    // “That deployment” must never silently switch to a different build.
    if (explicit || !request.explainLatest || !request.project) return missing;
    const [created, project, deployment] = comparison;
    latest = latestSnapshot.safeParse({
      created: Number(created),
      project,
      deployment,
    }).data;
    if (!latest) return missing;
  }
  const account = await accountKey(userId, request.plugin).catch(() => null);
  const question = { id: last.requestId, content: prior };
  if (
    !account ||
    cursor !==
      developerCursor(at, question, last.content, account, {
        latest,
        pull,
        pullAccess,
        repositories,
      })
  )
    return missing;
  if (timed) {
    if (!pull || !("pull" in request) || !request.checks) return missing;
    if ("minutes" in timed)
      return scheduleCiRecheck(
        identity,
        incomingId,
        { id: last.id, cursor },
        timed.minutes,
        hinglish,
      );
    return readPersonalList(
      identity,
      { ...request, hinglish },
      { account, pull, ciQuestion, sameCommit },
    );
  }
  // Two overlapping requests may see the same reply. Only one can claim it.
  const claimed = await db.chatMessage.updateMany({
    where: {
      id: last.id,
      conversationId,
      role: "assistant",
      summaryAfterId: cursor,
    },
    data: { summaryAfterId: null },
  });
  if (!claimed.count) return missing;
  const nextQuestion = typeof incoming === "string" ? undefined : incoming;
  if (choosing) {
    // Use only the account-bound assistant reply verified above. Re-listing
    // by update time could silently select another repository.
    const index = followUp.repositoryPosition - 1;
    const expected = repositories?.choices[index];
    const rows = [
      ...last.content.matchAll(/^• `([^`\n]+)` · (?:Private|Public) · /gm),
    ];
    const repository = rows[index]?.[1];
    if (
      !expected ||
      rows.length !== repositories?.choices.length ||
      !repository ||
      !isGitHubRepositoryLookup(repository)
    )
      return missing;
    return readPersonalList(
      identity,
      { plugin: "github", repository, hinglish },
      { account, expected, question: nextQuestion },
    );
  }
  return readPersonalList(
    identity,
    { ...request, hinglish },
    {
      account,
      latest,
      pull,
      pullAccess,
      repositories,
      ciQuestion,
      sameCommit,
      question: nextQuestion,
    },
  );
}

// Bind just the named reader to this turn. The model and background reports
// never receive these tools, their responses or a choice of accounts.
export async function readPersonalList(
  { userId, workspace, timeZone }: Identity,
  request: MicrosoftRequest | DeveloperRequest,
  source:
    | Question
    | ({
        account: string;
        expected?: string;
        question?: Question;
      } & Comparison &
        Pick<DeveloperRecheck, "ciQuestion" | "sameCommit">),
) {
  const { plugin, hinglish, ...filters } = request;
  const [listName, label] = readers[plugin];
  const singleRepo = "repository" in request;
  const name = singleRepo
    ? "githubRepository"
    : "pull" in request
      ? "githubPullRequest"
      : listName;
  const sameCommit = "account" in source && source.sameCommit;
  const issueSchema =
    singleRepo || "pull" in request
      ? githubLookupIssue
      : plugin === "github"
        ? githubRateLimit
        : undefined;
  const connectionError = hinglish
    ? label +
      " ka data verify nahi hua. Web par Connectors mein connection check karo."
    : "I couldn’t verify " +
      label +
      " data. Check the connection under Connectors on the web.";
  const continuation =
    "account" in source ? source.repositories?.next : undefined;
  const unavailable = continuation
    ? repositoryRestart(hinglish)
    : singleRepo
      ? hinglish
        ? "GitHub repo verify nahi hua. Owner aur repo ka naam, GitHub App ka access aur web par Connectors check karo."
        : "I couldn’t verify that GitHub repository. Check the owner and name, GitHub App access and your connection under Connectors."
      : "pull" in request
        ? hinglish
          ? "GitHub PR verify nahi hua. Repo, PR number, GitHub App ki read permission aur web par Connectors check karo."
          : "GitHub PR status unavailable. Check the repository, PR number, GitHub App read access and your connection under Connectors."
        : connectionError;
  if (workspace) return unavailable;

  const reader = tool({
    inputSchema: z.strictObject({}),
    execute: async () => {
      const tenant = getTenant(userId);
      if (isDeveloperRequest(request)) {
        const raw =
          request.plugin === "vercel"
            ? await tenant.vercel.api.items.list(vercelInput.parse(filters))
            : request.plugin === "github"
              ? await tenant.github.api.items.list(
                  githubInput.parse({
                    ...filters,
                    ...(continuation && { continuation }),
                    ...(singleRepo && { forPull: true }),
                    ...(singleRepo &&
                      "expected" in source && { expected: source.expected }),
                    ...("pull" in request &&
                      "account" in source &&
                      pullChecks(source)),
                    ...(sameCommit && {
                      expectedHead: source.pull?.headDigest,
                    }),
                  }),
                )
              : await tenant.railway.api.items.list({});
        if (issueSchema?.safeParse(raw).success) return raw;
        const text = developerDisplay(
          request,
          raw,
          timeZone,
          "account" in source ? source.ciQuestion : undefined,
        );
        if (singleRepo)
          return { text, pullAccess: repositorySummary.parse(raw).pullAccess };
        if (request.plugin === "github" && !("pull" in request)) {
          const next = continuation
            ? undefined
            : repositoryBinding(raw, request.visibility);
          const choices = repositoryChoices(raw, request.visibility);
          const end = continuation && Array.isArray(raw) && raw.length > 5;
          return {
            text: end
              ? text +
                "\n\n" +
                (hinglish
                  ? "Pehle 10 ke baad ke repos GitHub par dekho."
                  : "For repositories beyond the first 10, open GitHub.")
              : text,
            repositories:
              next || choices.length ? { next, choices } : undefined,
          };
        }
        if ("pull" in request) {
          const summary = pullSummary.parse(raw);
          const { binding, state, updatedAt, headDigest } = summary;
          if (
            sameCommit &&
            (!headDigest || headDigest !== source.pull?.headDigest)
          )
            throw Error("GitHub commit changed");
          const access = "account" in source ? source.pullAccess : undefined;
          if (binding && access && binding.scope !== access.scope)
            throw Error("GitHub installation changed");
          if (binding)
            return {
              text,
              pull: {
                binding,
                updated: Date.parse(updatedAt),
                status: pullStatus(binding, state),
                repositoryIdentity: access?.identity,
                headDigest,
                ciDigests: ciDigests(summary, request.checks),
              },
            };
        }
        if (request.explainLatest && request.project) {
          const { identity, deployments } = latestDeploymentPage.parse(raw);
          if (identity && deployments[0])
            return {
              text,
              latest: { ...identity, created: deployments[0].created },
            };
        }
        return { text };
      }
      const now = new Date();
      const raw =
        request.plugin === "outlookcalendar"
          ? await tenant.outlookcalendar.api.items.list({
              startDateTime: now.toISOString(),
              endDateTime: new Date(+now + 86_400_000).toISOString(),
            })
          : await tenant[request.plugin].api.items.list({});
      return { text: microsoftDisplay(request, raw, now, timeZone) };
    },
  });
  const recheckable =
    request.plugin === "github" ||
    (request.plugin === "vercel" &&
      (request.deploymentId ?? (request.explainLatest && request.project)));
  const account = recheckable
    ? "account" in source
      ? source.account
      : await accountKey(userId, plugin).catch(() => null)
    : undefined;
  if (account === null) return unavailable;
  const allowed = gateTools(
    { [name]: reader },
    userId,
    null,
    true,
    account ? { [plugin]: account } : undefined,
  );
  const result: unknown = await allowed[name]?.execute?.(
    {},
    { toolCallId: name, messages: [] },
  );
  if (temporarilyBusy(result)) {
    const sourceName = "pull" in request ? "GitHub PR" : label;
    return hinglish
      ? sourceName + " abhi busy hai. Thodi der baad phir poochho."
      : sourceName + " is busy. Please try again later.";
  }
  // Only report stopped reads after the account check. No recheck is issued.
  const bound = issueSchema?.safeParse(result).data;
  if (bound) {
    if ("ciStopped" in bound) {
      if (!sameCommit) return unavailable;
      if (bound.ciStopped === "changed")
        return hinglish
          ? "PR ka commit badal gaya. Naye commit ke CI results nahi padhe. Latest results ke liye PR link ke saath phir poochho."
          : "The PR moved to a different commit. I didn’t read its CI results. Ask again with the PR link to check the latest commit.";
      if (bound.ciStopped === "permission")
        return hinglish
          ? "CI ki read permission badal gayi. Koi CI result nahi padha. GitHub App ka access check karo."
          : "CI read access changed. I didn’t read any CI results. Check the GitHub App permissions.";
      return hinglish
        ? "Usi repo ka commit verify nahi hua. CI results nahi padhe."
        : "I couldn’t verify the commit in that repository. I didn’t read any CI results.";
    }
    if ("rateLimited" in bound) {
      const minutes = bound.retryMinutes;
      const pull = "pull" in request;
      const ci = pull && request.checks && ciSource(request.checks, hinglish);
      if (hinglish) {
        const when = minutes
          ? `Kam se kam ${minutes} minute baad`
          : "Baad mein";
        if (singleRepo)
          return `GitHub ki rate limit ki wajah se repo verify nahi hua. ${when} owner aur repo ke naam ke saath phir se poochho.`;
        if (ci)
          return `GitHub ki rate limit ki wajah se ${ci} verify nahi hue. ${when} PR link ke saath ${ci} phir se maango.`;
        return pull
          ? `GitHub ki rate limit ki wajah se PR ka status verify nahi hua. ${when} PR link ke saath status phir se poochho.`
          : `GitHub ki rate limit ki wajah se repos nahi dikh paaye. ${when} repos ki list phir se maango.`;
      }
      const when = minutes
        ? `after at least ${minutes} minute${minutes === 1 ? "" : "s"}`
        : "later";
      if (singleRepo)
        return `GitHub’s rate limit prevented me from checking that repository. Ask again ${when} with the owner and repository name.`;
      if (ci)
        return `GitHub’s rate limit prevented me from verifying ${ci}. Ask for ${ci} again ${when} with the PR link.`;
      return pull
        ? `GitHub’s rate limit prevented me from checking the PR. Ask for the status again ${when} with the PR link.`
        : `GitHub’s rate limit prevented me from listing your repositories. Ask for the list again ${when}.`;
    }
    if (hinglish) {
      const checked =
        "installationLimit" in bound
          ? `pehli ${bound.installationLimit} GitHub App installations check hui`
          : `pehle ${bound.selectedRepositoryLimit} selected repos check hue`;
      return `GitHub ${singleRepo ? "repo" : "PR ka status"} verify nahi hua. Sirf ${checked}. ${singleRepo ? "Repo" : "PR"} seedha GitHub par dekho.`;
    }
    const checked =
      "installationLimit" in bound
        ? `${bound.installationLimit} GitHub App installations`
        : `${bound.selectedRepositoryLimit} selected repositories`;
    return `GitHub ${singleRepo ? "repository" : "PR status"} unverified. I checked only the first ${checked}. Check the ${singleRepo ? "repository" : "PR"} directly on GitHub.`;
  }
  const verified = z
    .strictObject({
      text: z.string().min(1),
      latest: latestSnapshot.optional(),
      pull: pullSnapshot.optional(),
      pullAccess: pullBinding.optional(),
      repositories: repositoryPage.optional(),
    })
    .safeParse(result);
  if (!verified.success) return unavailable;
  const {
    text: answer,
    latest,
    pull,
    repositories,
    pullAccess,
  } = verified.data;
  if ("account" in source && !repositories && !pullAccess) {
    if (source.pull) {
      const change =
        pull &&
        "pull" in request &&
        comparePull(source.pull, pull, hinglish, request.checks);
      if (!change) return unavailable;
      // The next line shows fresh PR totals, independent of the comparison.
      const [header, ...details] = answer.split("\n");
      return [header + " · " + change, ...details].join("\n");
    }
    if (source.latest) {
      const label = latest && compareLatest(source.latest, latest, hinglish);
      return label ? label + " · " + answer : unavailable;
    }
    if (!pull?.repositoryIdentity) return answer;
  }
  const question = "account" in source ? source.question : source;
  if (
    !account ||
    !question ||
    (!repositories &&
      !pullAccess &&
      !pull &&
      !latest &&
      !("deploymentId" in request && request.deploymentId))
  )
    return answer;
  const text =
    answer +
    "\n\n" +
    (pullAccess
      ? hinglish
        ? "15 minute ke andar agle message mein apna PR number daal kar poochho, jaise “GitHub PR #42 ka status batao”."
        : "To check a PR here, use its number in your next message within 15 minutes, for example “Show GitHub PR #42”."
      : repositories
        ? repositoryHint(repositories, hinglish)
        : latest
          ? hinglish
            ? "Latest deployment ke liye 15 minute ke andar agle message mein “Dobara check karo” likho."
            : "To compare the latest deployment, send “Check again” as your next message within 15 minutes."
          : refreshHint(pull, hinglish));
  return {
    text,
    cursor: developerCursor(
      Date.now(),
      question,
      developerPrefix + text,
      account,
      { latest, pull, repositories, pullAccess },
    ),
  };
}
