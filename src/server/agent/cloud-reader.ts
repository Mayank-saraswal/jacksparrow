import "server-only";
import { tool } from "ai";
import { z } from "zod";
import {
  cloudSubjects,
  maxCloudflarePage,
  type CloudInput,
  type CloudTurn,
} from "@/lib/cloud-request";
import { getCloudTenant } from "@/server/corsair";
import { gateTools } from "./policy";

// Endpoints return display labels and enum values only. Reject a malformed
// page as a whole rather than implying an empty result or a complete list.
const page = z.strictObject({
  items: z
    .array(
      z
        .string()
        .min(1)
        .max(256)
        .regex(
          /^[\p{L}\p{M}\p{N}\p{Extended_Pictographic}\p{Emoji_Modifier} “”…·#.,'()–_&!+%-]+$/u,
        ),
    )
    .max(5),
  more: z.boolean(),
});

export async function readCloud(
  userId: string,
  request: CloudTurn,
): Promise<string> {
  if ("clarification" in request) return request.clarification;
  const { plugin, hinglish: hi } = request;
  const zonePage = plugin === "cloudflare" ? request.page : undefined;
  const heading =
    cloudSubjects[plugin] + (zonePage ? " · Page " + zonePage : "");
  const unavailable = hi
    ? heading +
      " verify nahi hue. Web par Connectors mein connection aur read permission check karo."
    : "I couldn’t verify " +
      heading +
      ". Check the connection and read access under Connectors on the web.";
  if (!userId || userId === "default" || userId.startsWith("org:"))
    return unavailable;

  // No model-selected tools or arguments. gateTools checks the binding before
  // and after the fetch, including disconnects while the response is in flight.
  const input: CloudInput =
    plugin === "higgsfield"
      ? { requestId: request.requestId }
      : zonePage !== undefined
        ? { page: zonePage }
        : {};
  const reader = tool({
    inputSchema: z.strictObject({}),
    execute: async () => getCloudTenant(userId, plugin).api.items.list(input),
  });
  const allowed = gateTools({ [plugin]: reader }, userId, null, true);
  const result: unknown = await allowed[plugin]?.execute?.(
    {},
    { toolCallId: plugin, messages: [] },
  );
  const data = page.safeParse(result).data;
  if (!data || (data.more && !data.items.length)) return unavailable;
  if (plugin === "higgsfield") {
    if (data.more || data.items.length !== 1) return unavailable;
    return heading + " · " + data.items[0];
  }
  const lines = [heading, ...data.items.map((item) => "• " + item)];
  if (data.more) {
    const next = (zonePage ?? 1) + 1;
    const hint =
      plugin !== "cloudflare" || next > maxCloudflarePage
        ? ""
        : hi
          ? ` “Cloudflare ke zones ka page ${next} dikhao” likho.`
          : ` Ask “Show my Cloudflare zones page ${next}”.`;
    lines.push(
      (hi
        ? "Adhuri list · aur entries ho sakti hain."
        : "Partial list · more entries may be available.") + hint,
    );
  } else if (!data.items.length && zonePage) {
    lines.push(
      hi ? "Is page par koi zone nahi mila." : "No zones found on this page.",
    );
  } else if (!data.items.length) {
    lines.push(hi ? "Koi entry nahi mili." : "No entries found.");
  }
  return lines.join("\n\n");
}
