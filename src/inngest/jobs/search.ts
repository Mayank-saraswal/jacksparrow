import { adapter } from "@/server/scale/scope";
import { inngest } from "../client";
import { db } from "@/server/db";
import { embedText, toVectorLiteral } from "@/server/embeddings";
import { embeddingWrite } from "@/server/privacy/derived";
import { sensitive } from "@/server/privacy/content";
import {
  assertWithinLimit,
  incrementUsage,
  ownerForContext,
} from "@/server/billing/entitlements";

export const searchEmbeddingsBackfill = inngest.createFunction(
  {
    id: "search-embeddings-backfill",
    retries: 2,
    triggers: { event: "search/embeddings.requested" },
  },
  async ({ event, step }) => {
    const { clerkUserId: u, limit = 50 } = event.data as {
      clerkUserId: string;
      limit?: number;
    };
    if (!u || !Number.isInteger(limit) || limit < 1) return { skipped: true };
    const rows = await step.run(
      "load-gmail-pointers-v2",
      () => db.$queryRaw<{ id: string; stamp: string }[]>`
 SELECT e.id,privacy_source(e,a) stamp FROM corsair_entities e JOIN corsair_accounts a ON a.id=e.account_id
 JOIN corsair_integrations i ON i.id=a.integration_id JOIN users p ON p.id=a.tenant_id
 WHERE e.entity_type='threads' AND a.tenant_id=${u} AND i.name='gmail' AND privacy_open(p.id)
 ORDER BY e.updated_at DESC,e.id LIMIT ${Math.min(limit, 100)}`,
    );
    let indexed = 0;
    for (const row of rows) {
      const result = await step.run("index-" + row.id, async () => {
        const [source] = await db.$queryRaw<
          { snippet: string; thread: string }[]
        >`SELECT left(e.data->>'snippet',8000) snippet,e.entity_id thread FROM corsair_entities e
    JOIN corsair_accounts a ON a.id=e.account_id JOIN corsair_integrations i ON i.id=a.integration_id
    WHERE a.tenant_id=${u} AND e.id=${row.id} AND privacy_source(e,a)=${row.stamp}
    AND e.entity_type='threads' AND i.name='gmail' AND privacy_open(a.tenant_id)`;
        if (!source?.snippet || sensitive(source.snippet)) return false;
        const owner = ownerForContext(u, null);
        try {
          await assertWithinLimit(owner, u, "embedding");
        } catch {
          return false;
        }
        const vec = await adapter(
          { userId: u, workspace: null },
          "index:" + row.id + ":" + row.stamp,
          () => embedText(source.snippet),
        );
        if (!vec) return false;
        void incrementUsage(owner, u, "embedding");
        return embeddingWrite(
          u,
          row.id,
          row.stamp,
          source.thread,
          source.snippet,
          toVectorLiteral(vec),
          null,
        );
      });
      if (result) indexed++;
    }
    return { total: rows.length, indexed };
  },
);
