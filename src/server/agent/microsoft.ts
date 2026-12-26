import "server-only";
import { tool } from "ai";
import { z } from "zod";
import type { MicrosoftRequest } from "@/lib/microsoft-request";
import { getTenant } from "@/server/corsair";
import type { Identity } from "./goals";
import { microsoftDisplay } from "./microsoft-display";
import { gateTools } from "./policy";

const readers = {
  onedrive: ["oneDriveRoot", "OneDrive"],
  outlookcalendar: ["outlookAgenda", "Outlook Calendar"],
  powerbi: ["powerBIWorkspaces", "Power BI"],
} as const;

// Bind just the named reader to this turn. The model and background reports
// never receive these tools, their responses or a choice of accounts.
export async function readMicrosoft(
  { userId, workspace, timeZone }: Identity,
  request: MicrosoftRequest,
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
      const now = new Date();
      const raw =
        plugin === "outlookcalendar"
          ? await tenant.outlookcalendar.api.items.list({
              startDateTime: now.toISOString(),
              endDateTime: new Date(+now + 86_400_000).toISOString(),
            })
          : await tenant[plugin].api.items.list({});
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
