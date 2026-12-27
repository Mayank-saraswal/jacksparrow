import "server-only";
import { tool } from "ai";
import { z } from "zod";
import {
  cloudPageExample,
  cloudSubjects,
  supabaseStatuses,
  maxCloudPage,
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
  const numbered = plugin === "cloudflare" || plugin === "supabase";
  const requestedPage = numbered ? request.page : undefined;
  const zoneStatus = plugin === "cloudflare" ? request.status : undefined;
  const statuses = plugin === "supabase" && request.statuses;
  const search = plugin === "neon" ? request.search : undefined;
  const subject =
    search !== undefined
      ? "Neon project matches"
      : statuses
        ? supabaseStatuses
        : cloudSubjects[plugin];
  const heading =
    subject +
    (zoneStatus ? " · " + zoneStatus : "") +
    (requestedPage ? " · Page " + requestedPage : "");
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
  const input: CloudInput = {};
  if (plugin === "higgsfield") input.requestId = request.requestId;
  if (requestedPage !== undefined) input.page = requestedPage;
  if (zoneStatus) input.status = zoneStatus;
  if (statuses) input.statuses = true;
  if (search !== undefined) input.search = search;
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
    const next = (requestedPage ?? 1) + 1;
    let hint = "";
    if (search !== undefined) {
      hint = hi
        ? " Project ke naam ya ID ka thoda aur hissa likho."
        : " Try a more specific part of the project name or ID.";
    } else if (plugin === "neon") {
      hint = hi
        ? ' Naam ya ID se dhoondo, jaise “Mere Neon projects mein "demo" dhoondo”.'
        : ' Search by name or ID, e.g. “Find my Neon projects matching "demo"”.';
    } else if (numbered && next <= maxCloudPage) {
      const prompt = cloudPageExample(plugin, next, hi, input);
      hint = hi ? ` “${prompt}” likho.` : ` Ask “${prompt}”.`;
    }
    lines.push(
      (hi
        ? "Adhuri list · aur entries ho sakti hain."
        : "Partial list · more entries may be available.") + hint,
    );
  } else if (!data.items.length && search !== undefined) {
    lines.push(
      hi ? "Koi matching project nahi mila." : "No matching projects found.",
    );
  } else if (!data.items.length && zoneStatus && !requestedPage) {
    lines.push(
      hi
        ? `Koi ${zoneStatus} zone nahi mila.`
        : `No ${zoneStatus} zones found.`,
    );
  } else if (!data.items.length && requestedPage) {
    const item = plugin === "supabase" ? "project" : "zone";
    lines.push(
      hi
        ? `Is page par koi ${item} nahi mila.`
        : `No ${item}s found on this page.`,
    );
  } else if (!data.items.length) {
    lines.push(hi ? "Koi entry nahi mili." : "No entries found.");
  }
  return lines.join("\n\n");
}
