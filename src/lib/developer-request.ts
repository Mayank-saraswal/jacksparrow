import { parseReleaseRequest, releaseStatusRequest } from "./release-request";

export const developerPrefix = "Developer · ";
export const ciRecheckKind = "github_ci";
export const vercelDeploymentIdPattern = /^dpl_[A-Za-z0-9]{1,100}$/;
export const deploymentTargets = ["production", "preview"] as const;
export const deploymentStates = [
  "BUILDING",
  "READY",
  "ERROR",
  "INITIALIZING",
  "QUEUED",
  "CANCELED",
  "BLOCKED",
] as const;
type ListProvider =
  | { plugin: "github" | "railway" | "vercel"; visibility?: never }
  | { plugin: "github"; visibility: "public" | "private" };
type ListRequest =
  | (ListProvider & {
      hinglish: boolean;
      deploymentId?: never;
      project?: never;
      branch?: never;
      commitSha?: never;
      target?: never;
      state?: never;
      explainLatest?: never;
    })
  | {
      plugin: "vercel";
      hinglish: boolean;
      deploymentId?: never;
      project?: string;
      branch?: string;
      commitSha?: string;
      target?: (typeof deploymentTargets)[number];
      state?: (typeof deploymentStates)[number];
      explainLatest?: never;
    }
  | {
      plugin: "vercel";
      hinglish: boolean;
      deploymentId?: never;
      project?: string;
      branch?: string;
      commitSha?: string;
      target?: (typeof deploymentTargets)[number];
      state?: never;
      explainLatest: true;
    };
type PullChecks = true | "statuses" | "both";

// The order also defines the comparison slots on a personal recheck.
export function pullCiSources(checks?: PullChecks): ("checks" | "statuses")[] {
  if (checks === "both") return ["checks", "statuses"];
  if (checks === "statuses") return ["statuses"];
  return checks === true ? ["checks"] : [];
}

export type DeveloperRequest =
  | ListRequest
  | ({
      plugin: "github";
      hinglish: boolean;
      deploymentId?: never;
      project?: never;
      branch?: never;
      commitSha?: never;
      target?: never;
      state?: never;
      explainLatest?: never;
    } & (
      | { pull: { repository: string; number: number }; checks?: PullChecks }
      | { repository: string }
    ))
  | {
      plugin: "vercel";
      hinglish: boolean;
      deploymentId: string;
      checkPromotion?: true;
      project?: string;
      branch?: never;
      commitSha?: never;
      target?: never;
      state?: never;
      explainLatest?: never;
    };

function deploymentRequest(
  subject: string,
  hinglish: boolean,
  latest = false,
): ListRequest | undefined {
  const words = hinglish
    ? subject.replace(/\bvercel k[ei] /, "vercel ")
    : subject;
  const parts = words.split(" ");
  if (parts.pop() !== (latest ? "deployment" : "deployments")) return;
  // Consume one provider and at most one target. Duplicate or conflicting
  // selectors remain in the phrase and cannot be mistaken for a state.
  const provider = parts.indexOf("vercel");
  if (provider < 0 || parts.length > 3) return;
  parts.splice(provider, 1);
  const target = deploymentTargets.find((value) => parts.includes(value));
  if (target) parts.splice(parts.indexOf(target), 1);
  const read = {
    plugin: "vercel",
    hinglish,
    ...(target && { target }),
  } as const;
  // Filtering to CANCELED could select an older deployment.
  if (latest)
    return parts.length ? undefined : { ...read, explainLatest: true };
  if (!parts.length) return read;
  const [word] = parts;
  if (parts.length !== 1 || !word) return;
  const canonical =
    word === "failed"
      ? "ERROR"
      : word === "cancelled"
        ? "CANCELED"
        : word.toUpperCase();
  const state = deploymentStates.find((value) => value === canonical);
  if (state) return { ...read, state };
}

// Validate the original ASCII spelling before any case-insensitive comparison.
export function isGitHubRepository(value: string): boolean {
  return (
    /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}\/[a-z0-9._-]{1,100}$/i.test(
      value,
    ) && !/www\.|\.\.|\.$/i.test(value)
  );
}

export function isGitHubRepositoryLookup(value: string): boolean {
  return isGitHubRepository(value) && !/\.git$/i.test(value);
}

// The API also accepts project IDs. Only pass explicit, URL-free names.
export function isVercelProjectName(value: string): boolean {
  return (
    value.length <= 100 &&
    !value.startsWith("prj_") &&
    /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(value)
  );
}

// Accept a conservative subset of short Git branch names. Never normalize a
// full ref, a link or a different spelling into a branch the user didn't name.
export function isVercelBranchName(value: string): boolean {
  return (
    value.length <= 100 &&
    value !== "HEAD" &&
    !value.startsWith("refs/") &&
    !value.includes("..") &&
    !/^(?:www\.|[^/]+\.[a-z]{2,}\/)/i.test(value) &&
    value
      .split("/")
      .every(
        (part) =>
          /^[A-Za-z0-9](?:[A-Za-z0-9_.-]*[A-Za-z0-9])?$/.test(part) &&
          !part.endsWith(".lock"),
      )
  );
}

// Git uses the all-zero object ID to indicate an absent ref.
export function isVercelCommitSha(value: string): boolean {
  return /^[0-9a-f]{40}$/.test(value) && value !== "0".repeat(40);
}

export type DeveloperRecheck = {
  hinglish: boolean;
  explicit: "github" | "vercel" | undefined;
  ciQuestion?: "stillFailing" | "allPassed";
  sameCommit?: true;
};

// An immediate question never authorizes a future read.
export function ciRecheckCommand(
  text: string,
):
  | { hinglish: boolean; minutes: number }
  | { hinglish: boolean; cancel: true }
  | { hinglish: boolean; status: true }
  | undefined {
  if (/^recheck CI on this commit in 5 minutes$/i.test(text))
    return { hinglish: false, minutes: 5 };
  if (/^isi commit ka CI 5 minute baad check karo$/i.test(text))
    return { hinglish: true, minutes: 5 };
  if (/^cancel CI recheck$/i.test(text))
    return { hinglish: false, cancel: true };
  if (/^CI recheck cancel karo$/i.test(text))
    return { hinglish: true, cancel: true };
  if (
    /^CI recheck status\??$/i.test(text) ||
    /^what(?:['’]s| is) the status of my CI recheck\??$/i.test(text)
  )
    return { hinglish: false, status: true };
  if (/^CI recheck ka status (?:batao|kya hai)\??$/i.test(text))
    return { hinglish: true, status: true };
}

// Only the preceding verified turn can supply a PR or deployment selector.
export function developerRecheck(text: string): DeveloperRecheck | undefined {
  if (/[\r\n\u2028\u2029]/.test(text)) return;
  const input = text
    .trim()
    .replace(/[ \t]+/g, " ")
    .replace(/^please /i, "")
    .replace(/[.!?]$/, "");
  // These questions are ordinary chat unless the last reply verified PR CI.
  const questionEn = input.replace(/ on (?:that|the same) commit$/i, "");
  const hindi = input.replace(/^kya /i, "");
  const questionHi = hindi.replace(/^uss?i commit (?:par|pe) /i, "");
  const scope =
    questionEn !== input || questionHi !== hindi
      ? { sameCommit: true as const }
      : {};
  const failingHi = /^ab(?:hi)? bhi fail ho raha hai$/i.test(questionHi);
  if (failingHi || /^(?:is it )?still failing$/i.test(questionEn))
    return {
      hinglish: failingHi,
      explicit: undefined,
      ciQuestion: "stillFailing",
      ...scope,
    };
  const passedHi =
    questionHi !== hindi
      ? /^(?:ab(?:hi)? )?sab pass (?:hue|ho (?:gaye|gae))(?: hain)?$/i.test(
          questionHi,
        )
      : /^ab(?:hi)? sab pass ho (?:gaye|gae)(?: hain)?$/i.test(questionHi);
  if (
    passedHi ||
    /^(?:did they all pass|have they all passed|are they all passing|did everything pass)(?: now)?$/i.test(
      questionEn,
    )
  )
    return {
      hinglish: passedHi,
      explicit: undefined,
      ciQuestion: "allPassed",
      ...scope,
    };
  const en =
    /^check (?:(?:(?:that|this|the|the same|my) )?(vercel deployment|github (?:pr|pull request)) )?again$/i.exec(
      input,
    );
  const hi =
    /^(?:(?:(?:wahi|yeh?|woh?|us|is|mer[ai]) )?(vercel deployment|github (?:pr|pull request)) (?:ko )?)?(?:dobara|phir se) check (?:karo|kro)$/i.exec(
      input,
    );
  const match = en ?? hi;
  if (!match) return;
  const subject = match[1];
  return {
    hinglish: !!hi,
    explicit: !subject
      ? undefined
      : /^github /i.test(subject)
        ? "github"
        : "vercel",
  };
}

function pullTarget(
  input: string,
): { target: string; hinglish: boolean; checks?: PullChecks } | undefined {
  const request = input.replace(/[.!?]$/, "");
  const enChecks =
    /^(?:please )?show(?: me)? (?:the )?(?:ci checks|(?<statuses>commit status(?:es)?)|(?:both )?(?<both>ci checks and commit statuses|commit statuses and ci checks)) for (?:my )?github (?:pr|pull request) (?<target>.+)$/i.exec(
      request,
    );
  const hiChecks =
    /^(?:mujhe )?(?:mer[iae] )?github (?:pr|pull request) (?<target>.+) (?:ke ci checks|(?<statuses>ka commit status|ke commit statuses)|ke (?<both>ci checks aur commit statuses|commit statuses aur ci checks)) (?:dikhao|batao)$/i.exec(
      request,
    );
  const selection = (enChecks ?? hiChecks)?.groups;
  if (selection?.target)
    return {
      target: selection.target,
      hinglish: !!hiChecks,
      checks: selection.both ? "both" : selection.statuses ? "statuses" : true,
    };

  const en =
    /^does (?:my )?github (?:pr|pull request) (.+) have (?:a merge conflict|(?:any )?merge conflicts)$/i.exec(
      request,
    ) ??
    /^(?:please )?check (?:for )?merge conflicts in (?:my )?github (?:pr|pull request) (.+)$/i.exec(
      request,
    ) ??
    /^(?:please )?(?:(?:show(?: me)?|check)(?: (?:the )?(?:status of|changes for))?|what(?: is|['’]s) the status of|how many files changed in) (?:my )?github (?:pr|pull request) (.+)$/i.exec(
      request,
    ) ??
    /^check pr (https:\/\/\S+)$/i.exec(request);
  const hi =
    /^(?:kya )?(?:mer[iae] )?github (?:pr|pull request) (.+) mein merge conflicts? hain?$/i.exec(
      request,
    ) ??
    /^(?:mujhe )?(?:mer[iae] )?github (?:pr|pull request) (.+?) (?:ka status (?:batao|dikhao|kya hai)|mein kitni files badli|(?:ke changes )?dikhao)$/i.exec(
      request,
    ) ??
    /^is pr ka status batao (https:\/\/\S+)$/i.exec(request);
  const target = (en ?? hi)?.[1];
  if (target) return { target, hinglish: !!hi };
}

export type PullNumber = {
  pullNumber: number;
  hinglish: boolean;
  checks?: PullChecks;
};

function exactPull(input: string): DeveloperRequest | undefined {
  const parsed = pullTarget(input);
  if (!parsed) return;
  const { target, ...options } = parsed;
  // Match the original spelling before any URL normalization.
  const compact =
    /^https:\/\/github\.com\/([^/\s]+\/[^/\s]+)\/pull\/([1-9]\d*)\/?$/.exec(
      target,
    ) ?? /^(\S+) ?#([1-9]\d*)$/.exec(target);
  const separate =
    /^#([1-9]\d*) (?:in|for|on) (?:(?:repo|repository) )?(\S+)$/i.exec(target);
  const repository = compact?.[1] ?? separate?.[2];
  const number = Number(compact?.[2] ?? separate?.[1]);
  if (
    !repository ||
    !isGitHubRepository(repository) ||
    !Number.isSafeInteger(number)
  )
    return;
  return { plugin: "github", ...options, pull: { repository, number } };
}

function exactRepository(input: string): DeveloperRequest | undefined {
  // A final dot could be part of the slug. Never rewrite a clone path or URL.
  const en =
    /^(?:please )?(?:show(?: me)?|check) (?:my )?github (?:repo|repository) ([^\s!?]+)[!?]?$/i.exec(
      input,
    );
  const hi =
    /^(?:mujhe )?(?:mer[iae] )?github (?:repo|repository) (\S+) (?:dikhao|dikha do|batao)[.!?]?$/i.exec(
      input,
    );
  const repository = (en ?? hi)?.[1];
  if (!repository || !isGitHubRepositoryLookup(repository)) return;
  return { plugin: "github", hinglish: !!hi, repository };
}

// Match the full request before parsing list filters. Deployment IDs are
// case-sensitive and must come directly from the user, never from a URL.
function exactDeployment(input: string): DeveloperRequest | undefined {
  const request = input.replace(/[.!?]$/, "");
  const promotionEn =
    /^(?:was|is) my vercel deployment (\S+)(?: for project (\S+))? promoted to production$/i.exec(
      request,
    );
  const promotionHi =
    /^kya (?:mer[ai]|mere project (\S+) k[aei]) vercel deployment (\S+) production (?:pe|par) promote hu[ai](?: hai)?$/i.exec(
      request,
    );
  const en =
    promotionEn ??
    /^(?:show(?: me)?|what is the status of) my vercel deployment (\S+)(?: for project (\S+))?$/i.exec(
      request,
    ) ??
    /^why was my vercel deployment (\S+)(?: for project (\S+))? cancell?ed$/i.exec(
      request,
    ) ??
    /^why did my vercel deployment (\S+)(?: for project (\S+))? get cancell?ed$/i.exec(
      request,
    );
  const hi =
    promotionHi ??
    /^(?:mer[ai]|mere project (\S+) k[aei]) vercel deployment (\S+) (?:ka status (?:batao|dikhao|kya hai)|(?:cancel (?:kyu|kyun|kyon)|(?:kyu|kyun|kyon) cancel) hu[ai])$/i.exec(
      request,
    );
  const deploymentId = en?.[1] ?? hi?.[2];
  const project = en?.[2] ?? hi?.[1];
  if (!deploymentId || !vercelDeploymentIdPattern.test(deploymentId)) return;
  if (project && !isVercelProjectName(project)) return;
  return {
    plugin: "vercel",
    hinglish: !!hi,
    deploymentId,
    ...((promotionEn ?? promotionHi) && { checkPromotion: true as const }),
    ...(project && { project }),
  };
}

// Capture selectors before folding case. A question mark can end an English
// list request, but an attached "!" could be part of a different Git ref.
export function developerRequest(text: string): DeveloperRequest | undefined {
  const input = text.trim().replace(/[ \t]+/g, " ");
  const exact =
    exactPull(input) ??
    exactDeployment(input) ??
    (/[\r\n\u2028\u2029]/.test(text) ? undefined : exactRepository(input));
  if (exact) return exact;
  const en =
    /^(.+? deployments?)(?: for project (\S+?))?(?: on branch ([^\s?]+))?(?: for commit(?: sha)? ([a-f0-9]+)(?:\.$)?)?( (?:get )?cancell?ed[.!?]?|[!?]?)$/i.exec(
      input,
    );
  const hi =
    /^(?:(?:meri branch (\S+)|mere project (\S+)(?: ki branch (\S+))?)(?: ke commit(?: sha)? (\S+))?|mere commit(?: sha)? (\S+)) k([aei]) (.+)$/i.exec(
      input,
    );
  const project = en?.[2] ?? hi?.[2];
  const branch = en?.[3] ?? hi?.[3] ?? hi?.[1];
  const commitSha = (en?.[4] ?? hi?.[4] ?? hi?.[5])?.toLowerCase();
  if (!project && !branch && !commitSha) return baseRequest(input);
  if (project && !isVercelProjectName(project)) return;
  if (branch && !isVercelBranchName(branch)) return;
  if (commitSha && !isVercelCommitSha(commitSha)) return;
  // Parse the rest exactly once. Repeated selectors cannot replace the first.
  const read = baseRequest(
    en ? `${en[1]}${en[5]}` : `mer${hi?.[6]} ${hi?.[7]}`,
    !!project,
  );
  if (read?.plugin === "vercel" && read.hinglish === !!hi)
    return {
      ...read,
      plugin: "vercel",
      ...(project && { project }),
      ...(branch && { branch }),
      ...(commitSha && { commitSha }),
    };
}

function repositoryRequest(
  subject: string,
  hinglish: boolean,
): ListRequest | undefined {
  const words = hinglish
    ? subject.replace(/\bgithub k[ei] /, "github ")
    : subject.replace(/^authorized /, "");
  const name = /^(.+) (?:repositories|repos)$/.exec(words)?.[1];
  if (name === "github") return { plugin: "github", hinglish };
  // Match the entire subject so conflicting filters never widen to all repos.
  for (const visibility of ["public", "private"] as const) {
    if (name === `github ${visibility}` || name === `${visibility} github`)
      return { plugin: "github", hinglish, visibility };
  }
}

function baseRequest(
  input: string,
  namedProject = false,
): ListRequest | undefined {
  const request = input.toLowerCase().replace(/[.!?]$/, "");
  if (namedProject) {
    const show = /^show my latest (.+)$/.exec(request)?.[1];
    if (show) return deploymentRequest(show, false, true);
    const status = /^mera latest (.+) (?:dikhao|ka status batao)$/.exec(
      request,
    )?.[1];
    if (status) return deploymentRequest(status, true, true);
  }
  const why =
    /^why was my (?:latest|last) (.+) cancell?ed$/.exec(request)?.[1] ??
    /^why did my (?:latest|last) (.+) get cancell?ed$/.exec(request)?.[1];
  if (why) return deploymentRequest(why, false, true);
  const kyu =
    /^mer[ai] (?:latest|last) (.+) (?:cancel (?:kyu|kyun|kyon)|(?:kyu|kyun|kyon) cancel) hu[ai]$/.exec(
      request,
    )?.[1];
  if (kyu) return deploymentRequest(kyu, true, true);

  const en =
    /^(?:(?:can|could) you )?(?:please )?(?:show(?: me)?|list|display) (?:my )?(.+)$/.exec(
      request,
    )?.[1];
  if (en) {
    if (en === "railway projects")
      return { plugin: "railway", hinglish: false };
    return repositoryRequest(en, false) ?? deploymentRequest(en, false);
  }
  const hi =
    /^(?:mujhe )?(?:mer[iae] )?(.+) (?:dikhao|dikha do|batao|list karo)$/.exec(
      request,
    )?.[1];
  if (hi) {
    if (/^railway (?:ke )?projects$/.test(hi))
      return { plugin: "railway", hinglish: true };
    return repositoryRequest(hi, true) ?? deploymentRequest(hi, true);
  }
}

export type RepositoryContinuation = {
  moreRepositories: true;
  hinglish: boolean;
};

export type RepositoryChoice = {
  repositoryPosition: 1 | 2 | 3 | 4 | 5;
  hinglish: boolean;
};

const repositoryOrdinals = [
  [1, /^(?:first|1st|p[ae]hl[ai])$/i],
  [2, /^(?:second|2nd|d(?:oo|u)sr[ai])$/i],
  [3, /^(?:third|3rd|t(?:ee|i)sr[ai])$/i],
  [4, /^(?:fourth|4th|chauth[ai])$/i],
  [5, /^(?:fifth|5th|paa?nchv[ai])$/i],
] as const;

// This chooses a displayed row. It cannot identify a repository on its own.
function repositoryChoice(text: string): RepositoryChoice | undefined {
  if (/[\r\n\u2028\u2029]/.test(text)) return;
  const input = text.trim().replace(/[ \t]+/g, " ");
  const en =
    /^(?:please )?show(?: me)? (?:(?:the|my) )?(\w+) github (?:repo|repository)[.!?]?$/i.exec(
      input,
    );
  const hi =
    /^(?:mujhe )?(?:mer[iae] )?(\w+) github (?:repo|repository) (?:dikhao|dikha do|batao)[.!?]?$/i.exec(
      input,
    );
  const ordinal = (en ?? hi)?.[1];
  if (!ordinal) return;
  const repositoryPosition = repositoryOrdinals.find(([, pattern]) =>
    pattern.test(ordinal),
  )?.[0];
  if (repositoryPosition) return { repositoryPosition, hinglish: !!hi };
}

export function developerTurn(
  text: string,
):
  | DeveloperRequest
  | RepositoryContinuation
  | RepositoryChoice
  | PullNumber
  | { hinglish: boolean; clarification: string }
  | undefined {
  const read = developerRequest(text);
  if (read) return read;
  // URL hosts are not app requests. Preserve public release watches, their
  // read-only status checks, reminders and general product questions.
  const words = text.trim().replace(/https?:\/\/\S+/gi, "");
  if (
    /^(?:please )?(?:remind me|set (?:a )?reminder)\b/i.test(words) ||
    (/^(?:mujhe )?(?:aaj|kal|\d{1,4}|yaad|remind)\b/i.test(words) &&
      /\b(?:yaad dila\w*|remind kar\w*)\b/i.test(words))
  )
    return;
  const hinglish =
    /\b(?:mer[iae]|mujhe|mat|dikha\w*|bata\w*|bhej\w*|karo|kro|kyu|kyun|kyon|kya)\b/i.test(
      words,
    );
  const howTo = /^(?:please )?(?:explain|how (?:do|can) i|how to)\b/i.test(
    words,
  );
  // Only the immediately preceding verified list can supply the account and
  // visibility. A changed selector must never silently start another list.
  if (
    !howTo &&
    /\b(?:next|agl[ei])\s+(?:\d+|five|paa?nch)(?:\s+(?:github|public|private|internal)){0,3}\s+(?:repos|repositories)\b/i.test(
      words,
    )
  ) {
    const input = text
      .trim()
      .replace(/[ \t]+/g, " ")
      .replace(/^please /i, "")
      .replace(/[.!?]$/, "");
    const en =
      /^(?:(?:show(?: me)?|list) (?:the )?)?next (?:5|five) (?:github )?(?:repos|repositories)$/i.test(
        input,
      );
    const hi =
      /^(?:mujhe )?(?:agl[ei]|next) (?:5|five|paa?nch) (?:github )?(?:repos|repositories) (?:dikhao|dikha do|batao)$/i.test(
        input,
      );
    if ((en || hi) && !/[\r\n\u2028\u2029]/.test(text))
      return { moreRepositories: true, hinglish: hi };
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. GitHub repos ki nayi list maango, phir “Agle 5 repos dikhao” likho."
        : "No apps accessed. Ask for a fresh GitHub list, then say “Next five repos”.",
    };
  }
  const action =
    /\b(?:my|mer[iae]|show|list|display|read|open|find|check|share|send|create|delete|edit|deploy|redeploy|rollback|cancel|dikha\w*|bata\w*|bhej\w*|karo|kro)\b/i.test(
      words,
    );
  // Even shorthand ID questions can contain a private identifier. Keep
  // them out of the model prompt without inferring permission to read.
  const pullAction =
    !howTo &&
    (action || /\b(?:status|merge|approve|close|review)\b/i.test(words));
  const mentionsPull =
    /\b(?:prs?|pull[\s-]+requests?)\b/i.test(words) &&
    (words.includes("#") ||
      (pullAction &&
        /\bpr(?:\s+ka\s+status\s+batao)?\s+https?:\/\//i.test(text)) ||
      (/\bgithub\b/i.test(words) && (/[/\d]/.test(text) || pullAction)));
  if (
    mentionsPull ||
    /\bgithub\.com\/[^/\s]+\/[^/\s]+\/pulls?\//i.test(text) ||
    /\b[\w-]{1,39}\/[\w.-]{1,100}#\d+/.test(words)
  ) {
    // Only the preceding verified repository can complete a number-only target.
    if (!/[\r\n\u2028\u2029]/.test(text)) {
      const parsed = pullTarget(text.trim().replace(/[ \t]+/g, " "));
      if (parsed && /^#[1-9]\d*$/.test(parsed.target)) {
        const { target, ...options } = parsed;
        const pullNumber = Number(target.slice(1));
        if (Number.isSafeInteger(pullNumber)) return { pullNumber, ...options };
      }
    }
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Ek PR ka status poochho, jaise “Mere GitHub PR owner/repo#42 ka status batao”."
        : "No apps accessed. Ask about one pull request, for example “Show my GitHub PR owner/repo#42”.",
    };
  }
  const mentionsRepository =
    !howTo &&
    /\bgithub\s+(?:repo|repository)\b/i.test(words) &&
    (action || /\b(?:repo|repository)\s+\S+\//i.test(words));
  const mentionsDeploymentId =
    /\bvercel\s+deployment\b/i.test(words) &&
    (/\bdpl_/i.test(words) || /\bdeployment\s+https?:\/\//i.test(text));
  if (
    !/\b(?:github|vercel|railway)\b/i.test(words) ||
    !/\b(?:repos?|repositor(?:y|ies)|projects?|deployments?|deploy|redeploy|rollback)\b/i.test(
      words,
    ) ||
    (!mentionsDeploymentId && !mentionsRepository && (!action || howTo)) ||
    parseReleaseRequest(text) ||
    releaseStatusRequest(text)
  )
    return;
  if (mentionsRepository) {
    const choice = repositoryChoice(text);
    if (choice) return choice;
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Ek repo ka naam owner ke saath do, jaise “Mera GitHub repo owner/name dikhao”."
        : "No apps accessed. Include one owner and repository name, for example “Show my GitHub repo owner/name”.",
    };
  }
  if (mentionsDeploymentId && /\bpromote[ds]?\b/i.test(words))
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Main sirf status check kar sakta hoon. Poochho “Kya mera Vercel deployment dpl_Example production pe promote hua hai?”"
        : "No apps accessed. I can only check the status. Ask “Was my Vercel deployment dpl_Example promoted to production?”",
    };
  if (
    mentionsDeploymentId ||
    /\bvercel\s+deployment\b.*\bstatus\b/i.test(words)
  )
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Ek deployment ki ID do jo dpl_ se shuru ho, jaise “Mera Vercel deployment dpl_Example ka status batao”."
        : "No apps accessed. Use one deployment ID starting with dpl_, for example “Show my Vercel deployment dpl_Example”.",
    };
  if (
    /\bvercel\b/i.test(words) &&
    /\b(?:for|mere|ke)\s+(?:commits?|sha)\b/i.test(words)
  )
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Ek commit ka poora 40-character SHA do, jaise “Mere commit <SHA> ke Vercel deployments dikhao”."
        : "No apps accessed. Include one full 40-character commit SHA, for example “Show my Vercel deployments for commit <SHA>”.",
    };
  if (/\bvercel\b/i.test(words) && /\bbranch(?:es)?\b/i.test(words))
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Ek branch ka exact naam do, jaise “Mere project sample-web ki branch main ke Vercel deployments dikhao”."
        : "No apps accessed. Name one branch exactly, for example “Show my Vercel deployments for project sample-web on branch main”.",
    };
  if (
    /\bvercel\b/i.test(words) &&
    /\b(?:production|preview|staging)\b/i.test(words)
  )
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Sirf ek environment poochho, production ya preview. Jaise “Mere project sample-web ke preview Vercel deployments dikhao”."
        : "No apps accessed. Choose production or preview, for example “Show my preview Vercel deployments for project sample-web”.",
    };
  if (
    /\bvercel\b/i.test(words) &&
    /\b(?:project|deployments? for)\b/i.test(words)
  )
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Ek project ka naam do, jaise “Mere project sample-web ke Vercel deployments dikhao”."
        : "No apps accessed. Name one project, for example “Show my Vercel deployments for project sample-web”.",
    };
  if (
    /\bvercel\b/i.test(words) &&
    /\bcancel(?:l?ed)?\b/i.test(words) &&
    /\b(?:why|kyu|kyun|kyon)\b/i.test(words)
  )
    return {
      hinglish,
      clarification: hinglish
        ? "Koi app access nahi ki. Sirf latest deployment check karne ke liye poochho “Mera latest Vercel deployment cancel kyu hua?”"
        : "No apps accessed. To check just the latest deployment, ask “Why was my latest Vercel deployment canceled?”",
    };
  return {
    hinglish,
    clarification: hinglish
      ? "Koi app access nahi ki. Ek baar mein ek list maango. GitHub repos, Vercel deployments ya Railway projects dikha sakta hoon."
      : "No apps accessed. Ask for one list at a time. I can show GitHub repositories, Vercel deployments or Railway projects.",
  };
}
