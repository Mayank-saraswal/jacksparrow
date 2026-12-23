import type { Task } from "./client";
export function renewals(tasks: Task[], month: Date) {
  const y = month.getFullYear(),
    m = month.getMonth();
  const last = new Date(y, m + 1, 0).getDate();
  return tasks
    .flatMap((t) => {
      if (
        t.kind !== "subscription" ||
        t.paused ||
        !["waiting_for_event", "running", "verifying"].includes(t.state) ||
        !t.scope.at ||
        !t.scope.cents
      )
        return [];
      const anchor = new Date(t.scope.at);
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: t.timeZone,
        day: "numeric",
        year: "numeric",
        month: "numeric",
      }).formatToParts(anchor);
      const take = (kind: string) =>
        Number(parts.find((p) => p.type === kind)?.value);
      if (y * 12 + m < take("year") * 12 + take("month") - 1) return [];
      const day = Math.min(last, take("day"));
      const deadline = new Intl.DateTimeFormat("en-US", {
        timeZone: t.timeZone,
        day: "numeric",
        year: "numeric",
        month: "numeric",
      }).formatToParts(t.expiresAt);
      const end = (key: string) =>
        Number(deadline.find((p) => p.type === key)?.value);
      if (
        Date.UTC(y, m, day) >
        Date.UTC(end("year"), end("month") - 1, end("day"))
      )
        return [];
      return [{ id: t.id, name: t.goal, cents: t.scope.cents, day }];
    })
    .sort((a, b) => a.day - b.day);
}
