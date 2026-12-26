import { getOAuthAccessToken, type KeyBuilderContext } from "corsair/core";
import { z } from "zod";

export const microsoftScopes = {
  onedrive: "Files.Read",
  outlookcalendar: "Calendars.ReadBasic",
  powerbi: "https://analysis.windows.net/powerbi/api/Workspace.Read.All",
} as const;

const empty = z.strictObject({});
const calendarWindow = z
  .strictObject({
    startDateTime: z.iso.datetime(),
    endDateTime: z.iso.datetime(),
  })
  .refine(({ startDateTime, endDateTime }) => {
    const duration = Date.parse(endDateTime) - Date.parse(startDateTime);
    return duration > 0 && duration <= 86_400_000;
  });

// Count the decoded body too. A compressed or chunked response may have no
// useful Content-Length. Never follow a provider's continuation link.
async function page(response: Response): Promise<unknown> {
  const limit = 128 * 1024;
  const reader = response.body?.getReader();
  if (!reader) throw Error("Missing Microsoft response");
  try {
    if (
      response.status !== 200 ||
      Number(response.headers.get("content-length")) > limit
    )
      throw Error("Unexpected Microsoft response");
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let text = "";
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw Error("Microsoft response too large");
      text += decoder.decode(value, { stream: true });
    }
    const data: unknown = JSON.parse(text + decoder.decode());
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw Error("Invalid Microsoft response");
    return data;
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

type OAuth = { authType: "oauth_2" };

// Separate OAuth clients and tenant accounts. The existing Outlook plugin
// also exposes write operations and must never supply these readers' tokens.
function reader<Id extends keyof typeof microsoftScopes, Input>(
  id: Id,
  schema: z.ZodType<Input>,
  url: (args: Input) => string,
) {
  const audience = id === "powerbi" ? "organizations" : "common";
  const issuer = `https://login.microsoftonline.com/${audience}/oauth2/v2.0`;
  const scopes = ["offline_access", microsoftScopes[id]];
  const tokenUrl = issuer + "/token";
  return {
    id,
    options: { authType: "oauth_2" as const },
    oauthConfig: {
      providerName: "Microsoft",
      authUrl: issuer + "/authorize",
      tokenUrl,
      scopes,
    },
    async keyBuilder(
      ctx: KeyBuilderContext<OAuth>,
      source: "endpoint" | "webhook",
    ) {
      if (
        source !== "endpoint" ||
        ctx.authType !== "oauth_2" ||
        !ctx.tenantId ||
        ctx.tenantId === "default" ||
        ctx.tenantId.startsWith("org:")
      )
        throw Error("Unsupported Microsoft authorization");
      return getOAuthAccessToken(ctx, {
        plugin: id,
        tokenUrl,
        extraParams: { scope: scopes.join(" ") },
      }).catch(() => {
        throw Error("Could not authorize Microsoft reader");
      });
    },
    // Corsair's default handler logs the caller's input on failure.
    errorHandlers: {
      DEFAULT: { match: () => true, handler: async () => ({ maxRetries: 0 }) },
    },
    endpointMeta: {
      "items.list": {
        riskLevel: "read" as const,
        description: "List the first six items",
      },
    },
    endpoints: {
      items: {
        async list({ key }: { key: string }, input: Input) {
          try {
            if (!key) throw Error("Missing key");
            const response = await fetch(url(schema.parse(input)), {
              method: "GET",
              headers: {
                Authorization: "Bearer " + key,
                Accept: "application/json",
                ...(id === "outlookcalendar" && {
                  Prefer: 'outlook.timezone="UTC"',
                }),
              },
              redirect: "error",
              cache: "no-store",
              signal: AbortSignal.timeout(6000),
            });
            return await page(response);
          } catch {
            throw Error("Could not verify Microsoft results");
          }
        },
      },
    },
  };
}

const graph = "https://graph.microsoft.com/v1.0/me";

export function microsoftReaders() {
  return [
    reader(
      "onedrive",
      empty,
      () => graph + "/drive/root/children?$select=name,folder&$top=6",
    ),
    reader(
      "outlookcalendar",
      calendarWindow,
      (window) =>
        graph +
        "/calendarView?$select=subject,start,end,isCancelled&$orderby=start/dateTime&$top=6&" +
        new URLSearchParams(window).toString(),
    ),
    reader(
      "powerbi",
      empty,
      () => "https://api.powerbi.com/v1.0/myorg/groups?$top=6",
    ),
  ] as const;
}
