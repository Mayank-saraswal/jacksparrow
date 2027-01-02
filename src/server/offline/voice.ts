import "server-only";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual, types } from "node:util";
import { z } from "zod";
import { assertMember } from "@/server/authz";
import { db } from "@/server/db";
import { offlineOnly } from "./guard";

// Trusted offline fixture supplies this snapshot independently of every packet.
const actor = z.strictObject({
  userId: z.uuid(),
  workspace: z.uuid().nullable(),
  epoch: z.union([z.literal("personal"), z.uuid()]),
  ownerEpoch: z.uuid(),
  device: z.uuid(),
  session: z.uuid(),
  permission: z.literal("granted"),
  foreground: z.literal(true),
});
const scope = z.strictObject({
  room: z.string().regex(/^bot-[a-f0-9-]{36}$/),
  audience: z.int().positive(),
  bot: z.uuid(),
  botRevision: z.int().positive(),
  seconds: z.int().min(1).max(30),
});
const consent = scope.extend({
  challenge: z.uuid(),
  purpose: z.literal("draft-review"),
  consent: z.literal(true),
});
function deny(): never {
  throw Error("Offline voice unavailable");
}
function checked<T>(schema: z.ZodType<T>, input: unknown): T {
  try {
    const p = schema.safeParse(input);
    if (p.success) return p.data;
  } catch {
    /* redact */
  }
  return deny();
}

async function authority(o: z.infer<typeof actor>, s: z.infer<typeof scope>) {
  offlineOnly();
  if (o.workspace) await assertMember(o.workspace, o.userId);
  offlineOnly();
  const rows = await db.$queryRaw<{ ok: number }[]>`
    SELECT 1 ok FROM users u
    JOIN bot_rooms r ON r.owner_id=u.id AND r.scope=${o.workspace ?? ""}
    JOIN chat_conversations c ON c.id=r.id AND c.user_id=u.id
      AND c.workspace IS NOT DISTINCT FROM ${o.workspace}::text
    JOIN bot_profiles b ON b.id=ANY(r.members) AND b.owner_id=u.id AND b.scope=r.scope
    WHERE u.id=${o.userId} AND u.deletion_version::text=${o.ownerEpoch}
      AND u.deletion_scheduled_at IS NULL AND privacy_valid(u.id,c.workspace,c.created_at)
      AND r.id=${s.room} AND r.revision=${s.audience} AND bot_room_open(r)
      AND b.id=${s.bot} AND b.revision=${s.botRevision} AND b.enabled
      AND ((r.scope='' AND ${o.epoch}='personal') OR EXISTS (
        SELECT FROM memberships m WHERE m.user_id=u.id AND m.org_id=r.scope
        AND m.role IN ('member','admin') AND m.access_key::text=${o.epoch}
        FOR SHARE NOWAIT))
    FOR SHARE OF u,r,c,b NOWAIT`;
  if (rows.length !== 1) deny();
}

// 80 ms mono PCM16LE at 8 kHz. Exact locally generated tones only.
// No microphone, arbitrary transcript input or speech recognition.
const bytes = 1280;
function tone(hz: number, level = 1024) {
  const chunk = new ArrayBuffer(bytes),
    data = new DataView(chunk);
  for (let i = 0; i < bytes / 2; i++)
    data.setInt16(
      i * 2,
      Math.round(level * Math.sin((2 * Math.PI * hz * i) / 8000)),
      true,
    );
  return chunk;
}
const samples = {
  en: { hz: 300, locale: "en", draft: "How does a rainbow form?" },
  "hi-Latn": { hz: 400, locale: "hi-Latn", draft: "Rainbow kaise banta hai?" },
  hi: { hz: 500, locale: "hi", draft: "इंद्रधनुष कैसे बनता है?" },
  monday: { hz: 350, locale: "en", draft: "I prefer Monday." },
  tuesday: {
    hz: 450,
    locale: "hi-Latn",
    draft: "Correction, Tuesday better hai.",
  },
} as const;
type Sample = keyof typeof samples;
type Locale = (typeof samples)[Sample]["locale"];
export function syntheticUtterance(sample: Sample, weak = false) {
  offlineOnly();
  if (typeof sample !== "string" || !Object.hasOwn(samples, sample)) deny();
  return [tone(samples[sample].hz), tone(600), tone(700, weak ? 64 : 1024)];
}
// Output is synthetic too. Only the trusted test renderer gets the random
// cue ID. It can report a whole 80 ms cue, never arbitrary transcript text.
const playback = z.strictObject({
  itemId: z.uuid(),
  epoch: z.int().min(0).max(2),
  sequence: z.int().min(0).max(1),
  cueId: z.uuid(),
  playedMs: z.literal(80),
});
type Ticket = Readonly<Omit<z.infer<typeof playback>, "playedMs">>;
type Heard = Omit<Ticket, "cueId"> & { readonly sentence: string };
type Item = {
  id: string;
  abort: AbortController;
  frames: number;
  sample?: Sample;
  weak?: boolean;
  phase: "capture" | "checking" | "ready" | "playing" | "done";
  generated: readonly string[];
  queued: { ticket: Ticket; expires: number }[];
  heard: number;
  acknowledging: boolean;
};
type Draft = (
  | { kind: "review"; locale: Locale; draft: string; confidence: "high" }
  | { kind: "repeat"; confidence: "low" }
) & { source: { origin: "synthetic"; itemId: string; epoch: number } };

// Reject the caller immediately even when a transport ignores cancellation.
// A late success or rejection remains observed but cannot publish.
async function abortable(signal: AbortSignal, work: () => Promise<void>) {
  if (signal.aborted) deny();
  let cancel!: () => void;
  const interrupted = new Promise<never>((_, reject) => {
    cancel = () => reject(Error("Offline voice unavailable"));
  });
  signal.addEventListener("abort", cancel, { once: true });
  try {
    await Promise.race([interrupted, work()]);
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

// One foreground broker, one short-lived approval-free review session, one live
// item. No distributed session registry or durable media/transcript storage.
export function voiceLab(
  current: () => unknown,
  target: unknown,
  sink: (cue: ArrayBuffer, signal: AbortSignal, ticket: Ticket) => void,
  transport: (signal: AbortSignal) => Promise<void> = () => Promise.resolve(),
) {
  offlineOnly();
  function identity() {
    try {
      return checked(actor, current());
    } catch {
      return deny();
    }
  }
  const owner = identity(),
    s = checked(scope, target);
  const review = Object.freeze({
    ...s,
    challenge: randomUUID(),
    purpose: "draft-review" as const,
  });
  let state: "new" | "opening" | "live" | "lost" | "closed" = "new";
  let item: Item | undefined,
    link = "",
    turns = 0,
    mediaFrames = 0,
    contextReads = 0,
    reconnects = 0;
  const created = performance.now(),
    lifetime = new AbortController();
  const heard: Heard[] = [];
  let deadline = created + 30000,
    timer: ReturnType<typeof setTimeout> | undefined;
  function clear() {
    const old = item;
    item = undefined;
    old?.abort.abort();
  }
  function stop() {
    state = "closed";
    link = "";
    heard.length = 0;
    clearTimeout(timer);
    lifetime.abort();
    clear();
  }
  function local() {
    try {
      offlineOnly();
      if (
        state !== "closed" &&
        performance.now() < deadline &&
        isDeepStrictEqual(owner, identity())
      )
        return;
    } catch {
      /* fail closed on an unavailable fixture identity */
    }
    stop();
    return deny();
  }
  function active(key: string) {
    local();
    if (state !== "live" || key !== link) deny();
  }
  function selected(key: string, id: string) {
    active(key);
    if (!id || item?.id !== id) deny();
    return item;
  }
  function accountFrame() {
    // Accelerated input cannot spend more media time than consented wall time.
    if (++mediaFrames * 80 > s.seconds * 1000) {
      stop();
      deny();
    }
  }
  async function open() {
    state = "opening";
    try {
      await abortable(lifetime.signal, () => authority(owner, s));
      local();
      link = randomUUID();
      state = "live";
      return link;
    } catch {
      stop();
      return deny();
    }
  }
  async function start(input: unknown) {
    local();
    if (
      state !== "new" ||
      !isDeepStrictEqual(checked(consent, input), { ...review, consent: true })
    )
      deny();
    deadline = performance.now() + s.seconds * 1000;
    timer = setTimeout(stop, s.seconds * 1000);
    timer.unref?.();
    return open();
  }
  function disconnect(key: string) {
    active(key);
    state = "lost";
    heard.length = 0;
    clear();
  }
  async function reconnect(key: string, resume: unknown) {
    local();
    if (state !== "lost" || key !== link || resume !== true || ++reconnects > 2)
      deny();
    return open();
  }
  function begin(key: string, seq: number) {
    active(key);
    if (seq !== turns) deny();
    if (turns >= 8) {
      stop();
      deny();
    }
    turns++;
    clear(); // barge-in aborts even an in-flight cue before any await
    active(key);
    item = {
      id: randomUUID(),
      frames: 0,
      generated: [],
      queued: [],
      heard: 0,
      acknowledging: false,
      phase: "capture",
      abort: new AbortController(),
    };
    return item.id;
  }
  function interrupt(key: string, id: string) {
    selected(key, id);
    clear();
  }
  function push(key: string, id: string, seq: number, chunk: unknown) {
    // Read intrinsic byte length without trusting an own byteLength getter.
    // No copy, no shared memory, no unbounded wipe of a malformed object.
    let part: Uint8Array | undefined;
    if (types.isArrayBuffer(chunk)) {
      try {
        const view = new Uint8Array(chunk);
        if (view.byteLength === bytes) part = view;
      } catch {
        /* detached buffers are invalid */
      }
    }
    try {
      const i = selected(key, id);
      if (i.phase !== "capture") deny();
      if (
        part &&
        seq === i.frames &&
        seq < 3 &&
        Object.getPrototypeOf(chunk) === ArrayBuffer.prototype &&
        Reflect.get(ArrayBuffer.prototype, "resizable", chunk) !== true &&
        Reflect.ownKeys(chunk as object).length === 0
      ) {
        const same = (hz: number, level?: number) =>
          Buffer.compare(part, new Uint8Array(tone(hz, level))) === 0;
        if (seq === 0)
          i.sample = (Object.keys(samples) as Sample[]).find((l) =>
            same(samples[l].hz),
          );
        if (seq === 2) i.weak = same(700, 64);
        if (
          i.sample &&
          (seq === 0 ||
            (seq === 1 && same(600)) ||
            (seq === 2 && (i.weak || same(700))))
        ) {
          accountFrame();
          i.frames++;
          return;
        }
      }
      clear();
      return deny();
    } finally {
      part?.fill(0);
    }
  }
  // Neither transport delay nor PG read holds an output queue. Revalidate the
  // same item after each await. Old completions cannot cancel a newer speaker.
  async function release(key: string, i: Item) {
    const signal = i.abort.signal;
    try {
      await abortable(signal, () => transport(signal));
      selected(key, i.id);
      await abortable(signal, () => authority(owner, s));
      selected(key, i.id);
    } catch {
      if (item === i) stop();
      return deny();
    }
  }
  async function finish(key: string, id: string): Promise<Draft> {
    const i = selected(key, id);
    if (i.phase !== "capture") deny();
    if (i.frames !== 3 || !i.sample) {
      clear();
      return deny();
    }
    i.phase = "checking";
    await release(key, i);
    selected(key, id);
    const source = {
      origin: "synthetic" as const,
      itemId: id,
      epoch: reconnects,
    };
    if (i.weak) {
      i.phase = "done";
      return { kind: "repeat", confidence: "low", source };
    }
    i.generated = ["A draft is ready.", "You can review it here."];
    i.phase = "ready";
    return {
      kind: "review",
      confidence: "high",
      locale: samples[i.sample].locale,
      draft: samples[i.sample].draft,
      source,
    };
  }
  async function play(key: string, id: string, seq: number) {
    const i = selected(key, id);
    if (i.phase !== "ready" || seq !== i.queued.length) deny();
    i.phase = "playing";
    await release(key, i);
    selected(key, id);
    accountFrame();
    const cue = tone(seq === 0 ? 800 : 900);
    try {
      const ticket = Object.freeze({
        itemId: id,
        epoch: reconnects,
        sequence: seq,
        cueId: randomUUID(),
      });
      sink(cue, i.abort.signal, ticket);
      selected(key, id);
      i.queued.push({ ticket, expires: performance.now() + 5000 });
      i.phase = i.queued.length === i.generated.length ? "done" : "ready";
    } catch {
      if (item === i) stop();
      return deny();
    } finally {
      new Uint8Array(cue).fill(0);
    }
  }
  async function acknowledge(key: string, input: unknown) {
    const receipt = checked(playback, input);
    const i = selected(key, receipt.itemId);
    const slot = i.queued[i.heard],
      sentence = i.generated[i.heard];
    if (
      !slot ||
      !sentence ||
      i.acknowledging ||
      performance.now() >= slot.expires ||
      !isDeepStrictEqual(receipt, { ...slot.ticket, playedMs: 80 })
    )
      deny();
    i.acknowledging = true;
    try {
      await release(key, i);
      selected(key, i.id);
      if (performance.now() >= slot.expires) deny();
      heard.push(
        Object.freeze({
          itemId: i.id,
          epoch: slot.ticket.epoch,
          sequence: slot.ticket.sequence,
          sentence,
        }),
      );
      i.heard++;
    } finally {
      i.acknowledging = false;
    }
  }
  // Simulated next-turn input. Never expose unheard text, pending cue IDs,
  // user drafts or audio. Only the acknowledged prefix survives barge-in.
  async function simulatedContext(key: string) {
    active(key);
    if (contextReads >= 16) deny();
    contextReads++;
    try {
      await abortable(lifetime.signal, () => authority(owner, s));
      active(key);
      return Object.freeze(heard.slice());
    } catch {
      if (key === link && state === "live") stop();
      return deny();
    }
  }
  return {
    review,
    start,
    begin,
    push,
    finish,
    play,
    acknowledge,
    simulatedContext,
    interrupt,
    disconnect,
    reconnect,
    stop,
  };
}
