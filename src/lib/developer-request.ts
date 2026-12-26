import { parseReleaseRequest, releaseStatusRequest } from "./release-request";

export const developerPrefix = "Developer · ";
export const deploymentStates = [
  "BUILDING",
  "READY",
  "ERROR",
  "INITIALIZING",
  "QUEUED",
  "CANCELED",
  "BLOCKED",
] as const;
export type DeveloperRequest =
  | {
      plugin: "github" | "railway" | "vercel";
      hinglish: boolean;
      project?: never;
      state?: never;
      explainLatest?: never;
    }
  | {
      plugin: "vercel";
      hinglish: boolean;
      project?: string;
      state?: (typeof deploymentStates)[number];
      explainLatest?: never;
    }
  | {
      plugin: "vercel";
      hinglish: boolean;
      project?: string;
      state?: never;
      explainLatest: true;
    };

function deploymentList(
  subject: string,
  hinglish: boolean,
): DeveloperRequest | undefined {
  const words = hinglish
    ? subject.replace(/\bvercel k[ei] /, "vercel ")
    : subject;
  // The state may precede or follow the provider, never both. Do not
  // downgrade an unknown or conflicting filter to an unrestricted list.
  const match = /^(?:([a-z]+) vercel|vercel(?: ([a-z]+))?) deployments$/.exec(
    words,
  );
  if (!match) return;
  const word = match[1] ?? match[2];
  if (!word) return { plugin: "vercel", hinglish };
  const canonical =
    word === "failed"
      ? "ERROR"
      : word === "cancelled"
        ? "CANCELED"
        : word.toUpperCase();
  const state = deploymentStates.find((value) => value === canonical);
  if (state) return { plugin: "vercel", hinglish, state };
}

// The API also accepts project IDs. Only pass explicit, URL-free names.
export function isVercelProjectName(value: string): boolean {
  return (
    value.length <= 100 &&
    !value.startsWith("prj_") &&
    /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(value)
  );
}

// Recognize the selector before folding case or removing punctuation. Parse
// the remaining request once, so a second selector cannot replace the first.
export function developerRequest(text: string): DeveloperRequest | undefined {
  const input = text.trim().replace(/[ \t]+/g, " ");
  const en =
    /^(.+ vercel deployments?) for project (\S+?)( (?:get )?cancell?ed[.!?]?|[!?]?)$/i.exec(
      input,
    );
  const hi = /^mere project (\S+) k([aei]) (.+)$/i.exec(input);
  if (!en && !hi) return baseRequest(input);
  const project = en?.[2] ?? hi?.[1];
  if (!project || !isVercelProjectName(project)) return;
  const read = baseRequest(
    en ? `${en[1]}${en[3]}` : `mer${hi?.[2]} ${hi?.[3]}`,
  );
  if (read?.plugin === "vercel" && read.hinglish === !!hi)
    return { ...read, plugin: "vercel", project };
}

function baseRequest(input: string): DeveloperRequest | undefined {
  const request = input.toLowerCase().replace(/[.!?]$/, "");
  // Filtering to CANCELED could select an older deployment.
  if (
    /^why was my (?:latest|last) vercel deployment cancell?ed$/.test(request) ||
    /^why did my (?:latest|last) vercel deployment get cancell?ed$/.test(
      request,
    )
  )
    return { plugin: "vercel", hinglish: false, explainLatest: true };
  if (
    /^mer[ai] (?:latest|last) vercel deployment (?:cancel (?:kyu|kyun|kyon)|(?:kyu|kyun|kyon) cancel) hu[ai]$/.test(
      request,
    )
  )
    return { plugin: "vercel", hinglish: true, explainLatest: true };

  const en =
    /^(?:(?:can|could) you )?(?:please )?(?:show(?: me)?|list|display) (?:my )?(.+)$/.exec(
      request,
    )?.[1];
  if (en) {
    if (/^(?:authorized )?github (?:repositories|repos)$/.test(en))
      return { plugin: "github", hinglish: false };
    if (en === "railway projects")
      return { plugin: "railway", hinglish: false };
    return deploymentList(en, false);
  }
  const hi =
    /^(?:mujhe )?(?:mer[iae] )?(.+) (?:dikhao|dikha do|batao|list karo)$/.exec(
      request,
    )?.[1];
  if (hi) {
    if (/^github (?:k[ei] )?(?:repositories|repos)$/.test(hi))
      return { plugin: "github", hinglish: true };
    if (/^railway (?:ke )?projects$/.test(hi))
      return { plugin: "railway", hinglish: true };
    return deploymentList(hi, true);
  }
}

export function developerTurn(text: string) {
  const read = developerRequest(text);
  if (read) return read;
  // URL hosts are not app requests. Preserve public release watches, their
  // read-only status checks, reminders and general product questions.
  const words = text.trim().replace(/https?:\/\/\S+/gi, "");
  if (
    !/\b(?:github|vercel|railway)\b/i.test(words) ||
    !/\b(?:repos?|repositor(?:y|ies)|projects?|deployments?|deploy|redeploy|rollback)\b/i.test(
      words,
    ) ||
    !/\b(?:my|mer[iae]|show|list|display|read|open|find|check|share|send|create|delete|edit|deploy|redeploy|rollback|cancel|dikha\w*|bata\w*|bhej\w*|karo|kro)\b/i.test(
      words,
    ) ||
    /^(?:please )?(?:remind me|set (?:a )?reminder|explain|how (?:do|can) i|how to)\b/i.test(
      words,
    ) ||
    (/^(?:mujhe )?(?:aaj|kal|\d{1,4}|yaad|remind)\b/i.test(words) &&
      /\b(?:yaad dila\w*|remind kar\w*)\b/i.test(words)) ||
    parseReleaseRequest(text) ||
    releaseStatusRequest(text)
  )
    return;
  const hinglish =
    /\b(?:mer[iae]|mujhe|mat|dikha\w*|bata\w*|bhej\w*|karo|kro|kyu|kyun|kyon)\b/i.test(
      words,
    );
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
