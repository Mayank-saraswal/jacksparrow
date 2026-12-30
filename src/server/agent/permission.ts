import "server-only";
import { randomUUID } from "node:crypto";
import { fingerprint } from "./revision";
import { db } from "@/server/db";
import { accountLabel } from "./binding";
import { decide } from "./approval";

type Chat = {
  userId: string;
  conversationId: string;
  workspace: string | null;
  telegram?: { linkId: string; receipt: string | null };
};
const unavailable =
  "I can’t match that reply to one current draft. Check Activity and ask “review draft” in the original chat.";
const send = /^(?:yes,? send it|haan,? bhej do|send it|bhej do)[.!]?$/i;
const cancel =
  /^(?:no,? cancel|cancel it|nahi,? cancel karo|mat bhejo|nahi bhejna)[.!]?$/i;
function phrase(kind: string) {
  return kind === "send_email"
    ? "yes, send it"
    : "yes, " + kind.replaceAll("_", " ");
}
async function single({ userId, conversationId, workspace, telegram }: Chat) {
  const rows = await db.pendingAction.findMany({
    where: { userId, conversationId, status: "pending" },
    take: 2,
  });
  const a = rows[0];
  if (
    rows.length !== 1 ||
    !a?.taskId ||
    a.channel !== (telegram ? "telegram" : "web") ||
    !a.binding ||
    !a.expiresAt ||
    a.expiresAt <= new Date()
  )
    return;
  if (
    await db.assistantTask.findFirst({
      where: {
        id: a.taskId,
        kind: "approval",
        userId,
        conversationId,
        workspace,
        state: "waiting_for_approval",
        paused: false,
        expiresAt: { gt: new Date() },
      },
    })
  )
    return a;
}
export async function question(chat: Chat, ids?: string[]) {
  const a = await single(chat);
  if (!a || (ids && (ids.length !== 1 || a.id !== ids[0])))
    return { text: unavailable, cursor: "" };
  const ref = randomUUID();
  const display = (value: unknown): string => {
    if (Array.isArray(value)) return value.map(display).join(", ") || "(none)";
    if (typeof value !== "string") return JSON.stringify(value);
    return value
      .replace(
        /[\u202a-\u202e\u2066-\u2069\u200b-\u200f]/g,
        (c) => "\\u" + c.charCodeAt(0).toString(16),
      )
      .replace(/\n/g, "\n    ");
  };
  const fields = Object.entries(a.draftPayload as Record<string, unknown>);
  const order = ["to", "cc", "bcc", "subject", "body", "html"];
  const rank = (key: string) =>
    order.includes(key) ? order.indexOf(key) : order.length;
  const details = fields
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([key, value]) => {
      const label =
        key.charAt(0).toUpperCase() +
        key.slice(1).replace(/[A-Z]/g, (c) => " " + c.toLowerCase());
      return label + " · " + (display(value) || "(empty)");
    })
    .join("\n");
  return {
    text: [
      "Draft for review · " + accountLabel(a.binding),
      details,
      "Expires " + a.expiresAt!.toISOString(),
      "Should I " +
        (a.kind === "send_email"
          ? "send this email"
          : a.kind.replaceAll("_", " ")) +
        (chat.telegram
          ? "? Use Reply on this exact message within 15 minutes. Say “"
          : "? Reply “") +
        phrase(a.kind) +
        "”" +
        (a.kind === "send_email" ? " or “haan bhej do”" : "") +
        " to confirm, or “no, cancel” to stop.",
      "Draft ref " + ref,
    ].join("\n\n"),
    cursor: "permission/" + ref + "/" + fingerprint(a, chat.workspace),
  };
}
export async function permissionReply(
  chat: Chat,
  incoming: string,
  text: string,
  ref: string | undefined,
  allowed: boolean,
) {
  if (!ref)
    return send.test(text) || cancel.test(text)
      ? allowed
        ? unavailable
        : "I can’t verify this reply here. Review the action in Hedwigs Activity."
      : undefined;
  if (!allowed) return unavailable;
  if (
    !/^(yes|no|haan|nahi|send|bhej|cancel|mat|okay|ok|approve|reject)\b/i.test(
      text,
    )
  )
    return undefined;
  const a = await single(chat);
  if (!a) return unavailable;
  if (chat.telegram && (!chat.telegram.receipt || chat.workspace))
    return unavailable;
  const cursor =
    (chat.telegram ? "telegram/" + chat.telegram.receipt + "/" : "") +
    "permission/" +
    ref +
    "/" +
    fingerprint(a, chat.workspace);
  const decision = cancel.test(text)
    ? "reject"
    : (a.kind === "send_email" && send.test(text)) ||
        text.toLowerCase() === phrase(a.kind)
      ? "approve"
      : null;
  if (!decision)
    return "I didn’t act. Ask “review draft” to check the exact action again.";
  try {
    return (
      await decide(chat.userId, a.id, decision, a.channel, {
        linkId: chat.telegram?.linkId,
        workspace: chat.workspace,
        conversationId: chat.conversationId,
        incoming,
        cursor,
        digest: fingerprint(a, chat.workspace),
      })
    ).summary;
  } catch {
    return unavailable;
  }
}
