import "server-only";
import { excludeSummaryReminders } from "./quiet-hours";
import { createHash } from "node:crypto";
import { db } from "@/server/db";
import { tomorrow } from "@/lib/goal";
import type { Identity } from "./goals";

const limit = 6;
const select = {
  id: true,
  kind: true,
  goal: true,
  expiresAt: true,
  wakeAt: true,
  updatedAt: true,
} as const;

// Both entry points read the same personal commitments, never connector data.
export async function readBrief(
  {
    userId,
    workspace = null,
    timeZone,
  }: Pick<Identity, "userId" | "workspace" | "timeZone">,
  now: Date,
  mode: "today" | "todayWithoutRenewals" | "scheduled",
) {
  if (
    workspace &&
    !(await db.membership.findUnique({
      where: { orgId_userId: { orgId: workspace, userId } },
      select: { id: true },
    }))
  )
    return null;

  const open = {
    ...excludeSummaryReminders,
    userId,
    workspace,
    paused: false,
    expiresAt: { gt: now },
  };
  const nextMorning = tomorrow(timeZone, now);
  const [reviews, alerts] = await Promise.all([
    db.assistantTask.findMany({
      where: { ...open, kind: "approval", state: "waiting_for_approval" },
      select,
      orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
      take: limit + 1,
    }),
    db.assistantTask.findMany({
      where: {
        ...open,
        kind:
          mode === "todayWithoutRenewals"
            ? "reminder"
            : { in: ["reminder", "subscription"] },
        state: "waiting_for_event",
        wakeAt: { gte: now, lt: nextMorning },
      },
      select,
      orderBy: [{ wakeAt: "asc" }, { id: "asc" }],
      take: limit + 1,
    }),
  ]);
  // A calendar date comparison works even when local midnight is skipped.
  const day = new Intl.DateTimeFormat("en-CA", { timeZone });
  const upcoming =
    mode === "scheduled"
      ? alerts
      : alerts.filter((row) => day.format(row.wakeAt!) === day.format(now));
  type Row = (typeof reviews)[number];
  const due = (row: Row) =>
    row.kind === "approval" ? row.expiresAt : row.wakeAt!;
  const byTime = (a: Row, b: Row) =>
    due(a).getTime() - due(b).getTime() || a.id.localeCompare(b.id);
  // Reserve a place for each category, then fill unused places by deadline.
  const first = [...reviews.slice(0, 1), ...upcoming.slice(0, 1)];
  const rest = [...reviews.slice(1), ...upcoming.slice(1)].sort(byTime);
  const rows = [...first, ...rest.slice(0, limit - first.length)].sort(byTime);
  const more = reviews.length + upcoming.length > limit;
  const stamp = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const lines = rows.map((row) => {
    const label =
      row.kind === "approval"
        ? "Review by "
        : row.kind === "subscription"
          ? "Renewal alert "
          : "";
    return (
      "• " +
      label +
      stamp.format(due(row)) +
      " · " +
      row.goal.replace(/\s+/g, " ").slice(0, 140)
    );
  });
  if (more) lines.push("More items in Activity.");
  const body = lines.length
    ? lines.join("\n\n") + "\n\nTimes in " + timeZone + "."
    : null;
  // A draft edit matters even when its preview text stays the same.
  const baseline = createHash("sha256")
    .update(JSON.stringify({ rows, more, timeZone }))
    .digest("hex");
  return { body, baseline, nextMorning };
}
