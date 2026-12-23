import { expect, it, vi } from "vitest";
import { GET } from "./route";
const check = vi.hoisted(() => vi.fn());
vi.mock("@/server/db", () => ({ db: { $queryRaw: check } }));

it("shares concurrent readiness checks, conceals errors, and rechecks after the cache expires", async () => {
  vi.useFakeTimers();
  try {
    check
      .mockRejectedValueOnce(Error("private details"))
      .mockResolvedValueOnce([{ ready: false }])
      .mockResolvedValueOnce([{ ready: true }]);
    const [first, second] = await Promise.all([GET(), GET()]);
    expect(first.status).toBe(503);
    expect(await second.json()).toEqual({ ok: false });
    expect(check).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5100);
    expect((await GET()).status).toBe(503);
    vi.advanceTimersByTime(5100);
    expect((await GET()).status).toBe(200);
  } finally {
    vi.useRealTimers();
  }
});
