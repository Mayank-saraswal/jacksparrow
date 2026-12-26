import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { createHash } from "node:crypto";
import {
  deploymentRecheck,
  developerPrefix,
  developerRequest,
  type DeveloperRequest,
} from "@/lib/developer-request";
import { developerDisplay } from "./developer-display";
import type { MicrosoftRequest } from "@/lib/microsoft-request";
import { getTenant } from "@/server/corsair";
import { db } from "@/server/db";
import { accountKey } from "./binding";
import { deploymentTag, previousReply } from "./follow-up";
import {
  deploymentSummary,
  latestDeploymentPage,
  latestIdentity,
  vercelInput,
} from "@/server/plugins/deployment-summary";
import type { Identity } from "./goals";
import { microsoftDisplay } from "./microsoft-display";
import { gateTools } from "./policy";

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

// Only digests and timestamps enter this cursor. A latest lookup compares
// builds but always gets its selectors from the original user request.
function deploymentCursor(
  at: number,
  question: Question,
  answer: string,
  account: string,
  latest?: Snapshot,
) {
  const comparison = latest
    ? ":" + [latest.created, latest.project, latest.deployment].join(":")
    : "";
  const digest = createHash("sha256")
    .update(
      JSON.stringify([at, question.id, question.content, answer, account]),
    )
    .update(comparison)
    .digest("hex");
  return deploymentTag + at + ":" + digest + comparison;
}

export async function recheckDeployment(
  identity: Identity & { conversationId: string },
  incomingId: string,
  { hinglish, explicit }: { hinglish: boolean; explicit: boolean },
) {
  const { userId, conversationId } = identity;
  const last = await previousReply(db, userId, conversationId, incomingId);
  const prior = last?.requestContent ?? "";
  const request = developerRequest(prior);
  // A provider label inside a GitHub or Railway result cannot select Vercel.
  const related =
    last?.role === "assistant" &&
    last.content.startsWith(developerPrefix) &&
    (request?.plugin === "vercel" || deploymentRecheck(prior));
  if (!explicit && !related && !last?.cursor?.startsWith(deploymentTag)) return;
  const missing = hinglish
    ? "Vercel check nahi kiya. Apni deployment ki ID daal kar poochho “Mera Vercel deployment dpl_Example ka status batao”."
    : "I didn’t check Vercel. Use your deployment ID in “Show my Vercel deployment dpl_Example”.";
  if (
    !last ||
    last.expired ||
    !last.cursor?.startsWith(deploymentTag) ||
    !last.requestId ||
    request?.plugin !== "vercel"
  )
    return missing;
  const [stamp, , created, project, deployment] = last.cursor
    .slice(deploymentTag.length)
    .split(":");
  const at = Number(stamp);
  const age = Date.now() - at;
  if (!Number.isSafeInteger(at) || age < 0 || age >= 15 * 60_000)
    return missing;
  let latest: Snapshot | undefined;
  if (!request.deploymentId) {
    // “That deployment” must never silently switch to a different build.
    if (explicit || !request.explainLatest || !request.project) return missing;
    latest = latestSnapshot.safeParse({
      created: Number(created),
      project,
      deployment,
    }).data;
    if (!latest) return missing;
  }
  const account = await accountKey(userId, "vercel").catch(() => null);
  const question = { id: last.requestId, content: prior };
  if (
    !account ||
    last.cursor !==
      deploymentCursor(at, question, last.content, account, latest)
  )
    return missing;
  // Two overlapping requests may see the same reply. Only one can claim it.
  const claimed = await db.chatMessage.updateMany({
    where: {
      id: last.id,
      conversationId,
      role: "assistant",
      summaryAfterId: last.cursor,
    },
    data: { summaryAfterId: null },
  });
  if (!claimed.count) return missing;
  return readPersonalList(
    identity,
    { ...request, hinglish },
    { account, latest },
  );
}

// Bind just the named reader to this turn. The model and background reports
// never receive these tools, their responses or a choice of accounts.
export async function readPersonalList(
  { userId, workspace, timeZone }: Identity,
  request: MicrosoftRequest | DeveloperRequest,
  source: Question | { account: string; latest?: Snapshot },
) {
  const { plugin, hinglish, ...filters } = request;
  const [listName, label] = readers[plugin];
  const name = "pull" in request ? "githubPullRequest" : listName;
  const connectionError = hinglish
    ? label +
      " ka data verify nahi hua. Web par Connectors mein connection check karo."
    : "I couldn’t verify " +
      label +
      " data. Check the connection under Connectors on the web.";
  const unavailable =
    "pull" in request
      ? connectionError +
        (hinglish
          ? " Apne repo ka naam, PR number aur GitHub App ki Pull requests read permission check karo."
          : " Check your repository name, PR number and the GitHub App’s read access to pull requests.")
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
            : "pull" in request
              ? await tenant.github.api.items.list({ pull: request.pull })
              : await tenant[request.plugin].api.items.list({});
        const text = developerDisplay(request, raw, timeZone);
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
    request.plugin === "vercel" &&
    (request.deploymentId ?? (request.explainLatest && request.project));
  const account = recheckable
    ? "account" in source
      ? source.account
      : await accountKey(userId, "vercel").catch(() => null)
    : undefined;
  if (account === null) return unavailable;
  const allowed = gateTools(
    { [name]: reader },
    userId,
    null,
    true,
    account ? { vercel: account } : undefined,
  );
  const result: unknown = await allowed[name]?.execute?.(
    {},
    { toolCallId: name, messages: [] },
  );
  const verified = z
    .strictObject({
      text: z.string().min(1),
      latest: latestSnapshot.optional(),
    })
    .safeParse(result);
  if (!verified.success) return unavailable;
  const { text: answer, latest } = verified.data;
  if ("account" in source) {
    if (!source.latest) return answer;
    const label = latest && compareLatest(source.latest, latest, hinglish);
    return label ? label + " · " + answer : unavailable;
  }
  if (
    !account ||
    request.plugin !== "vercel" ||
    (!request.deploymentId && !latest)
  )
    return answer;
  const text =
    answer +
    "\n\n" +
    (latest
      ? hinglish
        ? "Latest deployment ke liye 15 minute ke andar agle message mein “Dobara check karo” likho."
        : "To compare the latest deployment, send “Check again” as your next message within 15 minutes."
      : hinglish
        ? "15 minute ke andar agle message mein “Dobara check karo” bol sakte ho."
        : "Reply “Check again” within 15 minutes to refresh this status.");
  return {
    text,
    cursor: deploymentCursor(
      Date.now(),
      source,
      developerPrefix + text,
      account,
      latest,
    ),
  };
}
