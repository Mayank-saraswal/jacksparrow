import { adapter } from "@/server/scale/scope";
import { styleGrant, styleWrite } from "@/server/privacy/derived";
import { inngest } from "../client";
import { db } from "@/server/db";
import { TemporaryReadFailure } from "@/server/rate-limit";
import { getTenant } from "@/server/scale/tenant";
import { threadDetail, type GmailThread } from "@/server/gmail";
import { parseAddress } from "@/lib/email";
import { cleanEmailBody } from "@/lib/email-clean";
import { extractDomain } from "@/lib/split-rules";
import {
  persistSamples,
  generateStyleProfile,
  shouldRegenerateProfile,
  type RawSample,
} from "@/server/style";

/**
 * Phase 2 — voice samples & style profile. Mines the user's OWN sent mail to
 * back voice-matched drafts, and regenerates a structured style profile as the
 * sample count crosses thresholds.
 */

/** Word-count bounds for a usable style sample. */
const STYLE_MIN_WORDS = 10;
const STYLE_MAX_WORDS = 2000;

/**
 * Mines a synced thread for the user's OWN sent messages and stores them as
 * voice samples. Idempotent: dedup by gmail message id (unique per user).
 */
export const styleIngestSent = inngest.createFunction(
  {
    id: "style-ingest-sent",
    retries: 2,
    triggers: { event: "style/ingest.sent" },
  },
  async ({ event, step }) => {
    const { userId, threadId, grant } = event.data as {
      userId: string;
      threadId: string;
      grant?: string;
    };

    if (!grant) return { ingested: 0 };
    const result = await step.run("ingest-private", async () => {
      if (grant !== (await styleGrant(userId)))
        return { inserted: 0, total: 0 };
      const tenant = getTenant(userId);
      const raw = await tenant.gmail.api.threads.get({
        id: threadId,
        format: "full",
      });
      const t = raw as unknown as GmailThread;
      const detail = threadDetail(t);
      const labelById = new Map(
        (t.messages ?? []).map((m) => [m.id ?? "", m.labelIds ?? []]),
      );

      const out: RawSample[] = [];
      for (const m of detail.messages) {
        const labels = labelById.get(m.id) ?? [];
        if (!labels.includes("SENT")) continue;
        const cleaned = cleanEmailBody({ text: m.bodyText, html: m.bodyHtml });
        if (
          cleaned.wordCount < STYLE_MIN_WORDS ||
          cleaned.wordCount > STYLE_MAX_WORDS
        )
          continue;
        out.push({
          messageId: m.id,
          threadId,
          toDomain: extractDomain(parseAddress(m.to).email),
          bodyText: cleaned.text,
          wordCount: cleaned.wordCount,
        });
      }
      const inserted = await persistSamples(userId, out, grant);
      const total = await db.sentMessageSample.count({ where: { userId } });
      return { inserted, total };
    });

    if (
      result.inserted > 0 &&
      shouldRegenerateProfile(result.total - result.inserted, result.total)
    ) {
      await step.sendEvent("regen-profile", {
        name: "style/profile.regenerate",
        data: { userId, grant },
      });
    }

    return { ingested: result.inserted, total: result.total };
  },
);

/**
 * One-time backfill of the user's sent mail (last 180d, capped at 500), batched
 * embeddings. Triggered from Settings > Writing style.
 */
export const styleBackfill = inngest.createFunction(
  { id: "style-backfill", retries: 2, triggers: { event: "style/backfill" } },
  async ({ event, step }) => {
    const { userId, grant } = event.data as { userId: string; grant?: string };
    if (!grant || grant !== (await styleGrant(userId)))
      return { skipped: "stale-grant" };
    const tenant = getTenant(userId);

    await step.run("ensure-user", async () => {
      await db.user.upsert({
        where: { id: userId },
        create: { id: userId },
        update: {},
      });
    });

    const ids: string[] = [];
    let pageToken: string | undefined;
    let page = 0;
    do {
      const cursor: string | undefined = pageToken;
      const res = await step.run(`list-sent-${page}`, async () => {
        if (grant !== (await styleGrant(userId)))
          throw Error("Style permission changed");
        const out = await tenant.gmail.api.messages.list({
          q: "in:sent newer_than:180d",
          maxResults: 100,
          pageToken: cursor,
        });
        return {
          ids: (out.messages ?? [])
            .map((m) => m.id)
            .filter((id): id is string => typeof id === "string"),
          next: out.nextPageToken ?? null,
        };
      });
      ids.push(...res.ids);
      pageToken = res.next ?? undefined;
      page += 1;
    } while (pageToken && ids.length < 500 && page < 10);

    const capped = ids.slice(0, 500);
    let ingested = 0;

    for (let b = 0; b < capped.length; b += 10) {
      // Stay below the shared 180 starts/minute guard, leaving space for
      // the list pages and foreground traffic. Sleep outside any DB lease.
      if (b && b % 150 === 0) await step.sleep(`style-window-${b}`, "61s");
      const batchIds = capped.slice(b, b + 10);
      const r = await step.run(`ingest-batch-${b}`, async () => {
        if (grant !== (await styleGrant(userId))) return { inserted: 0 };
        const msgs = [];
        for (let offset = 0; offset < batchIds.length; offset += 2) {
          if (grant !== (await styleGrant(userId))) return { inserted: 0 };
          const pair = await Promise.all(
            batchIds.slice(offset, offset + 2).map((id) =>
              tenant.gmail.api.messages.get({ id, format: "full" }).catch((error: unknown) => {
                // Let the bounded job retry handle contention instead of
                // silently omitting the rest of the batch.
                if (error instanceof TemporaryReadFailure) throw error;
                return null;
              }),
            ),
          );
          msgs.push(...pair);
        }
        const cleaned: RawSample[] = [];
        for (const msg of msgs) {
          if (!msg) continue;
          const detail = threadDetail({
            messages: [msg],
          });
          const dm = detail.messages[0];
          if (!dm) continue;
          const c = cleanEmailBody({ text: dm.bodyText, html: dm.bodyHtml });
          if (c.wordCount < STYLE_MIN_WORDS || c.wordCount > STYLE_MAX_WORDS)
            continue;
          const messageId = (msg as { id?: string }).id ?? "";
          const threadId = (msg as { threadId?: string }).threadId ?? "";
          cleaned.push({
            messageId,
            threadId,
            toDomain: extractDomain(parseAddress(dm.to).email),
            bodyText: c.text,
            wordCount: c.wordCount,
          });
        }
        return { inserted: await persistSamples(userId, cleaned, grant) };
      });
      ingested += r.inserted;
    }

    await step.sendEvent("regen-profile", {
      name: "style/profile.regenerate",
      data: { userId, grant },
    });

    return { sampled: capped.length, ingested };
  },
);

/** Regenerates the structured StyleProfile from the user's stored samples. */
export const styleProfileRegenerate = inngest.createFunction(
  {
    id: "style-profile-regenerate",
    retries: 2,
    triggers: { event: "style/profile.regenerate" },
  },
  async ({ event, step }) => {
    const { userId, grant } = event.data as { userId: string; grant?: string };
    if (!grant || grant !== (await styleGrant(userId)))
      return { skipped: "stale-grant" };

    return step.run("regenerate-private", async () => {
      const samples = await db.sentMessageSample.findMany({
        where: { userId },
        select: { bodyText: true, wordCount: true },
        orderBy: { createdAt: "desc" },
        take: 300,
      });
      if (!samples.length || grant !== (await styleGrant(userId)))
        return { skipped: "no-samples" };
      const profile = await adapter(
        { userId, workspace: null },
        "profile:" + grant + ":" + samples.length,
        () => generateStyleProfile(samples),
      );
      if (!profile) return { skipped: "no-llm" };
      const sampleCount = samples.length;
      const saved = await styleWrite(userId, grant, (tx) =>
        tx.styleProfile.upsert({
          where: { userId },
          create: { userId, summary: profile, sampleCount },
          update: { summary: profile, sampleCount },
          select: { id: true },
        }),
      );
      return saved ? { ok: true, sampleCount } : { skipped: "stale-grant" };
    });
  },
);
