import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { AssistantTask } from "../../../generated/prisma";
import { db } from "@/server/db";
import { ensurePrimary, lockOwner, type Tx } from "@/server/bots/rooms";
import { procedureParts } from "@/lib/memory-contract";
import { nextLocalRun } from "@/lib/routine";
import { zone } from "@/lib/goal";
import type { ReportSpec, RoutineView } from "@/lib/report-routine";
import { accountKey } from "./binding";
import { visibleSince } from "@/server/privacy/access";
import { summaryReminderPrefix } from "./quiet-hours";

const minute = 60_000,
  day = 1440 * minute,
  hour = 60 * minute;
const id = z.string().min(1).max(160);
const specSchema = z
  .strictObject({
    skill: z.enum(["upcoming", "reply"]),
    trigger: z.enum(["daily", "after_reply"]),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    zone: zone.refine(
      (s) => s === "UTC" || /^[A-Za-z_]+(?:\/[\w+-]+)+$/.test(s),
    ),
    destination: z.enum(["activity", "chat"]),
    watchId: id.optional(),
  })
  .refine(
    (s) =>
      s.skill === "upcoming"
        ? !s.watchId && s.trigger === "daily"
        : !!s.watchId && (s.trigger === "daily" || s.time === "09:00"),
    "Choose a source and matching trigger.",
  );
const target = { id, version: z.number().int().nonnegative() };
const hex = z.string().regex(/^[0-9a-f]{64}$/);
export const routineAction = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("preview"),
    spec: specSchema,
    target: z.strictObject(target).optional(),
  }),
  z.strictObject({ action: z.literal("enable"), ...target, proof: hex }),
  z.strictObject({
    action: z.enum(["pause", "resume", "cancel", "stop_run"]),
    ...target,
  }),
]);

// No user-authored string, memory, model or connector response is executable.
// These two methods share the procedure vocabulary of Settings.
const skills = {
  upcoming: {
    name: "Upcoming reminders",
    version: 1,
    method:
      "My active reminders | Count the next 24 hours | Check owner, time and change since the last check",
  },
  reply: {
    name: "Unread reply follow-up",
    version: 1,
    method:
      "One active Gmail reply watch | Offer a follow-up after 30 minutes | Require a new unread watch notice less than 24 hours old",
  },
} as const;
const bindingSchema = z.strictObject({
  bot: z.string(),
  revision: z.number().int(),
  member: z.string(),
  source: hex,
  watchVersion: z.number().int().nullable(),
  label: z.string().max(260),
});
const tested = z.strictObject({
  spec: specSchema,
  skillVersion: z.number().int(),
  revision: z.number().int().positive(),
  binding: bindingSchema,
  chat: z.string().uuid().nullable(),
  expires: z.number().int(),
  testedAt: z.number().int(),
  until: z.number().int(),
  first: z.number().int().nullable(),
  text: z.string().max(2200),
  proof: hex,
});
const stateSchema = z.strictObject({
  test: tested,
  since: z.number().int().nullable(),
  slot: z.number().int().nullable(),
  baseline: hex.nullable(),
  priorAttempts: z.number().int().nonnegative(),
  last: z.number().int().nullable(),
  remaining: z.number().int().min(0).max(30),
  status: z.string(),
  history: z.array(z.string()).max(12),
  revisions: z
    .array(
      z.strictObject({
        revision: z.number().int(),
        skill: z.string(),
        method: z.number().int(),
        spec: specSchema,
        binding: hex,
        proof: hex,
        testedAt: z.number().int(),
      }),
    )
    .max(16),
});
type State = z.infer<typeof stateSchema>;
type Test = State["test"];
type Owner = { userId: string; workspace: string | null };
type Source = { binding: Test["binding"]; watch?: AssistantTask };
const hash = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
function proof(o: Owner, taskId: string, t: Test) {
  // Schema parsing restores field order after JSONB normalization.
  const fields = { ...tested.parse(t), proof: undefined };
  return hash([
    "hedwigs-report-v1",
    o.userId,
    o.workspace,
    taskId,
    fields,
    skills[t.spec.skill],
  ]);
}
function next(s: ReportSpec, after: number) {
  if (s.trigger !== "daily") return null;
  const h = Number(s.time.slice(0, 2)),
    m = Number(s.time.slice(3));
  return +nextLocalRun("daily", h, m, s.zone, new Date(after));
}
const stamp = (value: number) => new Date(value).toISOString();
const stale = "This routine or its source changed. Refresh and test again.";
function record(s: State, status: string) {
  s.status = status;
  s.history = [
    stamp(Date.now()).slice(0, 16).replace("T", " ") +
      " UTC · v" +
      s.test.revision +
      " · " +
      status,
    ...s.history,
  ].slice(0, 12);
}
function view(task: AssistantTask, s: State): RoutineView {
  const t = s.test;
  return {
    spec: t.spec,
    revision: t.revision,
    status:
      task.state === "running"
        ? "Checking the scheduled report…"
        : task.state === "canceled"
          ? task.result === "Expired"
            ? "Expired."
            : "Canceled."
          : task.paused
            ? "Paused."
            : s.status,
    history: s.history,
    ...(task.state === "waiting_for_approval" && {
      preview: { text: t.text, proof: t.proof, until: stamp(t.until) },
    }),
  };
}
export function routineView(task: AssistantTask) {
  if (task.kind !== "routine") return;
  const parsed = stateSchema.safeParse(task.scope);
  if (parsed.success) return view(task, parsed.data);
}
async function source(
  tx: Tx,
  o: Owner,
  s: ReportSpec,
  prior?: Test,
  allowResult = false,
): Promise<Source | null> {
  const { userId: u, workspace: w } = o;
  let member = "personal";
  if (w) {
    const [m] = await tx.$queryRaw<
      { token: string }[]
    >`SELECT access_key::text token FROM memberships WHERE user_id=${u} AND org_id=${w} FOR SHARE`;
    if (!m) return null;
    member = m.token;
  }
  const [p] = await tx.$queryRaw<
    { id: string; revision: number }[]
  >`SELECT id,revision FROM bot_profiles
 WHERE owner_id=${u} AND scope=${w ?? ""} AND role='primary' AND enabled AND id=hedwigs_primary(${u},${w ?? ""})
 AND privacy_open(${u}) FOR SHARE`;
  if (!p) return null;
  const binding = {
    bot: p.id,
    revision: p.revision,
    member,
    source: hash(["reminders", u, w]),
    watchVersion: null as number | null,
    label:
      "Your Hedwigs reminders in this space, excluding private Bots and linked chats",
  };
  let watch: AssistantTask | undefined;
  if (s.skill === "reply") {
    const [a] = await tx.$queryRaw<
      { key: string }[]
    >`SELECT gmail_watch_key(a) key FROM corsair_accounts a
    JOIN corsair_integrations i ON i.id=a.integration_id AND i.name='gmail'
    WHERE a.tenant_id=${u} AND (SELECT count(*) FROM corsair_accounts a2
    JOIN corsair_integrations i2 ON i2.id=a2.integration_id WHERE i2.name='gmail' AND a2.tenant_id=${u})=1 FOR SHARE OF a,i`;
    if (!a) return null;
    // A completing reply may advance exactly one version. Pauses, source edits
    // and reconnects invalidate this grant instead of silently migrating it.
    const [live] = await tx.$queryRaw<
      { id: string }[]
    >`SELECT t.id FROM assistant_tasks t
    WHERE t.id=${s.watchId} AND t.kind='reply' AND t.user_id=${u} AND t.workspace IS NOT DISTINCT FROM ${w}::text
    AND privacy_valid(t.user_id,t.workspace,t."createdAt") AND NOT t.paused
    AND t."expiresAt">${new Date()} AND t.scope->>'account'=${a.key}
    AND t.scope->>'threadId' ~ '^[a-zA-Z0-9_-]{1,160}$'
    AND (t.conversation_id IS NULL OR EXISTS (SELECT FROM chat_conversations c WHERE c.id=t.conversation_id
      AND c.user_id=${u} AND c.workspace IS NOT DISTINCT FROM ${w}::text AND c.id !~ '^(bot|tg|wa)-' AND c.title NOT LIKE 'channel:%'
      AND privacy_valid(c.user_id,c.workspace,c.created_at) FOR SHARE OF c))
    FOR SHARE OF t`;
    if (!live) return null;
    watch = await tx.assistantTask.findUniqueOrThrow({
      where: { id: live.id },
    });
    const completed = allowResult && watch.state === "completed";
    if (!completed && watch.state !== "waiting_for_event") return null;
    const { threadId, sender, activeSince, account } = watch.scope as Record<
      string,
      string
    >;
    binding.source = hash([
      watch.id,
      threadId,
      sender,
      activeSince,
      account,
      watch.conversationId,
      watch.expiresAt,
    ]);
    binding.watchVersion = watch.version - Number(completed);
    binding.label =
      "Gmail watch https://mail.google.com/mail/u/0/#inbox/" + threadId;
  }
  const parsed = bindingSchema.parse(binding);
  if (prior && hash(parsed) !== hash(prior.binding)) return null;
  return { binding: parsed, watch };
}

// Use the same pure finding selector for a fictional dry run and for signed-in
// local evidence. There is no network, model, action or dispatch dependency.
type Observation =
  | { type: "upcoming"; items: string[]; more: boolean }
  | {
      type: "reply";
      receipt: string;
      thread: string;
      age: number;
      seen: boolean;
    };
function finding(obs: Observation) {
  if (obs.type === "upcoming") {
    if (!obs.items.length) return null;
    const n = obs.items.length;
    return {
      fingerprint: hash(obs.items),
      message:
        (obs.more ? "At least " : "") +
        n +
        " upcoming reminder" +
        (n === 1 ? "" : "s") +
        " in the next 24 hours. The list changed. Review in Automations.",
    };
  }
  if (obs.seen || obs.age < 30 * minute || obs.age >= day) return null;
  return {
    fingerprint: hash(obs.receipt),
    message:
      "Your watched reply notice is still unread after 30 minutes. Would you like help drafting a response? https://mail.google.com/mail/u/0/#inbox/" +
      encodeURIComponent(obs.thread),
  };
}
function simulate(t: Test) {
  const s = t.spec,
    k = skills[s.skill],
    procedure = procedureParts(k.method)!;
  const sample = finding(
    s.skill === "upcoming"
      ? { type: "upcoming", items: ["one", "two"], more: false }
      : {
          type: "reply",
          thread: "fictional-example",
          receipt: "fictional",
          age: 31 * minute,
          seen: false,
        },
  )!;
  return [
    "Simulation only · fictional data. No work has been enabled.",
    "Hedwigs · " + k.name + " v" + k.version + " · revision " + t.revision,
    t.binding.label +
      ". " +
      procedure.steps +
      ". " +
      procedure.verification +
      ".",
    s.trigger === "daily"
      ? "Daily at " +
        s.time +
        " (" +
        s.zone +
        "). Next slot " +
        stamp(t.first!) +
        ". Skip missing times. Run once if the clock repeats."
      : "After a new reply, once the notice is 30 minutes old (" +
        s.zone +
        ").",
    ...(s.skill === "reply" && s.trigger === "daily"
      ? [
          "To skip empty daily checks, you can edit this watch report and test the after-reply option.",
        ]
      : []),
    (s.destination === "chat"
      ? "A new private Hedwigs chat and Activity."
      : "Only your Activity.") + " No linked delivery or external actions.",
    "Silent if empty, unchanged, muted or in quiet hours. Stop if access changes. Skip delays over one hour. Up to 30 reports per routine and 3 per space in 24 hours, ending " +
      stamp(t.expires) +
      (s.skill === "reply" ? " or after one qualifying reply." : "."),
    "Sample result · " +
      sample.message.replace(/https:\/\/.+$/, "[example thread]"),
  ].join("\n");
}
function verify(o: Owner, row: AssistantTask, s: State) {
  const t = s.test;
  return (
    t.proof === proof(o, row.id, t) &&
    row.timeZone === t.spec.zone &&
    +row.expiresAt === t.expires &&
    row.budget === 60 &&
    t.skillVersion === skills[t.spec.skill].version &&
    t.text === simulate(t) &&
    row.conversationId === (s.since === null ? null : t.chat)
  );
}
function values(row: AssistantTask, s: State) {
  return { id: row.id, version: row.version, routine: view(row, s) };
}
async function destination(tx: Tx, o: Owner, t: Test) {
  if (!t.chat) return true;
  const [row] = await tx.$queryRaw<
    unknown[]
  >`SELECT id FROM chat_conversations WHERE id=${t.chat}
 AND user_id=${o.userId} AND workspace IS NOT DISTINCT FROM ${o.workspace}::text AND title NOT LIKE 'channel:%'
 AND privacy_valid(user_id,workspace,created_at) FOR SHARE`;
  return !!row;
}

function date(value: number | null) {
  return value === null ? null : new Date(value);
}
function terminal(s: State, attempts: number) {
  return (
    s.remaining <= 0 ||
    attempts >= 60 ||
    s.slot === null ||
    s.slot >= s.test.expires
  );
}
async function connected(task: AssistantTask) {
  const t = stateSchema.parse(task.scope).test;
  return (
    t.spec.skill !== "reply" ||
    !!(await accountKey(task.userId, "gmail").catch(() => null))
  );
}
export async function configureRoutine(
  o: Owner,
  input: z.infer<typeof routineAction>,
) {
  const target = input.action === "preview" ? input.target : input;
  const { userId: u, workspace: w } = o;
  if (target && (input.action === "resume" || input.action === "enable")) {
    const check = await db.assistantTask.findFirst({
      where: { ...o, id: target.id, version: target.version, kind: "routine" },
    });
    if (!check || !(await connected(check))) throw Error(stale);
  }
  return db.$transaction(async (tx) => {
    if (input.action === "preview") await ensurePrimary(tx, o);
    else await lockOwner(tx, o);
    const now = Date.now();
    const row = target
      ? await tx.assistantTask.findFirst({
          where: {
            ...o,
            id: target.id,
            version: target.version,
            kind: "routine",
            expiresAt: { gt: new Date(now) },
          },
        })
      : null;
    if (target && !row) throw Error(stale);
    if (row) {
      const [visible] = await tx.$queryRaw<
        unknown[]
      >`SELECT 1 WHERE privacy_valid(${u},${w},${row.createdAt})`;
      if (!visible) throw Error(stale);
    }
    const prior = row ? stateSchema.parse(row.scope) : null;
    if (input.action === "preview") {
      if (
        row &&
        !(
          row.state === "waiting_for_approval" ||
          (row.state === "waiting_for_event" && row.paused)
        )
      )
        throw Error(stale);
      if ((prior?.revisions.length ?? 0) >= 16)
        throw Error("Revision limit reached. Start a new routine.");
      const spec = input.spec;
      const live = await source(tx, o, spec);
      if (!live) throw Error(stale);
      const open = await tx.assistantTask.findMany({
        where: {
          ...o,
          ...(await visibleSince(u, w, tx)),
          kind: "routine",
          state: {
            in: ["waiting_for_event", "running", "waiting_for_approval"],
          },
          expiresAt: { gt: new Date(now) },
        },
        take: 17,
      });
      if (!row && open.length >= 16)
        throw Error("Close an existing routine first.");
      for (const existing of open) {
        if (existing.id === row?.id) continue;
        const old = stateSchema.parse(existing.scope);
        if (
          hash(old.test.spec) === hash(spec) ||
          (spec.watchId && spec.watchId === old.test.spec.watchId)
        ) {
          if (
            !row &&
            existing.state === "waiting_for_approval" &&
            old.test.until > now &&
            hash(old.test.spec) === hash(spec) &&
            hash(old.test.binding) === hash(live.binding) &&
            verify(o, existing, old)
          )
            return values(existing, old);
          throw Error("This report already exists. Open it in Automations.");
        }
      }
      const expires = Math.min(
        now + 30 * day,
        live.watch?.expiresAt.getTime() ?? Infinity,
        row?.expiresAt.getTime() ?? Infinity,
      );
      const first = next(spec, now);
      if ((first ?? now + 30 * minute) >= expires)
        throw Error("The source will expire before this check.");
      const taskId = row?.id ?? randomUUID();
      const t: Test = {
        spec,
        skillVersion: skills[spec.skill].version,
        revision: (prior?.test.revision ?? 0) + 1,
        binding: live.binding,
        chat: spec.destination === "chat" ? randomUUID() : null,
        expires,
        testedAt: now,
        until: Math.min(now + 15 * minute, first ?? Infinity, expires),
        first,
        text: "",
        proof: "0".repeat(64),
      };
      t.text = simulate(t);
      t.proof = proof(o, taskId, t);
      const s: State = {
        test: t,
        since: null,
        slot: null,
        last: null,
        priorAttempts: row?.attempts ?? 0,
        baseline: null,
        remaining: prior?.remaining ?? 30,
        status: "",
        history: prior?.history ?? [],
        revisions: [
          ...(prior?.revisions ?? []),
          {
            spec,
            revision: t.revision,
            skill: spec.skill,
            method: t.skillVersion,
            binding: hash(t.binding),
            proof: t.proof,
            testedAt: now,
          },
        ],
      };
      record(s, "Tested with sample data. Not enabled.");
      const data = {
        kind: "routine",
        goal: skills[spec.skill].name,
        timeZone: spec.zone,
        conversationId: null,
        state: "waiting_for_approval" as const,
        paused: false,
        scope: s,
        budget: 60,
        result: null,
        leaseUntil: null,
        wakeAt: null,
        expiresAt: new Date(expires),
      };
      const saved = row
        ? await tx.assistantTask.update({
            where: { id: row.id, version: row.version },
            data: { ...data, version: { increment: 1 } },
          })
        : await tx.assistantTask.create({
            data: { ...o, ...data, id: taskId },
          });
      return values(saved, s);
    }
    if (
      !row ||
      !prior ||
      !["waiting_for_event", "waiting_for_approval", "running"].includes(
        row.state,
      )
    )
      throw Error(stale);
    const s = prior,
      t = s.test;
    const action = input.action;
    let chat = row.conversationId;
    let state: AssistantTask["state"] = "waiting_for_event";
    if (action === "enable" || action === "resume") {
      const enable = action === "enable";
      if (
        !verify(o, row, s) ||
        s.remaining === 0 ||
        row.attempts >= row.budget ||
        (enable
          ? row.state !== "waiting_for_approval" ||
            s.since !== null ||
            t.until <= now ||
            input.proof !== t.proof
          : row.state !== "waiting_for_event" ||
            !row.paused ||
            s.since === null)
      )
        throw Error(stale);
      if (!(await source(tx, o, t.spec, t))) throw Error(stale);
      s.slot = next(t.spec, now);
      if (
        (enable && s.slot !== t.first) ||
        (s.slot !== null && s.slot >= t.expires)
      )
        throw Error(stale);
      if (enable && t.chat) {
        chat = t.chat;
        await tx.chatConversation.create({
          data: {
            ...o,
            id: chat,
            title: "Hedwigs · " + skills[t.spec.skill].name,
          },
        });
      } else if (!enable && !(await destination(tx, o, t))) throw Error(stale);
      s.since = now;
      s.priorAttempts = row.attempts;
      record(
        s,
        (enable ? "Enabled" : "Resumed") +
          (s.slot ? " · next " + stamp(s.slot) : " · waiting for a new reply."),
      );
    } else {
      if (action === "cancel") {
        state = "canceled";
        s.slot = null;
        record(s, "Canceled.");
      } else if (
        action === "pause" &&
        !row.paused &&
        row.state !== "waiting_for_approval"
      ) {
        s.slot = null;
        record(s, "Paused. Missed slots will not be replayed.");
      } else if (
        action === "stop_run" &&
        row.state === "running" &&
        !row.paused &&
        s.slot !== null
      ) {
        s.last = s.slot;
        s.slot = next(t.spec, Math.max(now, s.last));
        s.priorAttempts = row.attempts;
        if (terminal(s, row.attempts)) {
          state = "completed";
          s.slot = null;
        }
        record(
          s,
          "Stopped this run. " +
            (s.slot ? "Next check " + stamp(s.slot) : "No further checks."),
        );
      } else throw Error(stale);
    }
    const saved = await tx.assistantTask.update({
      where: { id: row.id, version: row.version, state: row.state },
      data: {
        state,
        paused: action === "pause",
        version: { increment: 1 },
        scope: s,
        leaseUntil: null,
        wakeAt: date(s.slot),
        conversationId: chat,
        result: null,
      },
    });
    if (row.state === "running")
      await tx.assistantRun.updateMany({
        where: { taskId: row.id, endedAt: null },
        data: {
          endedAt: new Date(now),
          state: "canceled",
          session: {
            scheduled: row.wakeAt?.toISOString() ?? null,
            revision: t.revision,
            reason: action,
          },
        },
      });
    return values(saved, s);
  });
}

// Called only inside the original verified reply transaction, after insertion
// of its unique event. No extra subscription, transport, credential or reader.
export async function signalReport(
  tx: Tx,
  watch: AssistantTask,
  receivedAt: Date,
  noticeAt: Date,
) {
  const due = +noticeAt + 30 * minute;
  await tx.$executeRaw`UPDATE assistant_tasks q SET "wakeAt"=${new Date(due)},
    scope=jsonb_set(q.scope,'{slot}',to_jsonb(${due}::bigint)),version=q.version+1,
    "updatedAt"=clock_timestamp()
   WHERE q.kind='routine' AND q.user_id=${watch.userId} AND q.workspace IS NOT DISTINCT FROM ${watch.workspace}::text
    AND q.state='waiting_for_event' AND NOT q.paused AND q."wakeAt" IS NULL
    AND q."expiresAt">${noticeAt} AND q.scope#>>'{test,spec,trigger}'='after_reply'
    AND q.scope#>>'{test,spec,watchId}'=${watch.id}
    AND (q.scope->>'since')::bigint < ${+receivedAt} AND q.scope#>>'{test,binding,watchVersion}'=${String(watch.version)}`;
}

async function evidence(tx: Tx, o: Owner, s: State, live: Source, now: number) {
  const slot = s.slot!;
  if (!live.watch) {
    // A bounded, verified count. Never read reminder labels, chat or memory.
    const rows = await tx.$queryRaw<
      { id: string; version: number; due: Date }[]
    >`SELECT id,version,"wakeAt" due FROM assistant_tasks r
    WHERE user_id=${o.userId} AND workspace IS NOT DISTINCT FROM ${o.workspace}::text
    AND kind='reminder' AND state='waiting_for_event' AND NOT paused AND id NOT LIKE ${summaryReminderPrefix + "%"}
    AND (r.conversation_id IS NULL OR EXISTS (SELECT FROM chat_conversations c WHERE c.id=r.conversation_id
      AND c.user_id=r.user_id AND c.workspace IS NOT DISTINCT FROM r.workspace
      AND c.id !~ '^(bot|tg|wa)-' AND c.title NOT LIKE 'channel:%'
      AND privacy_valid(c.user_id,c.workspace,c.created_at) FOR SHARE OF c))
    AND "wakeAt">${new Date(now)} AND "wakeAt"<=${new Date(now + day)} AND "expiresAt">"wakeAt"
    AND privacy_valid(user_id,workspace,"createdAt") ORDER BY "wakeAt",id LIMIT 21 FOR SHARE`;
    return finding({
      type: "upcoming",
      items: rows.map((r) => hash([r.id, r.version, r.due])),
      more: rows.length > 20,
    });
  }
  if (live.watch.state !== "completed") return null;
  const w = live.watch.scope as { threadId: string; reportReceived?: number };
  const received = w.reportReceived;
  if (
    !received ||
    received <= s.since! ||
    received > slot ||
    now - received >= day
  )
    return null;
  const [e] = await tx.$queryRaw<
    { id: string; seen: boolean; at: Date }[]
  >`SELECT id,seen,"createdAt" at FROM assistant_events
 WHERE "taskId"=${live.watch.id} AND key LIKE 'gmail:%' AND "createdAt">${new Date(s.since!)}
 AND "createdAt"<=${new Date(slot)} ORDER BY "createdAt" LIMIT 1 FOR SHARE`;
  if (!e || +e.at < received || slot - +e.at < 30 * minute) return null;
  return finding({
    type: "reply",
    receipt: e.id,
    seen: e.seen,
    age: now - +e.at,
    thread: w.threadId,
  });
}

async function suppression(tx: Tx, o: Owner, now: number, slot: number) {
  const [prefs] = await tx.$queryRaw<{ silent: boolean }[]>`SELECT NOT notify OR
   hedwigs_quiet_at(${new Date(now)}::timestamptz,quiet_zone,quiet_start,quiet_end) IS TRUE OR
   hedwigs_quiet_at(${new Date(slot)}::timestamptz,quiet_zone,quiet_start,quiet_end) IS TRUE AS silent
   FROM user_preferences WHERE user_id=${o.userId} FOR SHARE`;
  if (prefs?.silent) return "Muted or in quiet hours.";
  const [row] = await tx.$queryRaw<
    { n: number }[]
  >`SELECT count(*)::int n FROM (
   SELECT e.id FROM assistant_tasks t JOIN assistant_events e ON e."taskId"=t.id WHERE t.user_id=${o.userId}
    AND t.workspace IS NOT DISTINCT FROM ${o.workspace}::text AND t.kind='routine'
    AND privacy_valid(t.user_id,t.workspace,t."createdAt")
    AND e.key LIKE 'report:%' AND e."createdAt">${new Date(now - day)} LIMIT 3) recent`;
  return row!.n >= 3 ? "Daily notification limit reached." : null;
}

export async function publishReport(task: AssistantTask) {
  const o = { userId: task.userId, workspace: task.workspace };
  const allowed = await connected(task);
  return db.$transaction(async (tx) => {
    await lockOwner(tx, { userId: o.userId, workspace: null });
    const now = Date.now();
    const s = stateSchema.parse(task.scope);
    const t = s.test,
      slot = s.slot,
      attempt = task.attempts;
    const authorized =
      allowed &&
      s.remaining > 0 &&
      verify(o, task, s) &&
      s.since !== null &&
      slot !== null &&
      slot > s.since &&
      slot <= now &&
      slot === task.wakeAt?.getTime() &&
      (!s.last || s.last < slot) &&
      attempt <= task.budget &&
      attempt - s.priorAttempts <= 3;
    const live = authorized ? await source(tx, o, t.spec, t, true) : null;
    const [ok] = await tx.$queryRaw<
      unknown[]
    >`SELECT 1 FROM assistant_tasks WHERE id=${task.id} AND user_id=${o.userId}
     AND "leaseUntil">${new Date(now)} AND NOT paused AND state='running' AND version=${task.version}
     AND "expiresAt">${new Date(now)} AND scope=${JSON.stringify(task.scope)}::jsonb FOR UPDATE`;
    if (!ok) return "superseded";
    const [visible] = await tx.$queryRaw<
      unknown[]
    >`SELECT 1 WHERE privacy_valid(${o.userId},${o.workspace},${task.createdAt})`;
    const valid = live && visible && (await destination(tx, o, t));
    let reason = "source_changed",
      status = "Access or source changed. Test a new routine.";
    let message: string | null = null,
      fingerprint: string | null = null;
    if (slot !== null && live && valid) {
      if (now - slot > hour) {
        reason = "missed";
        status = "Missed the one-hour window. No catch-up sent.";
      } else {
        const result = await evidence(tx, o, s, live, now);
        fingerprint = result?.fingerprint ?? null;
        if (!result) {
          reason = "empty";
          status = "No eligible change.";
        } else if (s.baseline === fingerprint) {
          reason = "unchanged";
          status = "No change since the previous check.";
        } else {
          const suppressed = await suppression(tx, o, now, slot);
          if (suppressed) {
            reason = "suppressed";
            status = suppressed;
          } else {
            s.remaining--;
            message = result.message;
            reason = "reported";
            status =
              "Reported in " +
              (t.chat ? "your private chat and Activity." : "Activity.");
          }
        }
        s.baseline = fingerprint;
      }
    } else if (attempt > task.budget || attempt - s.priorAttempts > 3) {
      reason = "budget";
      status = "Check limit reached. No report sent.";
    }
    s.priorAttempts = attempt;
    s.last = slot;
    s.slot = valid ? next(t.spec, now) : null;
    // A one-shot watch is never extended by a follow-up. A scheduled
    // report may wait until tomorrow when the notice is not old enough yet.
    const finished =
      terminal(s, attempt) ||
      (live?.watch?.state === "completed" &&
        (fingerprint !== null ||
          !live.watch.scope ||
          now -
            Number(
              (live.watch.scope as Record<string, unknown>).reportReceived ?? 0,
            ) >=
            day));
    if (finished) s.slot = null;
    const state = !valid
      ? "failed"
      : finished
        ? "completed"
        : "waiting_for_event";
    record(s, status);
    const end = new Date();
    const win = await tx.assistantTask.updateMany({
      where: {
        ...o,
        id: task.id,
        version: task.version,
        state: "running",
        paused: false,
        leaseUntil: { gt: end },
        expiresAt: { gt: end },
      },
      data: {
        state,
        scope: s,
        leaseUntil: null,
        wakeAt: date(s.slot),
        result: message,
        version: { increment: 1 },
      },
    });
    if (!win.count) return "superseded";
    if (message && slot !== null) {
      await tx.assistantEvent.create({
        data: {
          taskId: task.id,
          key: "report:" + stamp(slot),
          message,
          delivery: "in_app",
          createdAt: end,
        },
      });
      if (t.chat)
        await tx.chatConversation.update({
          where: { id: t.chat, ...o },
          data: {
            updatedAt: end,
            messages: { create: { role: "assistant", content: message } },
          },
        });
    }
    await tx.assistantRun.update({
      where: { taskId_attempt: { taskId: task.id, attempt }, endedAt: null },
      data: {
        state,
        endedAt: end,
        session: {
          scheduled: slot === null ? null : stamp(slot),
          reason,
          revision: t.revision,
          method: t.skillVersion,
          proof: t.proof,
          source: t.binding.source,
          fingerprint,
          delivered: !!message,
        },
      },
    });
    return 1;
  });
}

// Only the verified watch transaction may arm an event routine. A deduped
// notice, an old reply observed late, or a changed binding can leave the
// one-shot source permanently unable to wake it. Retire these silently in
// existing maintenance. Never reconstruct the notice from mailbox history.
export function retireDetachedReports(now: Date) {
  return db.$executeRaw`WITH detached AS (
   SELECT r.id FROM assistant_tasks r
   WHERE r.kind='routine' AND r.state='waiting_for_event' AND r."wakeAt" IS NULL
   AND NOT r.paused AND r."expiresAt">${now} AND r.scope#>>'{test,spec,trigger}'='after_reply'
   AND NOT EXISTS (
     SELECT FROM assistant_tasks w
     JOIN corsair_accounts a ON a.tenant_id=w.user_id AND gmail_watch_key(a)=w.scope->>'account'
     JOIN corsair_integrations i ON i.id=a.integration_id AND i.name='gmail'
     JOIN bot_profiles b ON b.id=r.scope#>>'{test,binding,bot}' AND b.owner_id=w.user_id
      AND b.scope=coalesce(w.workspace,'') AND b.enabled AND b.revision::text=r.scope#>>'{test,binding,revision}'
     WHERE w.id=r.scope#>>'{test,spec,watchId}' AND w.kind='reply' AND w.user_id=r.user_id
      AND w.workspace IS NOT DISTINCT FROM r.workspace AND w.version::text=r.scope#>>'{test,binding,watchVersion}'
      AND w.state='waiting_for_event' AND NOT w.paused AND w."expiresAt">${now}
      AND (r.workspace IS NULL OR EXISTS (SELECT FROM memberships m WHERE m.user_id=r.user_id
       AND m.org_id=r.workspace AND m.access_key::text=r.scope#>>'{test,binding,member}'))
   )
   LIMIT 200 FOR UPDATE OF r SKIP LOCKED
 )
 UPDATE assistant_tasks t SET state='completed',version=version+1,"updatedAt"=${now},
 scope=jsonb_set(scope,'{status}','"Source closed or changed. No follow-up scheduled."')
 WHERE t.id IN (SELECT id FROM detached)`;
}
