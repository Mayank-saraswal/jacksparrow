import "server-only";
import { db } from "@/server/db";
import { z } from "zod";
import { available } from "./access";
const key = z.string().min(1).max(150);
const time = z.number().int().positive().safe();
export const update = z.strictObject({
  orgId: key,
  userId: key,
  source: key,
  at: time,
  revision: time,
  eventType: z.enum([
    "organizationMembership.created",
    "organizationMembership.updated",
    "organizationMembership.deleted",
  ]),
  role: z.enum(["admin", "member"]),
});
export type Update = z.infer<typeof update>;
const subject = (r: Update) =>
  JSON.stringify(["membership", r.orgId, r.userId]);
const org = (id: string) => JSON.stringify(["organization", id]);
type Mark = {
  source: string;
  removed: boolean;
  event_at: bigint;
  revision: bigint;
  role: string | null;
};
// The verified webhook, not its asynchronous notification, changes authority.
// Delete wins ties. A different external membership must be a new creation.
export async function mirror(raw: Update) {
  const r = update.parse(raw),
    k = subject(r),
    o = org(r.orgId);
  const removed = r.eventType === "organizationMembership.deleted";
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${o},528))`;
    if (!removed && !(await available(r.userId, tx))) return false;
    const [gone] = await tx.$queryRaw<
      unknown[]
    >`SELECT 1 FROM privacy_webhooks WHERE subject=privacy_subject(${o}) AND removed`;
    if (gone) return false;
    const [old] = await tx.$queryRaw<
      Mark[]
    >`SELECT * FROM privacy_webhooks WHERE subject=privacy_subject(${k})`;
    if (old) {
      if (old.event_at > r.at) return false;
      if (old.event_at === BigInt(r.at)) {
        if (
          old.source === r.source &&
          old.revision === BigInt(r.revision) &&
          old.removed === removed &&
          old.role === r.role
        )
          return true;
        if (!removed || old.removed || old.source !== r.source) return false;
      }
      if (
        old.source !== r.source &&
        r.eventType !== "organizationMembership.created"
      )
        return false;
      if (
        old.source === r.source &&
        (old.removed || (!removed && old.revision >= r.revision))
      )
        return false;
    }
    await tx.$executeRaw`INSERT INTO privacy_webhooks(subject,event_at,revision,source,removed,role)
   VALUES(privacy_subject(${k}),${r.at},${r.revision},${r.source},${removed},${r.role})
   ON CONFLICT(subject) DO UPDATE SET event_at=excluded.event_at,revision=excluded.revision,
    source=excluded.source,removed=excluded.removed,role=excluded.role`;
    const { orgId, userId, role } = r;
    if (removed || (old && old.source !== r.source))
      await tx.membership.deleteMany({ where: { orgId, userId } });
    if (!removed) {
      await tx.organization.upsert({
        where: { id: orgId },
        create: { id: orgId, name: "Organization" },
        update: {},
      });
      await tx.membership.upsert({
        where: { orgId_userId: { orgId, userId } },
        create: { orgId, userId, role },
        update: { role },
      });
    }
    return true;
  });
}
export async function latest(raw: unknown) {
  const r = update.safeParse(raw).data;
  if (!r) return false;
  const [current] = await db.$queryRaw<
    unknown[]
  >`SELECT 1 FROM privacy_webhooks WHERE subject=privacy_subject(${subject(r)})
 AND source=${r.source} AND event_at=${r.at} AND revision=${r.revision} AND role=${r.role}
 AND removed=${r.eventType === "organizationMembership.deleted"}
 AND removed<>EXISTS(SELECT FROM memberships WHERE user_id=${r.userId} AND org_id=${r.orgId})`;
  return !!current;
}
export async function mirrorOrg(raw: unknown) {
  const r = z
    .object({
      id: key,
      eventType: z.enum([
        "organization.created",
        "organization.updated",
        "organization.deleted",
      ]),
      at: time,
      name: z.string().optional(),
    })
    .safeParse(raw).data;
  if (!r) return false;
  const k = org(r.id),
    removed = r.eventType === "organization.deleted";
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${k},528))`;
    const changed =
      await tx.$executeRaw`INSERT INTO privacy_webhooks(subject,event_at,revision,source,removed)
   VALUES(privacy_subject(${k}),${r.at},${r.at},'org',${removed})
   ON CONFLICT(subject) DO UPDATE SET event_at=excluded.event_at,removed=excluded.removed,revision=excluded.revision
   WHERE NOT privacy_webhooks.removed AND (privacy_webhooks.event_at<excluded.event_at OR
     (excluded.removed AND privacy_webhooks.event_at=excluded.event_at))`;
    if (!changed) return false;
    if (removed) await tx.organization.deleteMany({ where: { id: r.id } });
    else
      await tx.organization.upsert({
        where: { id: r.id },
        create: { id: r.id, name: r.name ?? "Organization" },
        update: { name: r.name },
      });
    return true;
  });
}
