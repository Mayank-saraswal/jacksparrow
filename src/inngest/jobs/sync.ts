import { accountKey } from "@/server/agent/binding";
import { adapter } from "@/server/scale/scope";
import {
  embeddingWrite,
  providerEpoch,
  styleGrant,
} from "@/server/privacy/derived";
import { available } from "@/server/privacy/access";
import { syncRevision } from "@/server/scale/outbox";
import {
  isIncomingGmail,
  possibleReplyHeaders,
} from "@/server/mail/gmail-reply";
import { onReply } from "@/server/agent/goals";
import { inngest } from "../client";
import { db } from "@/server/db";
import { embedText, toVectorLiteral } from "@/server/embeddings";
import { parseTenantId } from "@/server/corsair";
import { parseAddress } from "@/lib/email";
import type { GmailPayload } from "@/server/gmail";
import { embeddingContentHash } from "@/lib/content-hash";
import { logger } from "@/server/logger";
import {
  ownerForContext,
  assertWithinLimit,
  incrementUsage,
} from "@/server/billing/entitlements";
import { captureException } from "@/server/observability/sentry";
import { pageOnCall } from "@/server/observability/pagerduty";
import { scoreThread } from "./shared";

/** Plugins whose webhooks feed the in-app sync_items feed (inbox/calendar). */
const SYNCED_PLUGINS = new Set(["gmail", "outlook", "googlecalendar", "slack"]);

/**
 * Realtime sync pipeline (Phase 5). Emitted from the Corsair webhook route when
 * an entity changes. We upsert a lightweight sync_items row (which Postgres
 * uses for SSE invalidation) and, for emails, embed for semantic search,
 * triage priority, resolve follow-ups, and mine sent messages for voice samples.
 */

interface WebhookReceivedData {
  revision: string;
  tenantId: string;
  plugin: string;
  action: string | null;
  corsairEntityId: string;
}

interface GmailEntityData {
  snippet?: string;
  threadId?: string;
  internalDate?: string | number;
  labelIds?: string[];
  payload?: GmailPayload;
  raw?: string;
}

interface OutlookEntityData {
  subject?: string;
  bodyPreview?: string;
  conversationId?: string;
  receivedDateTime?: string;
  isRead?: boolean;
  flag?: { flagStatus?: string };
  from?: { name?: string; address?: string };
}

interface CalendarEntityData {
  summary?: string;
  location?: string;
  start?: { dateTime?: string; date?: string };
}

interface SlackEntityData {
  text?: string;
  user?: string;
  channel?: string;
  ts?: string;
}

interface DerivedMeta {
  type: "email" | "event" | "slack";
  title: string;
  snippet: string;
  sender: string;
  fromName: string;
  fromEmail: string;
  threadId: string;
  unread: boolean;
  starred: boolean;
  timestamp: Date;
  possibleReply?: boolean;
}

function safeDate(value: string | number | undefined): Date {
  if (value == null) return new Date();
  const d = typeof value === "number" ? new Date(value) : new Date(value);
  if (!Number.isNaN(d.getTime())) return d;
  const numeric = Number(value);
  return Number.isNaN(numeric) ? new Date() : new Date(numeric);
}

function deriveMeta(
  plugin: string,
  entityType: string,
  entityId: string,
  data: Record<string, unknown>,
): DerivedMeta {
  if (plugin === "googlecalendar") {
    const ev = data as CalendarEntityData;
    const startIso = ev.start?.dateTime ?? ev.start?.date;
    return {
      type: "event",
      title: ev.summary ?? "(event)",
      snippet: ev.location ?? "",
      sender: "",
      fromName: "",
      fromEmail: "",
      threadId: "",
      unread: false,
      starred: false,
      timestamp: startIso ? safeDate(startIso) : new Date(),
    };
  }

  if (plugin === "slack") {
    const msg = data as SlackEntityData;
    const text = msg.text ?? "";
    return {
      type: "slack",
      title: msg.channel ? `#${msg.channel}` : "Slack message",
      snippet: text.slice(0, 200),
      sender: msg.user ?? "",
      fromName: "",
      fromEmail: msg.user ?? "",
      threadId: msg.ts ?? entityId,
      unread: false,
      starred: false,
      timestamp: msg.ts ? safeDate(Number(msg.ts) * 1000) : new Date(),
    };
  }

  if (plugin === "outlook") {
    const m = data as OutlookEntityData;
    const fromName = m.from?.name ?? "";
    const fromEmail = (m.from?.address ?? "").toLowerCase();
    const snippet = m.bodyPreview ?? "";
    const subject = m.subject ?? "";
    return {
      type: "email",
      title: subject || (snippet ? snippet.slice(0, 80) : "Email"),
      snippet,
      sender: fromEmail,
      fromName,
      fromEmail,
      threadId: m.conversationId ?? entityId,
      unread: m.isRead === false,
      starred: m.flag?.flagStatus === "flagged",
      timestamp: m.receivedDateTime ? safeDate(m.receivedDateTime) : new Date(),
    };
  }

  const m = data as GmailEntityData;
  const headers = m.payload?.headers;
  const parsedHeaders: { name: string; value: string }[] = [];
  for (const h of Array.isArray(headers) ? headers : []) {
    if (typeof h?.name === "string")
      parsedHeaders.push({
        name: h.name,
        value: typeof h.value === "string" ? h.value : "",
      });
  }
  let snippet = m.snippet ?? "";

  // If Corsair synced the raw message instead of payload, extract headers manually
  if (m.raw && parsedHeaders.length === 0) {
    try {
      const decoded = Buffer.from(m.raw, "base64").toString("utf8");
      const parts = decoded.split(/\r?\n\r?\n/);
      const headerBlock = parts[0] ?? "";
      const lines = headerBlock.split(/\r?\n/);
      for (const line of lines) {
        if (/^\s/.test(line) && parsedHeaders.length > 0) {
          // Folded header
          const lastHeader = parsedHeaders[parsedHeaders.length - 1];
          if (lastHeader) {
            lastHeader.value += " " + line.trim();
          }
        } else {
          const match = /^([A-Za-z0-9\-]+):\s*(.*)$/.exec(line);
          if (match?.[1] && match?.[2]) {
            parsedHeaders.push({ name: match[1], value: match[2] });
          }
        }
      }
      if (!snippet) {
        // Try to get a basic snippet from the plain text body part or the start of the body
        const bodyBlock = decoded.substring(headerBlock.length + 4);
        snippet = bodyBlock
          .replace(/<[^>]*>?/gm, "")
          .replace(/\s+/g, " ")
          .slice(0, 150);
      }
    } catch {
      // Ignore parse errors
    }
  }

  const header = (name: string) =>
    parsedHeaders.find((h) => h.name?.toLowerCase() === name)?.value ?? "";

  const fromHeader = header("from");
  const parsed = parseAddress(fromHeader);
  const labelIds = Array.isArray(m.labelIds) ? m.labelIds : [];
  const timestamp = safeDate(m.internalDate);
  return {
    type: "email",
    title: header("subject") || (snippet ? snippet.slice(0, 80) : "Email"),
    snippet,
    sender: fromHeader,
    fromName: parsed.name,
    fromEmail: parsed.email.toLowerCase(),
    threadId: m.threadId ?? (entityType === "threads" ? entityId : ""),
    unread: labelIds.includes("UNREAD"),
    starred: labelIds.includes("STARRED"),
    timestamp,
    possibleReply:
      /^\d{13}$/.test(String(m.internalDate)) &&
      possibleReplyHeaders(parsedHeaders, m.payload) &&
      isIncomingGmail(parsed.email, timestamp, labelIds),
  };
}

type FeedSource = { id: string; revision: string };
async function writeFeed(
  userId: string,
  orgId: string | null,
  source: FeedSource,
  meta: DerivedMeta,
  cancelled: boolean,
  claim?: { id: string; attempt: number },
) {
  // A delayed Calendar projection must not publish after disconnection,
  // including the gap before the SDK removes the local account row.
  if (
    meta.type === "event" &&
    !orgId &&
    !(await accountKey(userId, "googlecalendar").catch(() => null))
  )
    return false;
  const corsairEntityId = source.id;
  return db.$transaction(async (tx) => {
    const [current] = await tx.$queryRaw<
      unknown[]
    >`SELECT 1 FROM corsair_entities e JOIN corsair_accounts a ON e.account_id=a.id
 WHERE e.id=${source.id} AND a.tenant_id=${userId} AND privacy_open(a.tenant_id)
 AND feed_revision(e,a)=${source.revision} FOR SHARE OF e,a`;
    if (!current) return false;
    if (claim) {
      const [valid] = await tx.$queryRaw<
        unknown[]
      >`SELECT 1 FROM assistant_sync_outbox
 WHERE id=${claim.id} AND repairs=${claim.attempt} AND applied_at IS NULL AND repair_at>clock_timestamp() FOR UPDATE`;
      if (!valid) return false;
    }
    if (cancelled) {
      await tx.syncItem.deleteMany({
        where: { userId, orgId, corsairEntityId, type: "event" },
      });
      return true;
    }
    await tx.user.upsert({
      where: { id: userId },
      create: { id: userId },
      update: {},
    });
    await tx.syncItem.upsert({
      where: { userId_corsairEntityId: { userId, corsairEntityId } },
      create: {
        userId,
        orgId,
        corsairEntityId,
        type: meta.type,
        title: meta.title,
        snippet: meta.snippet,
        threadId: meta.threadId || null,
        fromName: meta.fromName || null,
        fromEmail: meta.fromEmail || null,
        unread: meta.unread,
        starred: meta.starred,
        timestamp: meta.timestamp,
      },
      update: {
        orgId,
        type: meta.type,
        title: meta.title,
        snippet: meta.snippet,
        threadId: meta.threadId || null,
        fromName: meta.fromName || null,
        fromEmail: meta.fromEmail || null,
        unread: meta.unread,
        starred: meta.starred,
        timestamp: meta.timestamp,
      },
    });

    return true;
  });
}

// A delivery acknowledgment is not a consumer checkpoint. Commit it only
// after the derived item and applicable watch transaction have succeeded.
async function ackProjection(
  source: FeedSource,
  claim?: { id: string; attempt: number },
) {
  const n =
    await db.$executeRaw`UPDATE assistant_sync_outbox o SET applied_at=clock_timestamp(),repair_reason=NULL
 FROM corsair_entities e JOIN corsair_accounts a ON e.account_id=a.id
 WHERE e.id=${source.id} AND o.entity=e.id AND o.account_id=a.id AND o.revision=${source.revision}
 AND o.revision=feed_revision(e,a) AND privacy_open(a.tenant_id) AND o.applied_at IS NULL
 AND (${claim?.id ?? null}::text IS NULL OR (o.id=${claim?.id ?? null} AND o.repairs=${claim?.attempt ?? null} AND o.repair_at>clock_timestamp()))`;
  return n > 0;
}

// Recovery is deliberately limited to the local projection. It never enters
// the optional embedding, triage, summary or provider-dispatch stages.
export async function repairFeed(row: {
  id: string;
  entity: string;
  account_id: string;
  plugin: string;
  revision: string;
  repairs: number;
}) {
  const e = await db.corsairEntity.findFirst({
    where: {
      id: row.entity,
      accountId: row.account_id,
      account: { integration: { name: row.plugin } },
    },
    include: { account: { select: { tenantId: true, updatedAt: true } } },
  });
  const userId = e?.account.tenantId;
  if (
    !e ||
    !userId ||
    userId.startsWith("org:") ||
    syncRevision(e) !== row.revision ||
    !(await available(userId)) ||
    !(
      (row.plugin === "gmail" && e.entityType === "messages") ||
      (row.plugin === "googlecalendar" && e.entityType === "events")
    )
  )
    return false;
  const claim = { id: row.id, attempt: row.repairs },
    source = { id: e.id, revision: row.revision };
  const data = e.data as Record<string, unknown>;
  const meta = deriveMeta(row.plugin, e.entityType, e.entityId, data);
  if (
    !(await writeFeed(
      userId,
      null,
      source,
      meta,
      row.plugin === "googlecalendar" && data.status === "cancelled",
      claim,
    ))
  )
    return false;
  if (row.plugin === "gmail" && meta.possibleReply) {
    await onReply({
      userId,
      accountId: e.accountId,
      source: { ...source, claim },
      threadId: meta.threadId,
      messageId: e.entityId,
      at: meta.timestamp,
      sender: meta.fromEmail,
      labels: (data as GmailEntityData).labelIds ?? [],
    });
  }
  return ackProjection(source, claim);
}

export const corsairWebhookReceived = inngest.createFunction(
  {
    id: "corsair-webhook-received",
    retries: 3,
    triggers: { event: "corsair/webhook.received" },
    onFailure: async () => {
      // Dead-lettered sync event: alert on-call + record in Sentry.
      captureException(Error("Sync exhausted retries"), {
        fn: "corsair-webhook-received",
      });
      await pageOnCall(`corsair-webhook-received exhausted retries`, "error");
    },
  },
  async ({ event, step }) => {
    const { tenantId, plugin, corsairEntityId, revision } =
      (event.data ?? {}) as WebhookReceivedData;
    // An SDK callback, guessed entity ID or legacy hint is not a durable
    // dispatch. Bind the transport key to the same owner, revision and grant.
    if (!event.id || typeof revision !== "string" || !/^[a-f0-9]{64}$/.test(revision) ||
        typeof tenantId !== "string" || typeof plugin !== "string" || typeof corsairEntityId !== "string")
      return { skipped: "invalid" };
    // The Corsair tenant id is either the Clerk user id or `org:{orgId}`.
    const ref = parseTenantId(tenantId);
    const userId = tenantId;
    const orgId = ref.kind === "org" ? ref.orgId : null;

    if (
      !tenantId ||
      !plugin ||
      !corsairEntityId ||
      !(await available(tenantId))
    )
      return { skipped: "invalid" };
    // Re-read on each invocation. Do not serialize email content into step history.
    const load = async () => {
      const row = await db.corsairEntity.findFirst({
        where: {
          id: corsairEntityId,
          account: { tenantId, integration: { name: plugin } },
        },
        include: { account: { select: { updatedAt: true, tenantId: true } } },
      });
      if (!row || revision !== syncRevision(row))
        return null;
      return {
        stamp: syncRevision(row),
        accountId: row.accountId,
        entityType: row.entityType,
        entityId: row.entityId,
        data: row.data as Record<string, unknown>,
      };
    };
    const entity = await load();

    if (!entity) return { skipped: "entity-not-found" };

    const [authorized] = await db.$queryRaw<{applied_at: Date | null}[]>`SELECT o.applied_at FROM assistant_sync_outbox o
      JOIN corsair_entities e ON e.id=o.entity AND e.account_id=o.account_id
      JOIN corsair_accounts a ON a.id=o.account_id
      JOIN corsair_integrations i ON i.id=a.integration_id AND i.name=o.plugin
      WHERE o.id=${event.id} AND o.entity=${corsairEntityId} AND o.plugin=${plugin}
      AND o.subscription_id IS NULL AND o.dispatch_until>clock_timestamp() AND o.attempts>0 AND o.state IN ('queued','delivered','dead')
      AND o.revision=${revision} AND feed_revision(e,a)=o.revision AND a.tenant_id=${tenantId}
      AND privacy_open(a.tenant_id)`;
    if (!authorized) return { skipped: "unbound" };
    // A fresh run may not consume an acknowledged projection. The SAME
    // Inngest run can resume after the ACK step. The source/authority test
    // above runs on every invocation, only this admission bit is memoized.
    const entered = await step.run("admission-v2", () => authorized.applied_at === null);
    if (!entered) return { skipped: "unbound" };

    // Phase 2: integration webhooks (HubSpot/Notion/Linear/Jira/Zoom/Teams) are
    // not part of the inbox/calendar feed. Don't silently coerce them into the
    // gmail branch — log and skip so we never write bogus sync_items.
    if (!SYNCED_PLUGINS.has(plugin)) {
      logger.info("sync: skipping non-feed integration webhook");
      return { skipped: "unsynced-plugin", plugin };
    }

    // Gmail syncs multiple entity types (messages, threads, labels, drafts),
    // but the unified feed only displays individual messages.
    if (
      entity.entityType !== (plugin === "googlecalendar" ? "events" : "messages")
    ) {
      return { skipped: "not-feed-entity-type", entityType: entity.entityType };
    }

    const meta = deriveMeta(
      plugin,
      entity.entityType,
      entity.entityId,
      entity.data,
    );

    const source = { id: corsairEntityId, revision: entity.stamp };
    const current = await step.run("upsert-sync-item", () =>
      writeFeed(
        userId,
        orgId,
        source,
        meta,
        plugin === "googlecalendar" && entity.data.status === "cancelled",
      ),
    );
    if (current === false) return { skipped: "stale" };

    if (plugin === "gmail" && !orgId && meta.possibleReply) {
      await step.run("match-watches", () =>
        onReply({
          accountId: entity.accountId,
          userId,
          threadId: meta.threadId,
          sender: meta.fromEmail,
          messageId: entity.entityId,
          at: meta.timestamp,
          labels: (entity.data as GmailEntityData).labelIds ?? [],
          source,
        }),
      );
    }
    const applied = await step.run("acknowledge-projection", () => ackProjection(source));
    if (!applied) return { skipped: "superseded" };
    if (meta.type === "email") {
      // A late or duplicate callback cannot overwrite a dismissal or a
      // follow-up armed after this message arrived.
      const resolveFollowUp = () =>
        step.run("resolve-follow-up", () =>
          db.followUp.updateMany({
            where: {
              userId,
              threadId: meta.threadId,
              status: { in: ["watching", "reminded"] },
              lastSentAt: { lt: meta.timestamp },
            },
            data: { status: "replied" },
          }),
        );
      // Gmail evidence is already available even if the embedding budget is exhausted.
      if (plugin === "gmail" && meta.threadId && meta.possibleReply)
        await resolveFollowUp();
      const embedResult = await step.run("embed-email", async () => {
        const contentHash = embeddingContentHash(meta.title, meta.snippet);

        // Skip the OpenAI call entirely when content is unchanged.
        const existing = await db.emailEmbedding.findUnique({
          where: { userId_corsairEntityId: { userId, corsairEntityId } },
          select: { contentHash: true },
        });
        if (existing?.contentHash === contentHash) {
          return { skipped: "unchanged" };
        }

        // Embedding is a paid AI action — enforce the budget, skip if over.
        const owner = ownerForContext(userId, orgId);
        try {
          await assertWithinLimit(owner, userId, "embedding");
        } catch {
          return { skipped: "limit" };
        }

        const [snapshot] = await db.$queryRaw<
          { stamp: string }[]
        >`SELECT privacy_source(e,a) stamp FROM corsair_entities e JOIN corsair_accounts a ON a.id=e.account_id
          WHERE a.tenant_id=${tenantId} AND e.id=${corsairEntityId} AND privacy_open(a.tenant_id)`;
        if (!snapshot || entity.stamp !== (await load())?.stamp)
          return { skipped: "revoked" };
        const vector = await adapter(
          { userId, workspace: orgId },
          "sync:" + corsairEntityId + ":" + snapshot.stamp,
          () => embedText(`${meta.title}\n${meta.snippet}`),
        );
        if (!vector) return { embedded: false };
        const literal = toVectorLiteral(vector);
        if (
          !(await embeddingWrite(
            userId,
            corsairEntityId,
            snapshot.stamp,
            meta.threadId,
            meta.title,
            literal,
            contentHash,
          ))
        )
          return { skipped: "revoked" };
        void incrementUsage(owner, userId, "embedding");
        return { embedded: true };
      });

      if ("skipped" in embedResult && embedResult.skipped) {
        return { skipped: embedResult.skipped };
      }

      if (meta.threadId) {
        await step.run("triage-email", () =>
          scoreThread({
            userId,
            threadId: meta.threadId,
            corsairEntityId,
            subject: meta.title,
            sender: meta.sender,
            snippet: meta.snippet,
          }),
        );

        if (plugin === "outlook") await resolveFollowUp();

        // Style and eager summaries are personal Gmail pipelines. Never use
        // an Outlook or organization thread id against a personal mailbox.
        if (plugin === "gmail" && !orgId) {
          const grant = await providerEpoch(userId, "gmail");
          const style = await styleGrant(userId);
          if (!grant || entity.stamp !== (await load())?.stamp)
            return { skipped: "stale" };
          if (style)
            await step.sendEvent("ingest-sent-style", {
              name: "style/ingest.sent",
              data: { userId, threadId: meta.threadId, grant: style },
            });
          await step.sendEvent("request-thread-summary", {
            name: "thread/summarize.requested",
            data: { userId, orgId, threadId: meta.threadId, grant },
          });
        }
      }
    }

    return { plugin, type: meta.type, corsairEntityId };
  },
);
