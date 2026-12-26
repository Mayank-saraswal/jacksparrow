import "server-only";
import { tool } from "ai";
import { z } from "zod";
import type { DeveloperRequest } from "@/lib/developer-request";
import { developerDisplay } from "./developer-display";
import type { MicrosoftRequest } from "@/lib/microsoft-request";
import { getTenant } from "@/server/corsair";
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

// Bind just the named reader to this turn. The model and background reports
// never receive these tools, their responses or a choice of accounts.
export async function readPersonalList(
  { userId, workspace, timeZone }: Identity,
  request: MicrosoftRequest | DeveloperRequest,
) {
  const { plugin, hinglish } = request;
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
            ? await tenant.vercel.api.items.list(
                request.explainLatest
                  ? { explainLatest: true }
                  : request.state
                    ? { state: request.state }
                    : {},
              )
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
  const allowed = gateTools({ [name]: reader }, userId, null, true);
  const result: unknown = await allowed[name]?.execute?.(
    {},
    { toolCallId: name, messages: [] },
  );
  const verified = z
    .strictObject({ text: z.string().min(1) })
    .safeParse(result);
  return verified.success ? verified.data.text : unavailable;
}
