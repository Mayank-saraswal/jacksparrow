import "server-only";
import { db } from "@/server/db";
import { draining } from "./intent";
import type { Lane } from "./recovery";

type Sweep =
  | Lane
  | "delivery"
  | "mail"
  | "verification"
  | "memory"
  | "exports"
  | "sync"
  | "maintenance"
  | "replies";

// Called only by a cron's terminal durable step. Neither replay nor an older
// clock finishing late can refresh liveness. A thrown step ages into silence.
export async function recordSweep(
  lane: Sweep,
  scheduled: number | undefined,
  { offered, local, failed } = { offered: 0, local: 0, failed: 0 },
) {
  if (scheduled === undefined || !Number.isSafeInteger(scheduled)) return 0;
  const outcome = draining() ? "draining" : failed || local ? "degraded" : "ok";
  return db.$executeRaw`INSERT INTO assistant_sweeps
    (id,scheduled_at,last_success_at,outcome,offered,fallback,failed)
    VALUES (${lane},${new Date(scheduled)},CASE WHEN ${outcome}='ok' THEN clock_timestamp() END,
      ${outcome},${offered},${local},${failed})
    ON CONFLICT(id) DO UPDATE SET scheduled_at=excluded.scheduled_at,finished_at=excluded.finished_at,
      last_success_at=coalesce(excluded.last_success_at,assistant_sweeps.last_success_at),
      outcome=excluded.outcome,offered=excluded.offered,fallback=excluded.fallback,failed=excluded.failed
    WHERE excluded.scheduled_at>assistant_sweeps.scheduled_at`;
}
