import { z } from "zod";
import { inngest } from "../client";
import { db } from "@/server/db";
import { writePage, purgeExport } from "@/server/privacy/export";
import { erase } from "@/server/privacy/erasure";
const schema = z.object({ ticket: z.string().uuid() }).strict();
export const accountExport = inngest.createFunction(
  {
    id: "account-export",
    retries: 2,
    triggers: { event: "account/export.requested" },
  },
  async ({ event, step }) => {
    const data = schema.safeParse(event.data);
    if (!data.success) return { state: "inactive" };
    const { ticket } = data.data;
    const start = await step.run("manifest-v2", async () => {
      const [r] = await db.$queryRaw<
        { pages: number }[]
      >`SELECT pages FROM privacy_exports WHERE ticket=${ticket}::uuid`;
      return r?.pages ?? 512;
    });
    for (let index = start; index < 512; index++) {
      const state = await step.run("page-v2-" + index, () =>
        writePage(ticket, index),
      );
      if (state !== "more") return { state };
    }
    return { state: "failed" };
  },
);
export const accountDeletionSweep = inngest.createFunction(
  { id: "account-deletion-sweep", triggers: { cron: "0 4 * * *" } },
  async ({ step }) => {
    const due = await step.run(
      "due-v2",
      () => db.$queryRaw<
        { ticket: string }[]
      >`SELECT ticket::text FROM privacy_erasure
    WHERE stage<>'done' AND due<=now() AND retry_at<=now() AND attempts<8 AND (lease IS NULL OR lease<now()) ORDER BY due LIMIT 100`,
    );
    for (const { ticket } of due)
      await step.sendEvent("del-" + ticket, {
        name: "account/delete.execute",
        data: { ticket },
      });
    return { due: due.length };
  },
);
export const accountDelete = inngest.createFunction(
  {
    id: "account-delete",
    retries: 2,
    triggers: { event: "account/delete.execute" },
  },
  async ({ event, step }) => {
    const data = schema.safeParse(event.data);
    if (!data.success) return { state: "inactive" };
    return step.run("erase-v2", () => erase(data.data.ticket));
  },
);
// Called by the existing maintenance clock. No document contents or owner
// identifiers leave this step. Rediscover a dropped dispatch or lost lease.
export async function maintainExports() {
  const expired = await db.$queryRaw<
    { owner_id: string }[]
  >`SELECT owner_id FROM privacy_exports
 WHERE (expires<=now() OR state='expired') AND (lease IS NULL OR lease<=now()) ORDER BY expires LIMIT 10`;
  let removed = 0;
  for (const row of expired)
    try {
      await purgeExport(row.owner_id);
      removed++;
    } catch {
      /* retry next sweep */
    }
  const pending = await db.$queryRaw<
    { ticket: string }[]
  >`SELECT ticket::text FROM privacy_exports WHERE state IN ('queued','building')
 AND expires>now() AND (lease IS NULL OR lease<=now()) AND created_at<now()-interval '2 minutes' LIMIT 10`;
  for (const row of pending)
    await inngest.send({ name: "account/export.requested", data: row });
  return { removed, queued: pending.length };
}
