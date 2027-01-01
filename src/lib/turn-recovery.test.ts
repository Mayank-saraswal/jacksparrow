import { afterEach, expect, it, vi } from "vitest";
import {
  currentTarget,
  finalTurn,
  redirectPhrase,
  stopPhrase,
  watchJournal,
  wakeTurns,
  type Snapshot,
} from "./turn-recovery";
import { sendTurn } from "./turn-client";

const id = "11111111-1111-4111-8111-111111111111";
const item = {
  id,
  conversation: "fixture",
  state: "running",
  canStop: true,
  version: 2,
};
const journal = (version = 2): Snapshot => ({
  items: [{ ...item, version }],
  task: null,
  next: null,
});
const result = "Plan तैयार है";
const packet = (
  status: number,
  version: number,
  body: string | null = null,
  room = "fixture",
) =>
  new Response(body, {
    status,
    headers: {
      "x-conversation-id": room,
      "x-turn-version": String(version),
      "x-turn-state": status === 200 ? "completed" : "running",
      "x-turn-bytes": String(new TextEncoder().encode(result).length),
      "x-can-stop": "1",
    },
  });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
it("M7 exact steering requires one visible target and an unambiguous command", () => {
  expect(stopPhrase("Should I stop the current task?")).toBe(false);
  expect(stopPhrase("stop current task")).toBe(true);
  expect(redirectPhrase("pehle wali rok do, sirf summary")).toBe(true);
  expect(redirectPhrase("pehle wali rok do, sirf summary then send it")).toBe(
    false,
  );
  expect(currentTarget(journal(), "wrong")).toBeUndefined();
  expect(currentTarget(journal(), "fixture")).toEqual({ id, version: 2 });
  expect(
    currentTarget(
      { ...journal(), items: [item, { ...item, id: "second" }] },
      "fixture",
    ),
  ).toBeUndefined();
  expect(
    currentTarget(
      { ...journal(), items: [{ ...item, canStop: false }] },
      "fixture",
    ),
  ).toBeUndefined();
});
it("M7 truncated UTF-8 terminal response is never shown and gets one read-only recovery", async () => {
  const ctrl = new AbortController();
  const read = vi.fn(async (_after: string) => packet(200, 4, result));
  const reply = await finalTurn(packet(200, 4, "Plan"), id, ctrl.signal, read);
  expect(await reply.text()).toBe(result);
  expect(read.mock.calls).toEqual([[""]]);
  const lost = vi.fn(async () => packet(200, 4, "Plan"));
  await expect(
    finalTurn(packet(200, 4, "Plan"), id, ctrl.signal, lost),
  ).rejects.toThrow("Incomplete");
  expect(lost).toHaveBeenCalledTimes(1);
});
it("M7 a 304 gap requires a full snapshot, regressions and swapped rooms never render", async () => {
  vi.useFakeTimers();
  for (const mode of ["gap", "older", "other", "revoked"]) {
    const read = vi.fn(async (v: string) => {
      if (!v) return packet(200, 5, result);
      if (mode === "gap") return packet(304, 4);
      if (mode === "other") return packet(200, 5, result, "another");
      if (mode === "older") return packet(200, 1, result);
      return new Response(null, { status: 403 });
    });
    const p = finalTurn(
      packet(202, 2),
      id,
      new AbortController().signal,
      read,
    ).then(
      (r) => r.status,
      () => 0,
    );
    wakeTurns();
    await vi.advanceTimersByTimeAsync(500);
    expect(await p).toBe(mode === "gap" ? 200 : mode === "revoked" ? 403 : 0);
    expect(read.mock.calls).toEqual(mode === "gap" ? [["2"], [""]] : [["2"]]);
  }
});
it("M7 observer coalesces late and duplicate hints, drops stale page and masks changes after logout", async () => {
  vi.useFakeTimers();
  const views: (number | null)[] = [];
  let calls = 0;
  let release!: (s: Snapshot) => void;
  const slow = new Promise<Snapshot>((r) => {
    release = r;
  });
  const stop = watchJournal(
    async () => {
      calls++;
      if (calls === 1) return journal(3);
      if (calls === 2) return journal(2);
      if (calls === 3) return journal(5);
      return slow;
    },
    (s) => views.push(s?.items[0]?.version ?? null),
  );
  await vi.advanceTimersByTimeAsync(0);
  for (let i = 0; i < 60; i++) wakeTurns();
  await vi.advanceTimersByTimeAsync(150);
  expect(calls).toBe(2);
  wakeTurns();
  await vi.advanceTimersByTimeAsync(150);
  wakeTurns();
  await vi.advanceTimersByTimeAsync(150);
  stop();
  release(journal(6));
  await vi.advanceTimersByTimeAsync(60000);
  expect(calls).toBe(4);
  expect(views).toEqual([3, null, 5]);
});

it("M7 quiet reads and foreground hint vs dropped hint latency on the real web client", async () => {
  vi.useFakeTimers();
  let seed = 241;
  vi.spyOn(Math, "random").mockImplementation(
    () => (seed = (seed * 48271) % 2147483647) / 2147483647,
  );
  const visibility: number[] = [],
    fallback: number[] = [],
    reads: number[] = [];
  for (let i = 0; i < 32; i++) {
    const ctrl = new AbortController();
    let posts = 0,
      lookups = 0,
      done = false;
    vi.stubGlobal("fetch", (_: string, options: RequestInit) => {
      if (options.method === "POST") {
        posts++;
        return Promise.resolve(packet(202, 2));
      }
      lookups++;
      return Promise.resolve(done ? packet(200, 3, result) : packet(304, 2));
    });
    const stop = watchJournal(
      async () => {
        lookups++;
        return journal();
      },
      page => expect(page?.items[0]?.conversation).toBe("fixture"),
    );
    let visible = 0;
    const p = sendTurn(
      { current: null },
      { body: "{}", signal: ctrl.signal },
    ).then(async (r) => {
      expect(await r.text()).toBe(result);
      visible = Date.now();
    });
    await vi.advanceTimersByTimeAsync(60000);
    reads.push(lookups);
    expect(lookups).toBeLessThanOrEqual(18);
    await vi.advanceTimersByTimeAsync((i % 16) * 743);
    const end = Date.now();
    done = true;
    if (i % 2 === 0) {
      await vi.advanceTimersByTimeAsync(50);
      for (let j = 0; j < 8; j++) wakeTurns();
    }
    await vi.advanceTimersByTimeAsync(15000);
    await p;
    stop();
    ctrl.abort();
    expect(posts).toBe(1);
    expect(visible).toBeGreaterThanOrEqual(end);
    (i % 2 === 0 ? visibility : fallback).push(visible - end);
  }
  expect(Math.max(...visibility)).toBeLessThan(2000);
  expect(Math.max(...fallback)).toBeLessThan(14500);
  console.log("M7POLL", JSON.stringify({ visibility, fallback, reads }));
});
it("M7 a hint arriving while a conditional read is in flight forces a bounded trailing read", async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  let attempts = 0;
  const read = vi.fn(async () => {
    if (++attempts === 1) {
      wakeTurns();
      return packet(304, 2);
    }
    return packet(200, 3, result);
  });
  const p = finalTurn(packet(202, 2), id, controller.signal, read).then(
    (r) => r.status,
    () => 0,
  );
  wakeTurns();
  await vi.advanceTimersByTimeAsync(500);
  controller.abort();
  expect(await p).toBe(200);
  expect(read).toHaveBeenCalledTimes(2);
});
