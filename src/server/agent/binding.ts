import "server-only";
import { db } from "@/server/db";
import { isCloudPlugin } from "@/lib/cloud-request";
import {
  getCloudBindings,
  getConnectionStatus,
  parseTenantId,
} from "@/server/corsair";
import { resolveMailPlugin } from "@/server/mail/provider";
import { resolveSupportProvider } from "@/server/support/provider";
import { createHash } from "node:crypto";

async function connectedAccount(owner: string, plugin: string) {
  if (isCloudPlugin(plugin)) return (await getCloudBindings(owner, plugin))[0];
  const [status, accounts] = await Promise.all([
    getConnectionStatus(parseTenantId(owner)),
    db.corsairAccount.findMany({
      where: { tenantId: owner, integration: { name: plugin } },
      select: { id: true, updatedAt: true },
      take: 2,
    }),
  ]);
  if (status[plugin] === "connected" && accounts.length === 1)
    return accounts[0];
}

export async function accountKey(owner: string, plugin: string) {
  const account = await connectedAccount(owner, plugin);
  if (!account) throw new Error("Reconnect " + plugin + " and try again.");
  return (
    plugin +
    " · " +
    account.id.slice(-6) +
    "|" +
    createHash("sha256")
      .update(JSON.stringify([owner, plugin, account]))
      .digest("hex")
  );
}

export async function actionBinding(
  userId: string,
  kind: string,
  payload: unknown,
  workspace?: string | null,
) {
  const p = payload as Record<string, string>;
  let owner = userId;
  let plugins: string[];
  if (kind === "shared_reply") {
    const inbox = await db.sharedInbox.findUniqueOrThrow({
      where: { id: p.sharedInboxId! },
    });
    owner = "org:" + inbox.orgId;
    plugins = [inbox.plugin];
  } else if (/^(hubspot_|linear_|jira_|slack_|support_)/.test(kind)) {
    owner = "org:" + p.orgId;
    if (kind.startsWith("support_")) {
      const resolved = await resolveSupportProvider(p.orgId!);
      if (!resolved.ok) throw new Error("Support disconnected");
      if (p.sharedInboxId)
        await db.sharedInbox.findFirstOrThrow({
          where: { id: p.sharedInboxId, orgId: p.orgId },
        });
      plugins = [resolved.provider.desk];
    } else plugins = [kind.split("_")[0]!];
  } else if (kind.startsWith("notion_")) plugins = ["notion"];
  else if (kind === "task_create") plugins = [p.provider!];
  else if (kind === "create_event")
    plugins =
      p.meetingProvider === "teams"
        ? ["outlook"]
        : p.meetingProvider === "zoom"
          ? ["googlecalendar", "zoom"]
          : ["googlecalendar"];
  else if (["delete_event", "respond_invite"].includes(kind))
    plugins = ["googlecalendar"];
  else if (["bulk_label", "bulk_archive", "snooze_thread"].includes(kind))
    plugins = [await resolveMailPlugin({ kind: "user", userId })];
  else if (["send_email", "schedule_send"].includes(kind)) plugins = ["gmail"];
  else throw new Error("Unknown operation");
  if (
    owner !== userId &&
    workspace !== undefined &&
    (!workspace || owner !== "org:" + workspace)
  )
    throw Error("Workspace changed");
  if (owner !== userId)
    await db.membership.findFirstOrThrow({
      where: { userId, orgId: owner.slice(4) },
    });
  const account = (
    await Promise.all(plugins.map((plugin) => accountKey(owner, plugin)))
  ).join(";");
  if (["bulk_label", "bulk_archive", "snooze_thread"].includes(kind)) {
    const [epoch] = await db.$queryRaw<{version:string}[]>`
      SELECT deletion_version AS version FROM users
      WHERE id=${userId} AND deletion_scheduled_at IS NULL AND privacy_open(id)`;
    if (!epoch) throw Error("Account unavailable");
    return account + "|" + createHash("sha256").update(epoch.version).digest("hex");
  }
  return account;
}
export function accountLabel(binding: string | null) {
  return (
    binding
      ?.split(";")
      .map((item) => item.split("|")[0])
      .join(", ") ?? "Review account again"
  );
}
