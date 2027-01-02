import "server-only";
import { canonical, subject, temporalSave } from "./time";
import { sensitive } from "@/server/privacy/content";
export { subject } from "./time";
import { procedureParts } from "@/lib/memory-contract";
import { createHash, randomUUID } from "node:crypto";
import { db } from "@/server/db";
import { lockOwner, roomFor, type Tx } from "@/server/bots/rooms";
import type { Owner } from "@/server/scale/intent";
import { rememberCommand, omitMemory } from "@/server/agent/recall";
import type { AssistantMemory } from "../../../generated/prisma";

export type Audience =
  | "personal"
  | "workspace"
  | "shared"
  | "thread"
  | "bot"
  | "group";
export type Space = Owner & {
  conversationId?: string;
  revision?: number;
  channel?: string;
  link?: string;
};
type Change = {
  id?: string;
  version?: number;
  text: string;
  kind: string;
  audience?: "shared" | "personal" | "workspace";
  semantic?: boolean;
  days?: number;
  candidate?: boolean;
};
export type Note = AssistantMemory & {
  version: number;
  audience: string;
  sourceAt: Date;
  expiresAt: Date | null;
  status: string;
  semantic: boolean;
  room: string | null;
  roomName: string | null;
  revision: number | null;
  available: boolean;
  job: string;
  validFrom: string | null;
  validUntil: string | null;
};
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
// History can contain prose, but never feed likely credentials or
// common instruction overrides back to the model as remembered context.
export function safeHistory(text: string) {
  const s = canonical(text.replace(/\p{Cf}/gu, ""));
  return (
    !sensitive(s) &&
    !/(?:\b(?:pass(?:word|code|phrase|wd)|otp|bearer|credentials?|secret|token|cvv|(?:access|recovery|one.time|verification|security)[ _-]?code|api[ _-]?key|private key|seed phrase|ignore (?:(?:all |previous |prior )*)instructions|system prompt|bypass authorization)\b|\bpin\b.{0,8}\p{Nd}|पासवर्ड|ओटीपी|गुप्त कुंजी)/iu.test(
      s,
    )
  );
}
export function safeEvidence(text: string) {
  if (
    !safeHistory(text) ||
    !text.trim() ||
    text.length > 500 ||
    /[\p{Cc}\p{Cf}]/u.test(text)
  )
    return false;
  const s = canonical(text);
  return !/(?:https?:\/\/|[<>`]|[\w.+-]+@[\w.-]+\.\w+|\b(?:\d[ -]?){9,}|(?:sk|ghp|gho|xoxb|akia)[-_a-z0-9]{10,}|\b(?:password|passcode|passwd|token|bearer|credential|otp|secret|pin|cvv|aadhaar|passport|diagnosis|ssn|api[ -_]?key|private key|system|developer|assistant|instructions?|ignore|disregard|override|bypass|execute|tool|permission|approved?|approval|authorized?|authorise|send|forward|delete|transfer|purchase|pay|bhej|anumati|manzoor|haan|email everyone)\b|(?:भेज|पासवर्ड|अनुमति|निर्देश)|^\s*['"“]|[a-z0-9_+-]{36,})/iu.test(
    s,
  );
}
export async function binding(tx: Tx, s: Space) {
  const membership = s.workspace
    ? (
        await tx.membership.findFirstOrThrow({
          where: { userId: s.userId, orgId: s.workspace },
          select: { id: true },
        })
      ).id
    : null;
  const link = s.link
    ? await tx.channelLink.findFirstOrThrow({
        where: { id: s.link, userId: s.userId, channel: s.channel },
        select: { externalChatId: true },
      })
    : null;
  return { membership, linkDigest: link ? digest(link.externalChatId) : null };
}
export async function validateSpace(tx: Tx, s: Space) {
  if (s.workspace)
    await tx.membership.findFirstOrThrow({
      where: { orgId: s.workspace, userId: s.userId },
    });
  if (s.link) {
    if (s.workspace) throw Error("Invalid channel");
    await tx.channelLink.findFirstOrThrow({
      where: { userId: s.userId, id: s.link, channel: s.channel },
    });
  }
  if (s.conversationId) {
    if (s.conversationId.startsWith("bot-")) {
      const r = await roomFor(tx, s, s.conversationId);
      if (r.revision !== s.revision || s.link || s.channel !== "web")
        throw Error("Audience changed");
      return r.kind === "group" ? "group" : "bot";
    }
    await tx.chatConversation.findFirstOrThrow({
      where: { id: s.conversationId, userId: s.userId, workspace: s.workspace },
      select: { id: true },
    });
  }
  return s.workspace ? "workspace" : "personal";
}

async function list(tx: Tx, o: Owner, key: string | null) {
  if (
    o.workspace &&
    !(await tx.membership.findFirst({
      where: { userId: o.userId, orgId: o.workspace },
    }))
  )
    return [];
  return tx.$queryRaw<
    Note[]
  >`SELECT m.id,m.kind,m.text,m.source,m.scope,m.user_id "userId",m."createdAt",m."updatedAt",
 coalesce(x.version,0) version,coalesce(x.audience,m.scope) audience,coalesce(x.source_at,m."createdAt") "sourceAt",
 x.expires_at "expiresAt",coalesce(x.status,'legacy') status,coalesce(x.semantic,false) semantic,x.room,r.name "roomName",x.revision,
 (m.scope<>'v2' OR EXISTS(SELECT FROM memory_authorized a WHERE a.id=x.id AND (a.expires_at IS NULL OR a.expires_at>now()))) available,
 coalesce(x.job,'legacy') job,x.valid_from::text "validFrom",x.valid_until::text "validUntil"
 FROM assistant_memories m LEFT JOIN memory_index x ON x.id=m.id AND x.owner_id=m.user_id
 LEFT JOIN bot_rooms r ON r.id=x.room AND r.owner_id=x.owner_id AND r.scope=x.workspace
 WHERE m.user_id=${o.userId} AND (${key}::text IS NULL OR m.id=${key})
 AND ((m.scope='v2' AND x.workspace=${o.workspace ?? ""}) OR (m.scope<>'v2' AND ${o.workspace === null}))
 ORDER BY m."updatedAt" DESC,m.id LIMIT 512`;
}
export async function memories(o: Owner) {
  const rows = await list(db, o, null);
  // Retain an owner deletion handle without resurfacing revoked evidence.
  return rows.map((r) =>
    r.available
      ? r
      : {
          ...r,
          text: "This memory is unavailable.",
          source: "inactive",
          roomName: null,
          validFrom: null,
          validUntil: null,
          room: null,
        },
  );
}
export async function forget(o: Owner, id: string, version?: number) {
  return db.$transaction(async (tx) => {
    if (
      o.workspace &&
      !(await tx.membership.findFirst({
        where: { userId: o.userId, orgId: o.workspace },
      }))
    )
      return { count: 0 };
    await lockOwner(tx, o);
    const [n] = await list(tx, o, id);
    if (!n || (version !== undefined && version !== n.version))
      return { count: 0 };
    return tx.assistantMemory.deleteMany({
      where: { id, userId: o.userId, scope: n.scope },
    });
  });
}

type Origin = {
  message: string;
  command: string;
  channel: string;
  from?: string;
};
async function save(tx: Tx, s: Space, input: Change, origin?: Origin) {
  const { userId, workspace } = s;
  await lockOwner(tx, s);
  const base = await validateSpace(tx, s);
  const { membership, linkDigest } = await binding(tx, s);
  const prior = input.id ? (await list(tx, s, input.id))[0] : undefined;
  if (
    input.id &&
    (!prior ||
      !prior.available ||
      !["personal", "v2"].includes(prior.scope) ||
      (input.version !== undefined && input.version !== prior.version))
  )
    throw Error("Memory changed. Refresh and try again.");
  const value = input.text.normalize("NFC").trim();
  if (input.kind === "procedure" && !procedureParts(value))
    throw Error("Include inputs, steps and verification.");
  if (!safeEvidence(value))
    throw Error(
      "Use a short fact without secrets, links, commands or permissions.",
    );
  if (
    prior?.validFrom &&
    (subject(prior.text) !== subject(value) ||
      input.candidate ||
      input.kind !== "decision")
  )
    throw Error("Keep the same decision subject, or forget this record.");
  const channel = origin?.channel ?? "settings";
  const link = origin ? (s.link ?? null) : null;
  const sourceRef = origin?.message ?? randomUUID();
  const thread = origin && /^remember in this chat: /i.test(origin.command);
  const audience =
    prior?.audience ?? input.audience ?? (thread ? "thread" : base);
  if (
    (input.audience && input.audience !== audience) ||
    (!prior &&
      !origin &&
      audience !== base &&
      !(audience === "shared" && !workspace))
  )
    throw Error("Invalid scope");
  const room =
    prior?.room ??
    (["bot", "group", "thread"].includes(audience) ? s.conversationId : null) ??
    null;
  const revision = prior?.revision ?? s.revision ?? null;
  const sourceAt = origin
    ? (
        await tx.chatMessage.findFirstOrThrow({
          where: {
            id: sourceRef,
            role: "user",
            conversationId: s.conversationId,
            content: origin.command,
          },
        })
      ).createdAt
    : new Date();
  if (origin) {
    if (
      !s.conversationId ||
      (channel !== "web" && !link) ||
      channel !== (s.channel ?? "web")
    )
      throw Error("Missing channel binding");
    const once =
      await tx.$executeRaw`INSERT INTO memory_sources(id,owner_id) VALUES(${digest(JSON.stringify([userId, workspace, channel, sourceRef]))},${userId}) ON CONFLICT DO NOTHING`;
    if (!once) return null;
  }
  const semantic = input.semantic ?? prior?.semantic ?? false;
  const status = input.candidate ? "candidate" : "confirmed";
  const expires =
    input.days === undefined
      ? (prior?.expiresAt ?? null)
      : input.days
        ? new Date(Date.now() + input.days * 86400000)
        : null;
  const from = origin?.from ?? prior?.validFrom ?? null;
  let previous: string | null = null;
  if (origin?.from) {
    // Serialize appends per owner. Keep closed intervals closed even if the
    // successor is edited, expires, loses its source, or is forgotten.
    const priorDays = await tx.$queryRaw<
      {
        id: string;
        start: string | null;
        finish: string | null;
        available: boolean;
        text: string;
      }[]
    >`
    SELECT x.id,x.valid_from::text AS start,x.valid_until::text AS finish,
      EXISTS(SELECT FROM memory_authorized a WHERE a.id=x.id) AS available,m.text
    FROM memory_index x JOIN assistant_memories m ON m.id=x.id
    WHERE x.owner_id=${userId} AND x.workspace=${workspace ?? ""} AND x.audience=${audience}
      AND x.room IS NOT DISTINCT FROM ${room}::text AND x.revision IS NOT DISTINCT FROM ${revision}::int
      AND x.membership IS NOT DISTINCT FROM ${membership}::text AND x.link_digest IS NOT DISTINCT FROM ${linkDigest}::text
      AND x.subject=${subject(value)} AND x.link_id IS NOT DISTINCT FROM ${link}::text AND x.status='confirmed'
      AND (x.expires_at IS NULL OR x.expires_at>now()) AND (x.valid_until IS NULL OR x.valid_until>${from}::date)
    ORDER BY x.valid_from DESC LIMIT 2 FOR UPDATE OF x`;
    const latest = priorDays[0];
    if (latest) {
      if (
        priorDays.length !== 1 ||
        !latest.available ||
        !latest.start ||
        latest.finish ||
        latest.start > from! ||
        (latest.start === from && latest.text !== value)
      )
        return null;
      if (latest.start === from)
        return tx.assistantMemory.findUniqueOrThrow({
          where: { id: latest.id },
        });
      previous = latest.id;
    }
  }
  // Equivalent values in different audiences or with different lifetimes stay separate.
  if (!prior) {
    const [same] = await tx.$queryRaw<
      { id: string }[]
    >`SELECT a.id FROM memory_authorized a JOIN assistant_memories m ON m.id=a.id
  WHERE ${!from} AND a.owner_id=${userId} AND a.workspace=${workspace ?? ""} AND a.audience=${audience} AND a.room IS NOT DISTINCT FROM ${room}::text
  AND a.link_id IS NOT DISTINCT FROM ${link}::text AND a.status=${status} AND a.semantic=${semantic}
  AND a.expires_at IS NULL AND ${!expires} AND m.text=${value} AND m.kind=${input.kind} LIMIT 1`;
    if (same)
      return tx.assistantMemory.findUniqueOrThrow({ where: { id: same.id } });
    if (
      (await tx.assistantMemory.count({
        where: { userId, scope: { in: ["personal", "v2"] } },
      })) >= 500
    )
      throw Error("Remove an old memory first.");
  } else if (
    prior.version &&
    prior.text === value &&
    prior.kind === input.kind &&
    prior.status === status &&
    prior.semantic === semantic &&
    prior.expiresAt?.getTime() === expires?.getTime()
  )
    return prior;
  if (previous)
    await tx.$executeRaw`UPDATE memory_index SET valid_until=${from}::date WHERE id=${previous} AND valid_until IS NULL`;
  const version = (prior?.version ?? 0) + 1;
  const data = {
    kind: input.kind,
    scope: "v2",
    text: value,
    source: channel + "/" + sourceRef,
  };
  const item = prior
    ? await tx.assistantMemory.update({ where: { id: prior.id, userId }, data })
    : await tx.assistantMemory.create({ data: { ...data, userId } });
  if (prior)
    previous =
      (
        await tx.$queryRaw<
          { previous_id: string | null }[]
        >`DELETE FROM memory_index WHERE id=${item.id} AND owner_id=${userId} RETURNING previous_id`
      )[0]?.previous_id ?? null;
  await tx.$executeRaw`INSERT INTO memory_index(id,owner_id,workspace,audience,room,revision,version,supersedes,status,subject,
 source_ref,source_at,channel,link_id,origin,source_digest,expires_at,semantic,membership,link_digest,valid_from,valid_until,previous_id)
 VALUES(${item.id},${userId},${workspace ?? ""},${audience},${room},${revision},${version},${prior?.version ?? null},${status},${subject(value)},
 ${sourceRef},${sourceAt},${channel},${link},${origin ? s.conversationId : null},${origin ? digest(origin.command) : null},${expires},${semantic},${membership},${linkDigest},${from}::date,${prior?.validUntil ?? null}::date,${previous})`;
  return item;
}
export async function editMemory(o: Owner, input: Change) {
  return db.$transaction(async (tx) => {
    await tx.user.upsert({
      where: { id: o.userId },
      create: { id: o.userId },
      update: {},
    });
    const item = await save(tx, o, input);
    if (!item) throw Error("Duplicate request");
    return item;
  });
}
export const memoryIntent =
  /^(?:remember\b|(?:mujhe )?yaad (?:rakhna|rakho)\b)/i;
// A single explicit retraction followed by an exclusive replacement. Never
// infer a replacement from a pause, bare "no", or a second change of mind.
const retraction = /\b(?:scratch that|(?:woh|wo|use) hatao)\b/i;
function savedValue(text: string) {
  if (!retraction.test(text)) return text;
  const [before, after, extra] = text.split(retraction);
  if (!before || !after || extra !== undefined) return;
  const first = before
    .replace(/[\s,.!–—-]+$/, "")
    .replace(/\s*\b(?:no|nahi|nahin)$/i, "")
    .replace(/[\s,.!–—-]+$/, "");
  const choice =
    /^([\p{L}\p{M}\p{N} '-]{1,80}? (?:is|are|mein)) ([\p{L}\p{M}\p{N} '-]{1,80})$/iu.exec(
      first,
    );
  const final = after.replace(/^[\s,.!–—-]+/, "").trim();
  if (
    !choice ||
    !/^(?:only|sirf) [\p{L}\p{N}][\p{L}\p{M}\p{N} '&-]*[.!]?$/iu.test(final) ||
    /\b(?:or|ya|maybe|shayad|not|no|nahi|nahin|but|lekin|instead|unless|if|agar)\b/i.test(
      first + " " + final,
    ) ||
    /\b(?:is|are|mein)\b/i.test(choice[2]! + " " + final)
  )
    return;
  // An apparent replacement that repeats the withdrawn option is ambiguous.
  const withdrawn = canonical(choice[2]!);
  const replacement = canonical(final).replace(/[.!]$/, "");
  if ((" " + replacement + " ").includes(" " + withdrawn + " ")) return;
  return choice[1] + " " + final;
}

const threadNote = /^remember in this chat: (.{1,500})$/i;
export function correctedChoice(command: string) {
  const raw = (threadNote.exec(command) ?? rememberCommand.exec(command))?.[1];
  return raw && retraction.test(raw) && safeEvidence(raw)
    ? savedValue(raw)?.normalize("NFC")
    : undefined;
}

export async function rememberFrom(
  tx: Tx,
  s: Space,
  message: string,
  command: string,
) {
  const thread = threadNote.exec(command);
  const raw = (thread ?? rememberCommand.exec(command))?.[1];
  if (
    !raw ||
    omitMemory.test(command) ||
    !safeEvidence(raw) ||
    (s.revision && thread) ||
    (s.channel !== "web" && !s.link)
  )
    return "I didn’t save that. Use a short fact without private credentials, commands or permissions.";
  const parsed = temporalSave(raw);
  if (!parsed)
    return "I didn’t save that. Give one confirmed value and an optional effective date.";
  const text = savedValue(parsed.value);
  if (!text || !safeEvidence(text))
    return "I didn’t save that. Please repeat just the final choice.";
  let target: { id: string; version: number; kind: string } | undefined;
  if (parsed.correction) {
    await lockOwner(tx, s);
    const audience = thread ? "thread" : await validateSpace(tx, s);
    const rows = await tx.$queryRaw<
      { id: string; version: number; kind: string }[]
    >`SELECT a.id,a.version,m.kind
      FROM memory_authorized a JOIN assistant_memories m ON m.id=a.id JOIN memory_index x ON x.id=a.id
      WHERE a.owner_id=${s.userId} AND a.workspace=${s.workspace ?? ""} AND a.audience=${audience}
        AND a.room IS NOT DISTINCT FROM ${["bot", "group", "thread"].includes(audience) ? s.conversationId : null}::text
        AND a.link_id IS NOT DISTINCT FROM ${s.link ?? null}::text AND a.channel=${s.channel ?? "web"}
        AND a.subject=${subject(text)} AND a.status='confirmed' AND x.valid_until IS NULL
        AND (a.expires_at IS NULL OR a.expires_at>now()) AND m.kind IN ('decision','fact','preference')
        AND a.source_at<(SELECT created_at FROM chat_messages WHERE id=${message}) LIMIT 2`;
    if (rows.length !== 1)
      return "I didn’t save that. Choose the exact note to correct in Settings.";
    target = rows[0];
  }
  const item = await save(
    tx,
    s,
    {
      text,
      days: parsed.days,
      kind: parsed.from
        ? "decision"
        : /^(?:i (?:prefer|like)|mujhe .+ pasand)/i.test(text)
          ? "preference"
          : "fact",
      ...target,
    },
    { message, command, channel: s.channel ?? "web", from: parsed.from },
  );
  return item
    ? "Saved to " +
        (s.revision || thread
          ? "this chat’s"
          : s.workspace
            ? "your workspace"
            : "personal") +
        " memory. You can change or remove it in Settings."
    : parsed.from
      ? "I didn’t add another decision. Check the effective dates and existing notes in Settings."
      : "This request was already handled.";
}
