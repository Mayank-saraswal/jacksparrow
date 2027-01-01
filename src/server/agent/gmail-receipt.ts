import { connector } from "@/server/scale/scope";
import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { getTenant } from "@/server/scale/tenant";
import { sendEmailSchema, type SendEmailInput } from "@/lib/pending-kinds";
import { accountKey } from "./binding";
import { gateTools } from "./policy";

const message = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,192}$/),
  threadId: z.string().min(1),
});
const uniqueHit = z.object({
  messages: z.tuple([message]),
  nextPageToken: z.never().optional(),
});
const metadata = message.extend({
  labelIds: z.array(z.string()),
  payload: z.object({
    headers: z.array(z.object({ name: z.string(), value: z.string() })).max(32),
  }),
});
const fields = ["Message-ID", "To", "Cc", "Bcc", "Subject"];

export const sentMessageId = (actionId: string) =>
  actionId + "@actions.hedwigs.site";

function matchesHeaders(
  headers: z.infer<typeof metadata>["payload"]["headers"],
  expected: string,
  draft: SendEmailInput,
) {
  const single = (key: string) => {
    const matches = headers.filter((h) => h.name.toLowerCase() === key);
    if (matches.length > 1) throw Error("Ambiguous header");
    return matches[0]?.value;
  };
  const recipients = (key: string, addresses: string[] = []) => {
    const actual =
      single(key)
        ?.split(",")
        .map((a) => a.trim()) ?? [];
    return (
      actual.length === addresses.length &&
      actual.every((a, i) => a === addresses[i])
    );
  };
  return (
    single("message-id") === expected &&
    single("subject") === draft.subject &&
    recipients("to", draft.to) &&
    recipients("cc", draft.cc) &&
    recipients("bcc", draft.bcc)
  );
}

// Corsair Gmail 0.1.4 joins metadataHeaders with commas and caches partial
// messages. Use its bound tenant token for repeated headers and narrow fields.
export async function readSent(
  userId: string,
  actionId: string,
  binding: string,
  payload: unknown,
  expiresAt?: Date,
  calls?: { reads: number },
  current?: () => Promise<boolean>,
) {
  if (expiresAt && expiresAt <= new Date()) throw Error("Check expired");
  const draft = sendEmailSchema.parse(payload);
  const expected = "<" + sentMessageId(actionId) + ">";
  const tools = gateTools(
    {
      gmailReceipt: tool({
        inputSchema: z.strictObject({}),
        execute: async () => {
          const remaining = expiresAt
            ? expiresAt.getTime() - Date.now()
            : 10000;
          if (remaining <= 0) throw Error("Check expired");
          const signal = AbortSignal.timeout(Math.min(remaining, 10000));
          const token = await getTenant(userId).gmail.keys.get_access_token();
          const get = async (path: string, params: URLSearchParams) => {
            const check = async () => {
              if (
                !token ||
                (await accountKey(userId, "gmail")) !== binding ||
                (current && !(await current())) ||
                (expiresAt && expiresAt <= new Date())
              )
                throw Error("Check unavailable");
              signal.throwIfAborted();
            };
            return connector(
              "gmail",
              "verify",
              async (attempt) => {
                if (calls) calls.reads++;
                const response = await fetch(
                  "https://gmail.googleapis.com/gmail/v1/users/me/messages" +
                    path +
                    "?" +
                    params.toString(),
                  {
                    method: "GET",
                    headers: { Authorization: "Bearer " + token },
                    redirect: "error",
                    cache: "no-store",
                    signal: AbortSignal.any([signal, attempt]),
                  },
                );
                if (!response.ok)
                  throw Object.assign(Error("Gmail unavailable"), {
                    status: response.status,
                    headers: response.headers,
                  });
                return response.json() as Promise<unknown>;
              },
              check,
            );
          };
          const {
            messages: [hit],
          } = uniqueHit.parse(
            await get(
              "",
              new URLSearchParams({
                q: "rfc822msgid:" + expected,
                labelIds: "SENT",
                maxResults: "2",
                fields: "messages(id,threadId),nextPageToken",
              }),
            ),
          );
          if (draft.threadId && hit.threadId !== draft.threadId)
            throw Error("Unexpected thread");
          const params = new URLSearchParams({
            format: "metadata",
            fields: "id,threadId,labelIds,payload/headers",
          });
          for (const field of fields) params.append("metadataHeaders", field);
          const sent = metadata.parse(await get("/" + hit.id, params));
          if (
            sent.id !== hit.id ||
            sent.threadId !== hit.threadId ||
            !sent.labelIds.includes("SENT") ||
            !matchesHeaders(sent.payload.headers, expected, draft)
          )
            throw Error("Unverified message");
          return hit;
        },
      }),
    },
    userId,
    null,
    true,
    { gmail: binding },
  );
  const result: unknown = await tools.gmailReceipt?.execute?.(
    {},
    { toolCallId: "gmailReceipt", messages: [] },
  );
  const verified = message.safeParse(result);
  if (
    !verified.success ||
    (current && !(await current())) ||
    (expiresAt && expiresAt <= new Date())
  )
    throw Error("Unverified Sent receipt");
  return {
    ...verified.data,
    summary: "Verified in Sent for " + draft.to.join(", "),
  };
}
