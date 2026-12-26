import { parseReleaseRequest, releaseStatusRequest } from "./release-request";

export const developerPrefix = "Developer · ";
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
export type DeveloperRequest =
  | {
      plugin: "github" | "railway" | "vercel";
      hinglish: boolean;
      project?: never;
      target?: never;
      state?: never;
      explainLatest?: never;
    }
  | {
      plugin: "vercel";
      hinglish: boolean;
      project?: string;
      target?: (typeof deploymentTargets)[number];
      state?: (typeof deploymentStates)[number];
      explainLatest?: never;
    }
  | {
      plugin: "vercel";
      hinglish: boolean;
      project?: string;
      target?: (typeof deploymentTargets)[number];
      state?: never;
      explainLatest: true;
    };

function deploymentRequest(
  subject: string,
  hinglish: boolean,
  latest = false,
): DeveloperRequest | undefined {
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
    /^(.+ deployments?) for project (\S+?)( (?:get )?cancell?ed[.!?]?|[!?]?)$/i.exec(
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
    if (/^(?:authorized )?github (?:repositories|repos)$/.test(en))
      return { plugin: "github", hinglish: false };
    if (en === "railway projects")
      return { plugin: "railway", hinglish: false };
    return deploymentRequest(en, false);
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
    return deploymentRequest(hi, true);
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
