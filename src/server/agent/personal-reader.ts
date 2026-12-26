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
import { vercelInput } from "@/server/plugins/deployment-summary";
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

// Keep only a timestamp and digest in the private cursor. The ID and filters
// must come from the matching user request, never from the provider's text.
function deploymentCursor(
  at: number,
  question: Question,
  answer: string,
  account: string,
) {
  const digest = createHash("sha256")
    .update(
      JSON.stringify([at, question.id, question.content, answer, account]),
    )
    .digest("hex");
  return deploymentTag + at + ":" + digest;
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
    !request?.deploymentId
  )
    return missing;
  const at = Number(last.cursor.slice(deploymentTag.length).split(":")[0]);
  const age = Date.now() - at;
  if (!Number.isSafeInteger(at) || age < 0 || age >= 15 * 60_000)
    return missing;
  const account = await accountKey(userId, "vercel").catch(() => null);
  const question = { id: last.requestId, content: prior };
  if (
    !account ||
    last.cursor !== deploymentCursor(at, question, last.content, account)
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
  return readPersonalList(identity, { ...request, hinglish }, { account });
}

// Bind just the named reader to this turn. The model and background reports
// never receive these tools, their responses or a choice of accounts.
export async function readPersonalList(
  { userId, workspace, timeZone }: Identity,
  request: MicrosoftRequest | DeveloperRequest,
  source: Question | { account: string },
) {
  const { plugin, hinglish, ...filters } = request;
  const [name, label] = readers[plugin];
  const unavailable = hinglish
    ? label +
      " ka data verify nahi hua. Web par Connectors mein connection check karo."
    : "I couldn’t verify " +
      label +
      " data. Check the connection under Connectors on the web.";
  if (workspace) return unavailable;

  const reader = tool({
    inputSchema: z.strictObject({}),
    execute: async () => {
      const tenant = getTenant(userId);
      if (isDeveloperRequest(request)) {
        const raw =
          request.plugin === "vercel"
            ? await tenant.vercel.api.items.list(vercelInput.parse(filters))
            : await tenant[request.plugin].api.items.list({});
        return { text: developerDisplay(request, raw, timeZone) };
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
  const exact = request.plugin === "vercel" && request.deploymentId;
  const account = exact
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
    .strictObject({ text: z.string().min(1) })
    .safeParse(result);
  if (!verified.success) return unavailable;
  // Only the original successful ID lookup grants one adjacent recheck.
  if (!account || "account" in source) return verified.data.text;
  const text =
    verified.data.text +
    (hinglish
      ? "\n\n15 minute ke andar agle message mein “Dobara check karo” bol sakte ho."
      : "\n\nReply “Check again” within 15 minutes to refresh this status.");
  return {
    text,
    cursor: deploymentCursor(
      Date.now(),
      source,
      developerPrefix + text,
      account,
    ),
  };
}
