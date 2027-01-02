import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "../../../generated/prisma";
import { db } from "@/server/db";
import { assertMember } from "@/server/authz";
import { offlineOnly } from "./guard";

// Trusted test principal, distinct from the untrusted command. The lab
// deliberately has no meeting URL, join transport, microphone or SDK.
const id = z.uuid().toLowerCase();
const actor = z.strictObject({ userId: id, workspace: id, epoch: id });
type Actor = z.infer<typeof actor>;
const session = z.strictObject({ meeting: id });
const confirm = z.strictObject({ ...session.shape, confirm: z.literal(true) });
const proof = z.string().regex(/^[a-f0-9]{64}$/);
const iso = z.iso.datetime({ precision: 3 });
const point = z.strictObject({ dateTime: iso });
const eventId = z.string().regex(/^[a-f0-9]{32}$/);
// Synthetic organizer IDs and participants are verified fixture identities.
// Never assume a real Calendar ID or RSVP is a verified Clerk identity.
const calendar = z.strictObject({
  id: eventId,
  calendarId: z.literal("primary"),
  status: z.literal("confirmed"),
  etag: z.string().regex(/^"[a-f0-9]{32}"$/),
  start: point,
  end: point,
  recurringEventId: eventId.optional(),
  originalStartTime: point.optional(),
  organizer: z.strictObject({ self: z.literal(true), id }),
  attendees: z
    .array(z.strictObject({ id, responseStatus: z.literal("accepted") }))
    .min(1)
    .max(7),
  conferenceData: z.strictObject({
    conferenceId: id,
    conferenceSolution: z.strictObject({
      key: z.strictObject({ type: z.literal("hangoutsMeet") }),
    }),
  }),
});
const phrase = z.enum([
  "outline_accepted",
  "outline_deferred",
  "review_requested",
  "no_decision",
]);
const snippet = z.strictObject({
  ...session.shape,
  record: id,
  transcript: id,
  entry: id,
  participant: id,
  ordinal: z.int().min(1).max(16),
  at: iso,
  phrase,
});
type Tx = Prisma.TransactionClient;
type RecordRow = {
  id: string;
  record: string;
  owner_id: string;
  roster: string[];
  revision: string;
  expires: Date;
  started: Date | null;
  stopped: Date | null;
  transcript: string | null;
  request: string | null;
};
type Bound = {
  row: RecordRow;
  actor: Actor;
  event: z.infer<typeof calendar>;
  digest: string;
  start: Date;
  end: Date;
  owner: boolean;
};
function deny(): never {
  throw Error("Meeting unavailable");
}
function parse<T>(schema: z.ZodType<T>, raw: unknown): T {
  try {
    const result = schema.safeParse(raw);
    if (result.success) return result.data;
  } catch {}
  return deny();
}
const policy = {
  notice:
    "Offline menu phrases only. Everyone must agree before the owner starts. Anyone can stop or withdraw. Withdrawal deletes all notes.",
  access:
    "Only the organizer can read notes and unsent draft suggestions after stop.",
  limit: 16,
};
async function bound(tx: Tx, a: Actor, meeting: string): Promise<Bound> {
  const [stub] = await tx.$queryRaw<{ roster: string[] }[]>`
 SELECT roster FROM lab_meetings WHERE id=${meeting}::uuid AND workspace=${a.workspace}
 AND ${a.userId}=ANY(roster) AND expires>clock_timestamp()`;
  if (!stub) return deny();
  const ids = parse(z.array(id).min(2).max(8), stub.roster).sort();
  if (new Set(ids).size !== ids.length) return deny();
  for (const user of ids)
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock_shared(hashtextextended(${user},529))`;
  const [row] = await tx.$queryRaw<RecordRow[]>`
 SELECT id,record,owner_id,roster,revision,expires,started,stopped,transcript,request
 FROM lab_meetings WHERE id=${meeting}::uuid AND workspace=${a.workspace}
 AND roster=${stub.roster}::text[] AND expires>clock_timestamp() FOR UPDATE`;
  if (!row) return deny();
  const people = await tx.$queryRaw<
    { user_id: string; epoch: string; role: string; deletion: string }[]
  >`
 SELECT m.user_id,m.access_key AS epoch,m.role,u.deletion_version AS deletion
 FROM memberships m JOIN users u ON u.id=m.user_id
 WHERE m.org_id=${a.workspace} AND m.user_id=ANY(${ids}::text[])
   AND m.role IN ('member','admin') AND u.deletion_scheduled_at IS NULL AND privacy_open(u.id)
   AND privacy_valid(u.id,m.org_id,(SELECT issued FROM lab_meetings WHERE id=${meeting}::uuid))
 ORDER BY m.user_id FOR SHARE OF m,u NOWAIT`;
  if (
    people.length !== ids.length ||
    !people.some((p) => p.user_id === a.userId && p.epoch === a.epoch)
  )
    return deny();
  const [source] = await tx.$queryRaw<
    { data: unknown; account: string; entity: string; version: string }[]
  >`
 SELECT e.data,a.id AS account,e.id AS entity,e.version FROM lab_meetings g
 JOIN corsair_accounts a ON g.account=a.id AND a.tenant_id=g.owner_id
 JOIN corsair_integrations i ON i.id=a.integration_id AND i.name='googlecalendar'
 JOIN corsair_entities e ON e.id=g.entity AND e.account_id=a.id AND e.entity_type='events'
 WHERE g.id=${row.id}::uuid AND g.revision=feed_revision(e,a) AND e.updated_at>=a.updated_at
 AND e.entity_id=e.data->>'id' AND octet_length(e.data::text)<=8192
 AND NOT EXISTS(SELECT FROM corsair_entities other WHERE other.id<>e.id
   AND other.account_id=a.id AND lab_meet_duplicate(e.data,other.entity_id,other.data) AND other.entity_type='events'
   AND other.data->>'calendarId'='primary')
 FOR SHARE OF a,i,e NOWAIT`;
  if (!source) return deny();
  const event = parse(calendar, source.data);
  const start = new Date(event.start.dateTime),
    end = new Date(event.end.dateTime);
  const roster = [
    event.organizer.id,
    ...event.attendees.map((p) => p.id),
  ].sort();
  if (
    row.owner_id !== event.organizer.id ||
    JSON.stringify(roster) !== JSON.stringify(ids) ||
    !!event.originalStartTime !== !!event.recurringEventId ||
    !(+start < +end && +end - +start <= 3600000)
  )
    return deny();
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        "meet/consent/v1",
        policy,
        a.workspace,
        row.id,
        row.record,
        row.revision,
        row.expires,
        source.account,
        source.entity,
        source.version,
        event,
        people.map((p) => [p.user_id, p.epoch, p.role, p.deletion]),
      ]),
    )
    .digest("hex");
  return {
    row,
    actor: a,
    event,
    start,
    end,
    digest,
    owner: a.userId === row.owner_id,
  };
}
async function run<T>(
  who: Actor,
  meeting: string,
  work: (tx: Tx, g: Bound) => Promise<T>,
) {
  try {
    const a = parse(actor, who);
    await assertMember(a.workspace, a.userId);
    return await db.$transaction(async (tx) => {
      offlineOnly();
      const g = await bound(tx, a, meeting);
      const result = await work(tx, g);
      offlineOnly();
      return result;
    });
  } catch {
    return deny();
  }
}

// Only this user sees their challenge. Viewing the notice never opts in.
export async function meetingNotice(who: Actor, input: unknown) {
  offlineOnly();
  const v = parse(session, input);
  return run(
    who,
    v.meeting,
    async (tx, { row, actor: a, digest, start, end, event }) => {
      const [notice] = await tx.$queryRaw<{ challenge: string }[]>`
   INSERT INTO lab_meet_choices(meeting,participant,challenge,proof,valid_until)
   SELECT id,${a.userId},gen_random_uuid(),${digest},least(${end},expires)
   FROM lab_meetings WHERE id=${row.id}::uuid AND started IS NULL
    AND clock_timestamp()>=${start}::timestamptz-interval '15 minutes'
    AND clock_timestamp()<least(${end},expires)
   ON CONFLICT(meeting,participant) DO UPDATE SET challenge=excluded.challenge,proof=excluded.proof,
   valid_until=excluded.valid_until WHERE lab_meet_choices.accepted IS NULL RETURNING challenge`;
      if (!notice) return deny();
      return {
        ...policy,
        meeting: row.id,
        organizer: row.owner_id,
        participants: row.roster.length,
        event: event.id,
        occurrence: event.originalStartTime?.dateTime ?? event.start.dateTime,
        start: start.toISOString(),
        end: end.toISOString(),
        revision: row.revision,
        deleteBy: row.expires.toISOString(),
        challenge: notice.challenge,
        digest,
      };
    },
  );
}
export async function consentMeeting(who: Actor, input: unknown) {
  offlineOnly();
  const v = parse(
    z.strictObject({ ...confirm.shape, challenge: id, digest: proof }),
    input,
  );
  return run(who, v.meeting, async (tx, { actor: a, digest }) => {
    if (v.digest !== digest) return deny();
    const n =
      await tx.$executeRaw`UPDATE lab_meet_choices c SET accepted=clock_timestamp()
   FROM lab_meetings g WHERE g.id=${v.meeting}::uuid AND g.id=c.meeting AND g.started IS NULL
   AND c.participant=${a.userId} AND c.challenge=${v.challenge}::uuid AND c.proof=${digest}
   AND c.accepted IS NULL AND clock_timestamp()<least(c.valid_until,g.expires)`;
    if (n !== 1) return deny();
    return { accepted: true };
  });
}
export async function startMeeting(who: Actor, input: unknown) {
  offlineOnly();
  const v = parse(
    z.strictObject({ ...confirm.shape, request: id, digest: proof }),
    input,
  );
  return run(who, v.meeting, async (tx, { row, digest, owner, start, end }) => {
    if (!owner || v.digest !== digest || row.stopped) return deny();
    const [current] = await tx.$queryRaw<{ transcript: string }[]>`
   UPDATE lab_meetings g SET started=coalesce(started,clock_timestamp()),
     transcript=coalesce(transcript,gen_random_uuid()),request=${v.request}::uuid
   WHERE id=${row.id}::uuid AND (started IS NULL OR request=${v.request}::uuid)
    AND stopped IS NULL AND clock_timestamp()>=${start} AND clock_timestamp()<least(${end},expires)
    AND NOT EXISTS(SELECT FROM unnest(g.roster) p WHERE NOT EXISTS(
     SELECT FROM lab_meet_choices c WHERE c.meeting=g.id AND c.participant=p
      AND c.accepted IS NOT NULL AND c.proof=${digest} AND c.valid_until>clock_timestamp()))
   RETURNING transcript`;
    if (!current) return deny();
    return {
      meeting: row.id,
      record: row.record,
      transcript: current.transcript,
    };
  });
}
async function completeConsent(tx: Tx, g: Bound) {
  const [valid] = await tx.$queryRaw<{ id: string }[]>`
 SELECT id FROM lab_meetings m WHERE id=${g.row.id}::uuid AND started IS NOT NULL
 AND expires>clock_timestamp() AND NOT EXISTS(SELECT FROM unnest(m.roster) p WHERE NOT EXISTS(
 SELECT FROM lab_meet_choices c WHERE c.meeting=m.id AND c.participant=p
 AND c.proof=${g.digest} AND c.accepted<=m.started AND c.valid_until>m.started))`;
  if (!valid) return deny();
}

// A synthetic callback is authenticated as the speaker, never as an
// arbitrary provider payload. No raw transcript, audio or access token.
export async function meetingEntry(who: Actor, input: unknown) {
  offlineOnly();
  const v = parse(snippet, input);
  return run(who, v.meeting, async (tx, g) => {
    if (
      g.actor.userId !== v.participant ||
      g.row.record !== v.record ||
      g.row.transcript !== v.transcript ||
      g.row.stopped
    )
      return deny();
    await completeConsent(tx, g);
    const at = new Date(v.at);
    const [ok] = await tx.$queryRaw<{ ok: boolean }[]>`
    WITH current AS (
     SELECT id FROM lab_meetings WHERE id=${v.meeting}::uuid AND stopped IS NULL
     AND started<=${at} AND ${at}<=clock_timestamp() AND ${at}>=clock_timestamp()-interval '30 seconds'
     AND clock_timestamp()<least(${g.end},expires)
    ), saved AS (
     INSERT INTO lab_meet_entries(meeting,participant,entry,ordinal,phrase,observed)
     SELECT id,${v.participant},${v.entry}::uuid,${v.ordinal},${v.phrase},${at} FROM current
     WHERE ${v.ordinal}=1+(SELECT count(*) FROM lab_meet_entries WHERE meeting=current.id)
     AND NOT EXISTS(SELECT FROM lab_meet_entries WHERE meeting=current.id AND observed>${at})
     ON CONFLICT DO NOTHING RETURNING entry
    ) SELECT EXISTS(SELECT FROM saved) OR EXISTS(
      SELECT FROM lab_meet_entries e JOIN current ON current.id=e.meeting
      WHERE e.entry=${v.entry}::uuid AND e.participant=${v.participant}
       AND e.ordinal=${v.ordinal} AND e.phrase=${v.phrase} AND e.observed=${at}) AS ok`;
    if (!ok?.ok) return deny();
    return { accepted: true };
  });
}

export async function endMeeting(who: Actor, input: unknown) {
  offlineOnly();
  const v = parse(
    z.strictObject({
      ...confirm.shape,
      reason: z.enum(["stop", "withdraw", "delete"]),
    }),
    input,
  );
  // Stopping and erasing only need a current participant, even when a
  // conflicting source prevents a fresh positive recording authorization.
  try {
    const a = parse(actor, who);
    await assertMember(a.workspace, a.userId);
    return await db.$transaction(async (tx) => {
      offlineOnly();
      const [row] = await tx.$queryRaw<
        { owner_id: string; started: Date | null; stopped: Date | null }[]
      >`
     SELECT g.owner_id,g.started,g.stopped FROM lab_meetings g
     JOIN memberships m ON m.org_id=g.workspace AND m.user_id=${a.userId}
     JOIN users u ON u.id=m.user_id
     WHERE g.id=${v.meeting}::uuid AND g.workspace=${a.workspace}
       AND m.user_id=ANY(g.roster) AND m.role IN ('member','admin') AND m.access_key=${a.epoch}::uuid
       AND privacy_open(u.id) AND privacy_valid(u.id,m.org_id,g.issued)
     FOR UPDATE OF g FOR SHARE OF m,u NOWAIT`;
      if (!row) return deny();
      if (v.reason === "stop") {
        if (!row.started || row.stopped) return deny();
        await tx.$executeRaw`UPDATE lab_meetings SET stopped=clock_timestamp() WHERE id=${v.meeting}::uuid`;
        return { state: "stopped" };
      }
      if (v.reason === "delete" && row.owner_id !== a.userId) return deny();
      await tx.$executeRaw`DELETE FROM lab_meetings WHERE id=${v.meeting}::uuid`;
      return { state: "erased" };
    });
  } catch {
    return deny();
  }
}
export async function meetingNotes(who: Actor, input: unknown) {
  offlineOnly();
  const v = parse(session, input);
  return run(who, v.meeting, async (tx, g) => {
    const { row, event } = g;
    if (!g.owner || !row.stopped || !row.transcript) return deny();
    const entries = await tx.$queryRaw<
      {
        entry: string;
        participant: string;
        ordinal: number;
        phrase: z.infer<typeof phrase>;
        observed: Date;
      }[]
    >`
    SELECT entry,participant,ordinal,phrase,observed FROM lab_meet_entries
    WHERE meeting=${row.id}::uuid ORDER BY ordinal LIMIT 16`;
    await completeConsent(tx, g);
    const evidence = entries.map((e) => ({
      ...e,
      phrase: parse(phrase, e.phrase),
      observed: e.observed.toISOString(),
    }));
    const decisions = new Set(
      evidence
        .filter((e) => e.phrase !== "review_requested")
        .map((e) => e.phrase),
    );
    const review = evidence
      .filter((e) => e.phrase === "review_requested")
      .map((e) => e.entry);
    return {
      source: {
        event: event.id,
        occurrence: event.originalStartTime?.dateTime ?? event.start.dateTime,
        revision: row.revision,
        record: row.record,
        transcript: row.transcript,
      },
      evidence,
      outcome:
        decisions.size > 1
          ? "conflicting"
          : ([...decisions][0] ?? "unspecified"),
      drafts: review.length
        ? [
            {
              state: "draft",
              text: "Could we review the outline?",
              entries: review,
            },
          ]
        : [],
    };
  });
}

export async function expireMeetings() {
  offlineOnly();
  return db.$executeRaw`WITH expired AS (
 SELECT id FROM lab_meetings WHERE expires<=clock_timestamp() ORDER BY expires,id LIMIT 16 FOR UPDATE SKIP LOCKED
 ) DELETE FROM lab_meetings WHERE id IN (SELECT id FROM expired)`;
}
