import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/bots/route";
import type { Roster } from "@/lib/bot-contract";
import { db } from "@/server/db";
import { liveSession } from "@/server/privacy/access";
import {
  deletionVersion,
  scheduleDeletion,
  cancelDeletion,
} from "@/server/privacy/erasure";
import { offlineOnly } from "@/server/offline/guard";
import { syntheticUtterance, voiceLab } from "@/server/offline/voice";

const mock = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (
    process.env.NODE_ENV !== "test" ||
    !url ||
    !/^postgresql:\/\/postgres@127\.0\.0\.1:[1-9]\d{0,4}\/hedwigs_test\w+$/.test(
      url,
    )
  )
    throw Error("Loopback fixture required");
  process.env.DATABASE_URL = process.env.DIRECT_URL = url;
  return {
    user: "",
    org: null as string | null,
    deny: vi.fn(() => {
      throw Error("Unexpected external call");
    }),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({ env: { NODE_ENV: "test" } }));
vi.mock("@clerk/nextjs/server", () => ({
  auth: () => ({ userId: mock.user, orgId: mock.org }),
}));
vi.mock("@/server/agent/binding", () => ({ accountKey: mock.deny }));
vi.mock("@/server/storage", () => ({ purgeLegacyExports: mock.deny }));
vi.mock("@/server/privacy/export", () => ({ purgeExport: mock.deny }));
vi.mock("@/inngest/client", () => ({ inngest: { send: mock.deny } }));
vi.mock("ai", () => ({ generateText: mock.deny, streamText: mock.deny }));

type Voice = ReturnType<typeof voiceLab>;
const open = new Set<Voice>();
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", mock.deny);
});
afterEach(() => {
  for (const v of open) v.stop();
  open.clear();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  expect(mock.deny).not.toHaveBeenCalled();
});
afterAll(async () => {
  await db.$disconnect();
});
const denied = /^Offline voice unavailable$/;
const url = "http://localhost/api/bots";
const fields = { role: "analyst", gmail: false, reminders: false };
async function fixture(mode: "personal" | "group" | "workspace" = "personal") {
  offlineOnly();
  const userId = randomUUID(),
    workspace = mode === "workspace" ? randomUUID() : null;
  await db.user.create({ data: { id: userId } });
  if (workspace)
    await db.organization.create({
      data: {
        id: workspace,
        name: "Test",
        memberships: { create: { userId, role: "member" } },
      },
    });
  async function change(body: unknown) {
    mock.user = userId;
    mock.org = workspace;
    const r = await POST(
      new Request(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
    expect(r.status).toBe(200);
    return ((await r.json()) as { id: string }).id;
  }
  const direct = await change({ action: "create", name: "Guide", ...fields });
  const r = await GET(new Request(url));
  expect(r.status).toBe(200);
  const bot = ((await r.json()) as Roster).rooms.find(
    (v) => v.id === direct,
  )!.lead;
  const room =
    mode === "group"
      ? await change({ action: "group", members: [bot], name: "Reading" })
      : direct;
  const principal = {
    userId,
    workspace,
    epoch: await liveSession(userId, workspace),
    ownerEpoch: await deletionVersion(userId),
    device: randomUUID(),
    session: randomUUID(),
    permission: "granted",
    foreground: true,
  };
  const target = { room, bot, botRevision: 1, audience: 1, seconds: 20 };
  const delivered: {
    cue: ArrayBuffer;
    signal: AbortSignal;
    ticket: Parameters<Parameters<typeof voiceLab>[2]>[2];
  }[] = [];
  function broker(transport?: Parameters<typeof voiceLab>[3]) {
    const v = voiceLab(
      () => principal,
      target,
      (cue, signal, ticket) => {
        expect(new Uint8Array(cue).some(Boolean)).toBe(true);
        expect(signal.aborted).toBe(false);
        delivered.push({ cue, signal, ticket });
      },
      transport,
    );
    open.add(v);
    return v;
  }
  return { principal, target, broker, delivered, change };
}
const start = (v: Voice) => v.start({ ...v.review, consent: true });
function captured(
  v: Voice,
  key: string,
  seq = 0,
  lang: Parameters<typeof syntheticUtterance>[0] = "en",
  weak = false,
) {
  const id = v.begin(key, seq);
  for (const [i, b] of syntheticUtterance(lang, weak).entries()) {
    v.push(key, id, i, b);
    expect(new Uint8Array(b).some(Boolean)).toBe(false);
  }
  return id;
}
function gate() {
  let resolve!: () => void;
  const pending = new Promise<void>((done) => {
    resolve = done;
  });
  return { wait: () => pending, resolve };
}

it("emits only closed English, Hinglish and Hindi review drafts, with no chat or approval writes", async () => {
  const f = await fixture("group");
  const v = f.broker(),
    key = await start(v),
    userId = f.principal.userId,
    conversationId = f.target.room;
  const pending = await db.pendingAction.create({
    data: { userId, conversationId, channel: "web", kind: "send_email" },
  });
  const phrases = [
    ["en", "How does a rainbow form?"],
    ["hi-Latn", "Rainbow kaise banta hai?"],
    ["hi", "इंद्रधनुष कैसे बनता है?"],
  ] as const;
  for (const [seq, [locale, draft]] of phrases.entries()) {
    const id = captured(v, key, seq, locale);
    expect(await v.finish(key, id)).toEqual({
      kind: "review",
      confidence: "high",
      locale,
      draft,
      source: { origin: "synthetic", itemId: id, epoch: 0 },
    });
    await v.play(key, id, 0);
    await v.play(key, id, 1);
  }
  const weak = captured(v, key, 3, "hi-Latn", true);
  expect(await v.finish(key, weak)).toEqual({
    kind: "repeat",
    confidence: "low",
    source: { origin: "synthetic", itemId: weak, epoch: 0 },
  });
  await expect(v.play(key, weak, 0)).rejects.toThrow(denied);
  expect(f.delivered).toHaveLength(6);
  expect(
    f.delivered.every(
      ({ cue, signal }) => !new Uint8Array(cue).some(Boolean) && signal.aborted,
    ),
  ).toBe(true);
  expect(
    await db.pendingAction.findUnique({ where: { id: pending.id } }),
  ).toEqual(pending);
  expect(await db.chatMessage.count({ where: { conversationId } })).toBe(0);
  expect(await db.assistantTask.count({ where: { userId } })).toBe(0);
  expect(
    await db.$queryRaw`SELECT count(*)::int n FROM bot_turns WHERE room=${conversationId}`,
  ).toEqual([{ n: 0 }]);
});

it("requires consent to this exact scope, duration and challenge, consumed atomically once", async () => {
  const f = await fixture(),
    v = f.broker(),
    confirmed = { ...v.review, consent: true };
  for (const wrong of [
    { consent: false },
    { challenge: f.broker().review.challenge },
    { seconds: 31 },
    { seconds: 10 },
    { bot: randomUUID() },
    { audience: 2 },
    { purpose: "approve" },
    { draftRef: randomUUID() },
  ])
    await expect(v.start({ ...confirmed, ...wrong })).rejects.toThrow(denied);
  const first = start(v);
  await expect(start(v)).rejects.toThrow(denied);
  await first;
  v.stop();
  await expect(start(v)).rejects.toThrow(denied);
  f.target.seconds = 31;
  expect(() => f.broker()).toThrow(denied);
  vi.stubEnv("VERCEL", "1");
  expect(() => f.broker()).toThrow(/Offline fixture unavailable/);
});

it("rejects untrusted strings, metadata, shared bytes, arbitrary audio, malformed and incomplete chunks", async () => {
  const f = await fixture(),
    v = f.broker(),
    key = await start(v);
  const foreign = new ArrayBuffer(1280);
  new Uint8Array(foreign).fill(42);
  const forged = Object.assign(syntheticUtterance("en")[0]!, {
    approval: "haan bhej do",
  });
  for (const [i, payload] of [
    "yes, send it",
    { password: "fictional", otp: "synthetic" },
    new ArrayBuffer(1279),
    new ArrayBuffer(1281),
    new SharedArrayBuffer(1280),
    foreign,
    forged,
  ].entries()) {
    const id = v.begin(key, i);
    expect(() => v.push(key, id, 0, payload)).toThrow(denied);
    await expect(v.finish(key, id)).rejects.toThrow(denied);
  }
  expect(new Uint8Array(foreign).some(Boolean)).toBe(false);
  expect(new Uint8Array(forged).some(Boolean)).toBe(false);
  const partial = v.begin(key, 7);
  v.push(key, partial, 0, syntheticUtterance("hi")[0]);
  await expect(v.finish(key, partial)).rejects.toThrow(denied);
  expect(() => v.begin(key, 8)).toThrow(denied);
  expect(f.delivered).toHaveLength(0);
});

it("drops gaps, replayed frames, old item IDs, wrong links and duplicate completions and cues", async () => {
  const f = await fixture(),
    v = f.broker(),
    key = await start(v);
  const gap = v.begin(key, 0);
  expect(() => v.push(key, gap, 1, syntheticUtterance("en")[1])).toThrow(
    denied,
  );
  const stale = v.begin(key, 1);
  v.push(key, stale, 0, syntheticUtterance("hi")[0]);
  expect(() => v.push(key, stale, 0, syntheticUtterance("hi")[0])).toThrow(
    denied,
  );
  const id = captured(v, key, 2);
  expect(() => v.begin(key, 2)).toThrow(denied);
  expect(() => v.interrupt(key, stale)).toThrow(denied);
  const frame = syntheticUtterance("en")[0]!;
  expect(() => v.push(randomUUID(), id, 0, frame)).toThrow(denied);
  expect(new Uint8Array(frame).some(Boolean)).toBe(false);
  const sent = v.finish(key, id);
  await expect(v.finish(key, id)).rejects.toThrow(denied);
  await sent;
  await expect(v.play(key, id, 1)).rejects.toThrow(denied);
  const playing = v.play(key, id, 0);
  await expect(v.play(key, id, 0)).rejects.toThrow(denied);
  await playing;
  await expect(v.play(key, id, 0)).rejects.toThrow(denied);
  expect(f.delivered).toHaveLength(1);
});

it.each(["barge", "interrupt", "stop", "loss"])(
  "silences active playback synchronously on %s and drops a queued cue",
  async (reason) => {
    const f = await fixture(),
      g = gate();
    let delay = false;
    const v = f.broker(async () => {
        if (delay) await g.wait();
      }),
      key = await start(v);
    const id = captured(v, key);
    await v.finish(key, id);
    await v.play(key, id, 0);
    delay = true;
    const queued = v.play(key, id, 1);
    if (reason === "barge") v.begin(key, 1);
    if (reason === "interrupt") v.interrupt(key, id);
    if (reason === "stop") v.stop();
    if (reason === "loss") v.disconnect(key);
    expect(f.delivered[0]?.signal.aborted).toBe(true);
    await expect(queued).rejects.toThrow(denied);
    g.resolve();
    expect(f.delivered).toHaveLength(1);
  },
);

it("requires affirmative reconnect, rotates links and never restores old speech or accepts late completion", async () => {
  const f = await fixture(),
    g = gate();
  let first = true;
  const v = f.broker(async () => {
    if (first) {
      first = false;
      await g.wait();
    }
  });
  const key = await start(v),
    id = captured(v, key);
  const late = expect(v.finish(key, id)).rejects.toThrow(denied);
  v.disconnect(key);
  await expect(v.reconnect(key, false)).rejects.toThrow(denied);
  const next = await v.reconnect(key, true);
  expect(next).not.toEqual(key);
  await expect(v.reconnect(key, true)).rejects.toThrow(denied);
  expect(() => v.begin(key, 1)).toThrow(denied);
  await expect(v.finish(next, id)).rejects.toThrow(denied);
  const fresh = captured(v, next, 1, "hi");
  expect(await v.finish(next, fresh)).toMatchObject({
    kind: "review",
    source: { origin: "synthetic", itemId: fresh, epoch: 1 },
  });
  await late;
  g.resolve();
  await v.play(next, fresh, 0);
  v.disconnect(next);
  const last = await v.reconnect(next, true);
  v.disconnect(last);
  await expect(v.reconnect(last, true)).rejects.toThrow(denied);
});

it("releases both a never-ending transcription and a late transport rejection on stop", async () => {
  const f = await fixture();
  for (const late of [false, true]) {
    const g = gate(),
      v = f.broker(async () => {
        await g.wait();
        throw Error("synthetic transport");
      });
    const key = await start(v),
      id = captured(v, key);
    const pending = v.finish(key, id);
    v.stop();
    await expect(pending).rejects.toThrow(denied);
    if (late) g.resolve();
  }
  expect(f.delivered).toHaveLength(0);
});
it("closes on transport failure without propagation of provider text", async () => {
  const f = await fixture(),
    v = f.broker(async () => {
      throw Error("synthetic sensitive payload");
    }),
    key = await start(v);
  await expect(v.finish(key, captured(v, key))).rejects.toThrow(denied);
  expect(() => v.begin(key, 1)).toThrow(denied);
});
it("expires at the original deadline even after a reconnect", async () => {
  const f = await fixture();
  vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
  const v = f.broker(),
    key = await start(v);
  vi.advanceTimersByTime(15000);
  v.disconnect(key);
  const next = await v.reconnect(key, true),
    id = captured(v, next);
  await v.finish(next, id);
  await v.play(next, id, 0);
  vi.advanceTimersByTime(4999);
  expect(f.delivered[0]?.signal.aborted).toBe(false);
  vi.advanceTimersByTime(1);
  expect(f.delivered[0]?.signal.aborted).toBe(true);
  await expect(v.play(next, id, 1)).rejects.toThrow(denied);
  expect(() => v.begin(next, 1)).toThrow(denied);
});

it("caps accelerated media duration and expires unused consent challenges", async () => {
  const f = await fixture();
  vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
  const stale = f.broker();
  vi.advanceTimersByTime(30000);
  await expect(start(stale)).rejects.toThrow(denied);
  f.target.seconds = 1;
  const v = f.broker(),
    key = await start(v);
  for (let i = 0; i < 4; i++) captured(v, key, i);
  const over = v.begin(key, 4);
  const frame = syntheticUtterance("hi")[0]!;
  expect(() => v.push(key, over, 0, frame)).toThrow(denied);
  expect(new Uint8Array(frame).some(Boolean)).toBe(false);
  expect(() => v.begin(key, 5)).toThrow(denied);
});

it("rejects getters without reading a payload as metadata", async () => {
  const f = await fixture(),
    v = f.broker(),
    key = await start(v),
    id = v.begin(key, 0);
  const frame = syntheticUtterance("en")[0]!;
  Object.defineProperty(frame, "byteLength", { get: mock.deny });
  expect(() => v.push(key, id, 0, frame)).toThrow(denied);
  expect(new Uint8Array(frame).some(Boolean)).toBe(false);
});

it("requires current session, device, local permission and foreground on each input", async () => {
  for (const change of [
    { session: randomUUID() },
    { device: randomUUID() },
    { permission: "denied" },
    { foreground: false },
  ]) {
    const f = await fixture(),
      v = f.broker(),
      key = await start(v);
    const id = v.begin(key, 0);
    const original = { ...f.principal };
    Object.assign(f.principal, change);
    expect(() => v.push(key, id, 0, syntheticUtterance("hi")[0])).toThrow(
      denied,
    );
    Object.assign(f.principal, original);
    expect(() => v.begin(key, 1)).toThrow(denied);
  }
});

it("rejects another owner, unrelated Bot, stale revision and cross-workspace at admission", async () => {
  const x = await fixture(),
    y = await fixture("workspace");
  const prev = { ...x.target };
  for (const wrong of [
    y.target,
    { bot: y.target.bot },
    { botRevision: 2 },
    { audience: 2 },
  ]) {
    Object.assign(x.target, prev, wrong);
    await expect(start(x.broker())).rejects.toThrow(denied);
  }
  Object.assign(x.target, prev);
  Object.assign(x.principal, {
    workspace: y.principal.workspace,
    epoch: y.principal.epoch,
  });
  await expect(start(x.broker())).rejects.toThrow(denied);
});
it("fences an old workspace epoch after removal and regrant", async () => {
  const f = await fixture("workspace"),
    v = f.broker(),
    key = await start(v);
  v.disconnect(key);
  const membership = {
    userId: f.principal.userId,
    orgId: f.principal.workspace!,
  };
  await db.membership.deleteMany({ where: membership });
  await db.membership.create({ data: { ...membership, role: "member" } });
  await expect(v.reconnect(key, true)).rejects.toThrow(denied);
});

it("blocks stale sessions after account deletion is scheduled and canceled", async () => {
  const f = await fixture(),
    v = f.broker(),
    key = await start(v),
    id = captured(v, key);
  const { userId, ownerEpoch } = f.principal;
  const ticket = await scheduleDeletion(userId, ownerEpoch);
  await cancelDeletion(userId, ticket.ticket);
  expect(await deletionVersion(userId)).not.toEqual(ownerEpoch);
  await expect(v.finish(key, id)).rejects.toThrow(denied);
});
it("drops a late transcript after group audience replacement through /api/bots", async () => {
  const g = gate(),
    f = await fixture("group"),
    v = f.broker(g.wait),
    key = await start(v),
    id = captured(v, key);
  const late = v.finish(key, id);
  const second = await f.change({
    action: "create",
    name: "Writer",
    ...fields,
  });
  const other = (
    (await (await GET(new Request(url))).json()) as Roster
  ).rooms.find((r) => r.id === second)!.lead;
  await f.change({
    action: "members",
    id: f.target.room,
    revision: 1,
    members: [other],
  });
  g.resolve();
  await expect(late).rejects.toThrow(denied);
  expect(f.delivered).toHaveLength(0);
});
it("rechecks the Bot before every cue and aborts when disabled", async () => {
  const f = await fixture(),
    v = f.broker(),
    key = await start(v),
    id = captured(v, key);
  await v.finish(key, id);
  await v.play(key, id, 0);
  await f.change({
    action: "edit",
    id: f.target.bot,
    revision: 1,
    name: "Guide",
    enabled: false,
    ...fields,
  });
  await expect(v.play(key, id, 1)).rejects.toThrow(denied);
  expect(f.delivered[0]?.signal.aborted).toBe(true);
  expect(f.delivered).toHaveLength(1);
});

it("isolates two sessions of the same owner and redacts identity failures", async () => {
  const f = await fixture();
  expect(() =>
    voiceLab(
      () => {
        throw Error("synthetic private identity");
      },
      f.target,
      mock.deny,
    ),
  ).toThrow(denied);
  const a = f.broker(),
    b = f.broker();
  const [keyA, keyB] = await Promise.all([start(a), start(b)]);
  const idA = captured(a, keyA),
    idB = captured(b, keyB);
  await expect(a.finish(keyB, idB)).rejects.toThrow(denied);
  await expect(b.finish(keyB, idA)).rejects.toThrow(denied);
  a.stop();
  await expect(a.finish(keyA, idA)).rejects.toThrow(denied);
  expect(await b.finish(keyB, idB)).toMatchObject({
    kind: "review",
    source: { itemId: idB },
  });
});
it("withdrawal during admission or reconnect never returns a fresh link", async () => {
  const f = await fixture();
  const first = f.broker();
  const opening = start(first);
  first.stop();
  await expect(opening).rejects.toThrow(denied);
  const second = f.broker(),
    key = await start(second);
  second.disconnect(key);
  const resuming = second.reconnect(key, true);
  second.stop();
  await expect(resuming).rejects.toThrow(denied);
  expect(() => second.begin(key, 0)).toThrow(denied);
  expect(f.delivered).toHaveLength(0);
});

it("keeps only the acknowledged sentence when both cues are queued before barge-in", async () => {
  const f = await fixture(),
    v = f.broker(),
    key = await start(v),
    id = captured(v, key);
  await v.finish(key, id);
  await v.play(key, id, 0);
  await v.play(key, id, 1);
  expect(f.delivered).toHaveLength(2);
  expect(await v.simulatedContext(key)).toEqual([]);
  const first = { ...f.delivered[0]!.ticket, playedMs: 80 };
  const second = { ...f.delivered[1]!.ticket, playedMs: 80 };
  await v.acknowledge(key, first);
  const next = captured(v, key, 1, "hi");
  expect(f.delivered.every((c) => c.signal.aborted)).toBe(true);
  await expect(v.acknowledge(key, second)).rejects.toThrow(denied);
  await expect(v.acknowledge(key, { ...second, itemId: next })).rejects.toThrow(
    denied,
  );
  await v.finish(key, next);
  const context = await v.simulatedContext(key);
  expect(context).toEqual([
    { itemId: id, epoch: 0, sequence: 0, sentence: "A draft is ready." },
  ]);
  expect(Object.isFrozen(context) && Object.isFrozen(context[0])).toBe(true);
});

it("consumes only complete, one-use ordered playback receipts for this item and link", async () => {
  const f = await fixture(),
    v = f.broker(),
    key = await start(v),
    id = captured(v, key);
  await v.finish(key, id);
  await v.play(key, id, 0);
  await v.play(key, id, 1);
  const first = { ...f.delivered[0]!.ticket, playedMs: 80 };
  const second = { ...f.delivered[1]!.ticket, playedMs: 80 };
  await expect(v.acknowledge(randomUUID(), first)).rejects.toThrow(denied);
  for (const invalid of [
    second,
    { ...first, playedMs: 79 },
    { ...first, epoch: 1 },
    { ...first, sequence: 1 },
    { ...first, itemId: randomUUID() },
    { ...first, cueId: randomUUID() },
    { ...first, sentence: "Approval" },
  ]) {
    await expect(v.acknowledge(key, invalid)).rejects.toThrow(denied);
  }
  expect(await v.simulatedContext(key)).toEqual([]);
  const firstAck = v.acknowledge(key, first);
  await expect(v.acknowledge(key, first)).rejects.toThrow(denied);
  await firstAck;
  await expect(v.acknowledge(key, first)).rejects.toThrow(denied);
  await v.acknowledge(key, second);
  await expect(v.acknowledge(key, second)).rejects.toThrow(denied);
  expect(await v.simulatedContext(key)).toEqual([
    { itemId: id, epoch: 0, sequence: 0, sentence: "A draft is ready." },
    { itemId: id, epoch: 0, sequence: 1, sentence: "You can review it here." },
  ]);
  v.disconnect(key);
  const again = await v.reconnect(key, true);
  await expect(v.acknowledge(again, second)).rejects.toThrow(denied);
  await expect(v.simulatedContext(key)).rejects.toThrow(denied);
  expect(await v.simulatedContext(again)).toEqual([]);
  v.stop();
  await expect(v.simulatedContext(again)).rejects.toThrow(denied);
});

it("an interrupt beats in-flight acknowledgement and never passes a generated cue to context", async () => {
  const f = await fixture(),
    g = gate();
  let held = false;
  const v = f.broker(async () => {
      if (held) await g.wait();
    }),
    key = await start(v),
    id = captured(v, key);
  await v.finish(key, id);
  await v.play(key, id, 0);
  held = true;
  const late = v.acknowledge(key, { ...f.delivered[0]!.ticket, playedMs: 80 });
  v.interrupt(key, id);
  await expect(late).rejects.toThrow(denied);
  g.resolve();
  expect(await v.simulatedContext(key)).toEqual([]);
});

it("blocks acknowledgment and context reads after workspace access is revoked", async () => {
  const f = await fixture("workspace"),
    v = f.broker(),
    other = f.broker();
  const key = await start(v),
    k2 = await start(other);
  for (const [broker, k] of [
    [v, key],
    [other, k2],
  ] as const) {
    const id = captured(broker, k);
    await broker.finish(k, id);
    await broker.play(k, id, 0);
  }
  await other.acknowledge(k2, { ...f.delivered[1]!.ticket, playedMs: 80 });
  await db.membership.deleteMany({
    where: { orgId: f.principal.workspace!, userId: f.principal.userId },
  });
  await expect(
    v.acknowledge(key, { ...f.delivered[0]!.ticket, playedMs: 80 }),
  ).rejects.toThrow(denied);
  await expect(other.simulatedContext(k2)).rejects.toThrow(denied);
  expect(f.delivered.every((c) => c.signal.aborted)).toBe(true);
});

it("publishes Tuesday once on the same link despite delayed Monday completion and duplicate Tuesday", async () => {
  const f = await fixture(),
    control = f.broker(),
    baseline = await start(control);
  expect(
    await control.finish(baseline, captured(control, baseline, 0, "monday")),
  ).toMatchObject({
    kind: "review",
    locale: "en",
    draft: "I prefer Monday.",
  });
  control.stop();
  const delay = gate(),
    completed = gate();
  let first = true;
  const v = f.broker(async () => {
    if (first) {
      first = false;
      await delay.wait();
      completed.resolve();
    }
  });
  const key = await start(v),
    monday = captured(v, key, 0, "monday");
  const published: Awaited<ReturnType<Voice["finish"]>>[] = [];
  async function publish(id: string) {
    published.push(await v.finish(key, id));
  }
  const stale = expect(publish(monday)).rejects.toThrow(denied);
  const tuesday = captured(v, key, 1, "tuesday");
  await publish(tuesday);
  const expected = [
    {
      kind: "review",
      confidence: "high",
      locale: "hi-Latn",
      draft: "Correction, Tuesday better hai.",
      source: { origin: "synthetic", epoch: 0, itemId: tuesday },
    },
  ];
  expect(published).toEqual(expected);
  delay.resolve();
  await completed.wait();
  await stale;
  await expect(publish(tuesday)).rejects.toThrow(denied);
  expect(published).toEqual(expected);
  expect(await v.simulatedContext(key)).toEqual([]);
  expect(
    await db.chatMessage.count({ where: { conversationId: f.target.room } }),
  ).toBe(0);
});

it("expires a receipt during transport and bounds rereads even when no sentence was heard", async () => {
  const f = await fixture(),
    delay = gate();
  vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
  let hold = false;
  const v = f.broker(async () => {
      if (hold) await delay.wait();
    }),
    key = await start(v),
    id = captured(v, key);
  await v.finish(key, id);
  await v.play(key, id, 0);
  hold = true;
  const ticket = { ...f.delivered[0]!.ticket, playedMs: 80 };
  const ack = v.acknowledge(key, ticket);
  vi.advanceTimersByTime(5000);
  delay.resolve();
  await expect(ack).rejects.toThrow(denied);
  await expect(v.acknowledge(key, ticket)).rejects.toThrow(denied);
  for (let n = 0; n < 16; n++)
    expect(await v.simulatedContext(key)).toEqual([]);
  await expect(v.simulatedContext(key)).rejects.toThrow(denied);
});
