import "server-only";
import { randomUUID } from "node:crypto";
import {
  cancel,
  intent,
  phrase,
  previewCursor,
  send,
  type Chat,
  type ReplyProof,
} from "./approval-proof";
import { db } from "@/server/db";
import { accountLabel } from "./binding";
import { decide } from "./approval";

const unavailable =
  "I can’t match that reply to one current draft. Check Activity and ask “review draft” in the original chat.";
async function single(
  { userId, conversationId, workspace, telegram }: Chat,
  replying = false,
) {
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
    (!replying && a.expiresAt <= new Date())
  )
    return;
  const task = await db.assistantTask.findFirst({
    select: { version: true },
    where: {
      id: a.taskId,
      kind: "approval",
      userId,
      conversationId,
      workspace,
      state: "waiting_for_approval",
      paused: false,
      ...(!replying && { expiresAt: { gt: new Date() } }),
    },
  });
  if (task) return { ...a, version: task.version };
}
export async function question(
  chat: Chat,
  request: string,
  ids?: string[],
  prefix = "",
) {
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
  const text = [
    "Draft for review · " + accountLabel(a.binding),
    details,
    "Expires " + a.expiresAt!.toISOString(),
    "Should I " +
      (a.kind === "send_email"
        ? "send this email"
        : a.kind.replaceAll("_", " ")) +
      (chat.telegram
        ? "? Use Reply on this exact message within 15 minutes. Say “"
        : "? Reply within 15 minutes before expiry. Say “") +
      phrase(a.kind) +
      "”" +
      (a.kind === "send_email" ? " or “haan bhej do”" : "") +
      " to confirm, or “no, cancel” to stop.",
    "Draft ref " + ref,
  ].join("\n\n");
  const cursor = await previewCursor(
    db,
    a,
    chat,
    a.version,
    request,
    ref,
    prefix + text,
  );
  return cursor ? { text, cursor } : { text: unavailable, cursor: "" };
}
export async function permissionReply(
  chat: Chat,
  incoming: string,
  text: string,
  ref: string | undefined,
  allowed: boolean,
  fence?: ReplyProof["fence"],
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
  // An exact reply arriving at the action deadline can close an expired
  // draft. It still needs the full proof and cannot queue an expired write.
  const a = await single(chat, true);
  if (!a) return unavailable;
  if (chat.telegram && (!chat.telegram.receipt || chat.workspace))
    return unavailable;
  const decision = intent(a.kind, text);
  if (!decision)
    return "I didn’t act. Ask “review draft” to check the exact action again.";
  try {
    return (
      await decide(chat.userId, a.id, decision, {
        ...chat,
        incoming,
        ref,
        fence,
      })
    ).summary;
  } catch {
    return unavailable;
  }
}
