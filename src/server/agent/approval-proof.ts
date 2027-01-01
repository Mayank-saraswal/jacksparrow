import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import type {
  AssistantTask,
  PendingAction,
  Prisma,
} from "../../../generated/prisma";
import {
  telegramConversation,
  telegramIds,
  type TelegramAdmission,
} from "@/server/channels/telegram-proof";
import { checkpoint, type Fence } from "@/server/scale/intent";
import { fingerprint } from "./revision";

type Tx = Prisma.TransactionClient;
export type Chat = {
  userId: string;
  conversationId: string;
  workspace: string | null;
  telegram?: TelegramAdmission;
};
export type ReplyProof = Chat & {
  incoming: string;
  ref: string;
  fence?: Fence;
};

export const send = /^(?:yes,? send it|haan,? bhej do|send it|bhej do)[.!]?$/i;
export const cancel =
  /^(?:no,? cancel|cancel it|nahi,? cancel(?: karo)?|mat bhejo|nahi bhejna)[.!]?$/i;
export function phrase(kind: string) {
  return kind === "send_email"
    ? "yes, send it"
    : "yes, " + kind.replaceAll("_", " ");
}
export function intent(kind: string, text: string) {
  if (cancel.test(text)) return "reject";
  if (
    (kind === "send_email" && send.test(text)) ||
    text.toLowerCase() === phrase(kind)
  )
    return "approve";
}

// Receipts exist only on the server. The reference shown in chat is a
// correlation key, never authority. No draft, chat text or secrets in scope.
const id = z.string().min(1);
const receipt = z.strictObject({
  v: z.literal(1),
  ref: z.string().uuid(),
  issued: z.number().int().positive(),
  request: id,
  preview: id,
  answer: id,
  transport: z
    .strictObject({ link: id, receipt: z.string().regex(/^[a-f0-9]{64}$/) })
    .nullable(),
});
type Receipt = z.infer<typeof receipt>;
const approvedScope = z.strictObject({ revision: receipt });
// Only these two pre-v1 shapes ever represented approvals. Never convert
// an effect receipt, a malformed v1 proof or a future version into a draft.
const legacyScope = z.union([
  z.strictObject({}),
  z.strictObject({
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    linkId: id.optional(),
  }),
]);
export const needsReview = (task: AssistantTask) =>
  legacyScope.safeParse(task.scope).success;

const digest = (...fields: unknown[]) =>
  createHash("sha256").update(JSON.stringify(fields)).digest("hex");
const fresh = (issued: number) => {
  const age = Date.now() - issued;
  return age >= 0 && age < 15 * 60_000;
};

// Bind the current authorization lifetime, not just the external account
// name. Locks are transaction-local. No provider call is made under them.
export async function audience(
  tx: Tx,
  a: PendingAction,
  workspace: string | null,
  link: string | null,
) {
  const { userId, conversationId } = a;
  if (!conversationId || conversationId.startsWith("bot-")) return;
  const [chat] = await tx.$queryRaw<{ title: string }[]>`
    SELECT title FROM chat_conversations WHERE id=${conversationId} AND user_id=${userId}
      AND workspace IS NOT DISTINCT FROM ${workspace}::text AND privacy_valid(user_id,workspace,created_at) FOR SHARE`;
  if (!chat) return;
  if (a.channel === "telegram") {
    if (
      !link ||
      workspace !== null ||
      chat.title !== "channel:telegram" ||
      conversationId !== telegramConversation(userId, link)
    )
      return;
    const [row] = await tx.$queryRaw<{ external: string; since: string }[]>`
      SELECT external_chat_id AS external,extract(epoch FROM linked_at)::text AS since
      FROM channel_links WHERE id=${link} AND user_id=${userId} AND channel='telegram' FOR SHARE`;
    return row && digest("telegram", link, row.external, row.since);
  }
  if (
    link ||
    a.channel !== "web" ||
    /^(tg-|wa-)/.test(conversationId) ||
    chat.title.startsWith("channel:")
  )
    return;
  if (workspace === null) return "personal";
  const [member] = await tx.$queryRaw<
    { id: string; role: string; since: string }[]
  >`
    SELECT id,role,extract(epoch FROM updated_at)::text AS since
    FROM memberships WHERE user_id=${userId} AND org_id=${workspace} FOR SHARE`;
  return member && digest("workspace", member.id, member.role, member.since);
}

type Preview = Pick<Receipt, "ref" | "issued" | "request">;
function cursor(
  a: PendingAction,
  workspace: string | null,
  version: number,
  audienceKey: string,
  p: Preview,
  content: string,
) {
  const hash = digest(
    "permission/v1",
    fingerprint(a, workspace),
    version,
    audienceKey,
    p.request,
    p.ref,
    p.issued,
    content,
  );
  return "permission/v1/" + p.ref + "/" + p.issued + "/" + hash;
}

export async function previewCursor(
  tx: Tx,
  a: PendingAction,
  chat: Chat,
  version: number,
  request: string,
  ref: string,
  content: string,
) {
  const key = await audience(
    tx,
    a,
    chat.workspace,
    chat.telegram?.linkId ?? null,
  );
  if (!key) return;
  return cursor(
    a,
    chat.workspace,
    version,
    key,
    { request, ref, issued: Date.now() },
    content,
  );
}

function consumed(token: string, p: Receipt, text: string) {
  return (
    "consumed/v1/" +
    digest(
      token,
      p.preview,
      p.answer,
      text,
      p.transport?.link,
      p.transport?.receipt,
    )
  );
}

// Run in the same transaction as both state transitions. A fresh snapshot
// after the conversation lock rejects a competing turn, edit or new proposal.
export async function consumeReply(
  tx: Tx,
  a: PendingAction,
  proof: ReplyProof,
  decision: "approve" | "reject",
) {
  const { userId, workspace, conversationId, incoming, telegram, ref, fence } =
    proof;
  if (
    !a.taskId ||
    a.userId !== userId ||
    a.conversationId !== conversationId ||
    (telegram ? a.channel !== "telegram" : a.channel !== "web")
  )
    throw Error("Wrong audience");
  if (fence) await checkpoint(fence, "active", tx);
  if (
    telegram &&
    (telegram.unsafe ||
      !telegram.receipt ||
      telegram.ref !== ref ||
      telegramIds(userId, telegram).incoming !== incoming)
  )
    throw Error("Unverified reply");
  await tx.$queryRaw`SELECT id FROM chat_conversations WHERE id=${conversationId} FOR UPDATE`;
  const key = await audience(tx, a, workspace, telegram?.linkId ?? null);
  const task = await tx.assistantTask.findFirstOrThrow({
    where: {
      id: a.taskId,
      userId,
      conversationId,
      workspace,
      kind: "approval",
      state: "waiting_for_approval",
      paused: false,
      attempts: 0,
    },
    select: { version: true },
  });
  const [answer, preview, request] = await tx.$queryRaw<
    {
      id: string;
      role: string;
      content: string;
      token: string | null;
      tied: boolean;
    }[]
  >`
    SELECT *,created_at = lead(created_at) OVER (ORDER BY created_at DESC,id DESC) AS tied FROM (
      SELECT id,role,content,summary_after_id AS token,created_at FROM chat_messages
      WHERE conversation_id=${conversationId} ORDER BY created_at DESC,id DESC LIMIT 4
    ) recent ORDER BY created_at DESC,id DESC LIMIT 3`;
  if (
    !key ||
    answer?.role !== "user" ||
    answer.id !== incoming ||
    answer.tied ||
    intent(a.kind, answer.content) !== decision ||
    preview?.role !== "assistant" ||
    !preview.token ||
    preview.tied ||
    request?.role !== "user" ||
    request.tied ||
    (await tx.pendingAction.count({
      where: { conversationId, userId, status: "pending" },
    })) !== 1
  )
    throw Error("Stale question");
  const prefix = telegram ? "telegram/" + telegram.receipt + "/" : "";
  const [scheme, version, shown, timestamp] = preview.token
    .slice(prefix.length)
    .split("/");
  if (scheme !== "permission" || version !== "v1" || shown !== ref)
    throw Error("Wrong preview");
  const issued = Number(timestamp);
  const proofRecord = receipt.parse({
    v: 1,
    ref,
    issued,
    request: request.id,
    preview: preview.id,
    answer: incoming,
    transport: telegram
      ? { link: telegram.linkId, receipt: telegram.receipt }
      : null,
  });
  const token = cursor(
    a,
    workspace,
    task.version,
    key,
    proofRecord,
    preview.content,
  );
  if (!fresh(issued) || preview.token !== prefix + token)
    throw Error("Expired or changed preview");
  await tx.chatMessage.update({
    where: {
      id: preview.id,
      summaryAfterId: preview.token,
      content: preview.content,
    },
    data: {
      summaryAfterId:
        decision === "approve"
          ? consumed(token, proofRecord, answer.content)
          : null,
    },
  });
  return { version: task.version, revision: proofRecord };
}

// Recompute against the consumed marker and actual messages at dispatch.
// An old digest, missing transcript or copied scope cannot authorize a write.
export async function confirmed(tx: Tx, a: PendingAction, task: AssistantTask) {
  const parsed = approvedScope.safeParse(task.scope);
  if (
    !parsed.success ||
    task.id !== a.taskId ||
    task.userId !== a.userId ||
    task.kind !== "approval" ||
    !task.conversationId ||
    task.conversationId !== a.conversationId ||
    task.state !== "queued" ||
    task.attempts ||
    task.paused ||
    !a.expiresAt ||
    a.expiresAt <= new Date() ||
    task.expiresAt <= new Date()
  )
    return false;
  const p = parsed.data.revision;
  const key = await audience(tx, a, task.workspace, p.transport?.link ?? null);
  if (!key || !fresh(p.issued)) return false;
  const rows = await tx.$queryRaw<
    { id: string; role: string; content: string; token: string | null }[]
  >`
    SELECT id,role,content,summary_after_id AS token FROM chat_messages
    WHERE conversation_id=${task.conversationId} AND id IN (${p.request},${p.preview},${p.answer})
    ORDER BY created_at,id FOR SHARE`;
  const [request, preview, answer] = rows;
  if (
    request?.role !== "user" ||
    request.id !== p.request ||
    preview?.role !== "assistant" ||
    preview.id !== p.preview ||
    answer?.role !== "user" ||
    answer.id !== p.answer ||
    intent(a.kind, answer.content) !== "approve"
  )
    return false;
  const token = cursor(
    a,
    task.workspace,
    task.version - 1,
    key,
    p,
    preview.content,
  );
  return preview.token === consumed(token, p, answer.content)
    ? { key, link: p.transport?.link ?? null }
    : false;
}
