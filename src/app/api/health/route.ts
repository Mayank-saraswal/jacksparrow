import { db } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let probe: Promise<boolean> | undefined;
let nextCheck = 0;

// Coalesce load balancer probes. No account data, error text, third-party
// API calls, or changes to the database. Require the assistant and scheduled send migrations.
async function ready() {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const rows = await Promise.race([
      db.$queryRaw<{ ready: boolean }[]>`
        SELECT
          EXISTS (SELECT 1 FROM pg_extension WHERE extname='vector')
          AND EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema='public' AND table_name='assistant_events' AND column_name='delivery')
          AND EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema='public' AND table_name='scheduled_emails' AND column_name='lease_until')
          AND EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema='public' AND table_name='user_preferences' AND column_name='scheduled_mail_alerts')
          AND (SELECT count(*) FROM information_schema.columns
            WHERE table_schema='public' AND table_name='scheduled_emails'
            AND column_name IN ('reviewed_at','review_version')) = 2
          AND (SELECT count(*) FROM information_schema.columns
            WHERE table_schema='public' AND table_name='user_preferences'
            AND column_name IN ('quiet_start','quiet_end','quiet_zone','quiet_summary')) = 4
          AND (SELECT count(*) FROM information_schema.columns
            WHERE table_schema='public' AND table_name='assistant_latest_summaries'
            AND column_name IN ('id','event_ids','claimed_at')) = 3
          AND EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema='public' AND table_name='chat_messages' AND column_name='summary_after_id')
          AND EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema='public' AND table_name='assistant_runs' AND column_name='session' AND data_type='jsonb')
          AND to_regclass('public.memory_sources') IS NOT NULL
          AND to_regclass('public.memory_authorized') IS NOT NULL
          AND to_regclass('public.memory_index') IS NOT NULL
          AND to_regclass('public.memory_sessions') IS NOT NULL
          AND to_regclass('public.memory_timeline') IS NOT NULL
          AND EXISTS(SELECT FROM pg_trigger WHERE tgname='retire_summary' AND tgrelid=to_regclass('public.chat_messages') AND tgenabled IN ('O','A'))
          AND EXISTS(SELECT FROM pg_attribute WHERE attrelid=to_regclass('public.memory_sessions') AND attname='checks' AND NOT attisdropped)
          AND to_regclass('public.memory_outputs') IS NOT NULL
          AND to_regclass('public.bot_profiles') IS NOT NULL
          AND to_regclass('public.bot_rooms') IS NOT NULL
          AND to_regclass('public.bot_turns') IS NOT NULL
          AND to_regclass('public.bot_work') IS NOT NULL
          AND to_regprocedure('public.bot_current(text)') IS NOT NULL
          AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='bot_stopped'
            AND tgrelid=to_regclass('public.assistant_intents') AND tgenabled IN ('O','A'))
          AND to_regclass('public.assistant_intents') IS NOT NULL
          AND to_regclass('public.privacy_erasure') IS NOT NULL
          AND to_regprocedure('public.admit_attempt(jsonb)') IS NOT NULL
          AND to_regprocedure('public.admit_direct(text,text,text,text,text,text,jsonb)') IS NOT NULL
          AND to_regprocedure('public.claim_direct(text,text)') IS NOT NULL
          AND (SELECT count(*) FROM information_schema.columns WHERE table_schema='public'
            AND table_name IN ('assistant_intents','assistant_tasks')
            AND column_name IN ('wake_token','wake_version','wake_until','wake_count'))=8
          AND to_regclass('public.privacy_exports') IS NOT NULL
          AND (SELECT count(*) FROM information_schema.columns
            WHERE table_schema='public' AND table_name='users'
            AND column_name IN ('personal_export_proof','personal_export_until')) = 2
          AND to_regclass('public.privacy_webhooks') IS NOT NULL
          AND EXISTS(SELECT FROM pg_trigger WHERE tgname='prevent_recreation' AND tgrelid=to_regclass('public.users') AND tgenabled IN ('O','A'))
          AND EXISTS(SELECT FROM pg_trigger WHERE tgname='retire_authority' AND tgrelid=to_regclass('public.memberships') AND tgenabled IN ('O','A'))
          AND to_regclass('public.assistant_replays') IS NOT NULL
          AND to_regclass('public.one_effect_dispatch') IS NOT NULL
          AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='protect_effect'
            AND tgrelid=to_regclass('public.assistant_effects') AND tgenabled IN ('O','A'))
          AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='clear_progress'
            AND tgrelid=to_regclass('public.assistant_intents') AND tgenabled IN ('O','A'))
          AND to_regclass('public.assistant_slots') IS NOT NULL
          AND to_regclass('public.assistant_capacity') IS NOT NULL
          AND to_regclass('public.assistant_mail_cursor') IS NOT NULL
          AND to_regclass('public.assistant_mail_checks') IS NOT NULL
          AND EXISTS (SELECT FROM pg_trigger WHERE tgname='capture_feed_revision'
            AND tgrelid=to_regclass('public.corsair_entities') AND tgenabled IN ('O','A'))
          AND to_regclass('public.assistant_sync_outbox') IS NOT NULL
          AND to_regclass('public.calendar_check_due') IS NOT NULL
          AND EXISTS(SELECT FROM pg_attribute WHERE attrelid=to_regclass('public.assistant_sync_outbox')
            AND attname='calendar_until' AND NOT attisdropped)
          AND to_regprocedure('public.hedwigs_quiet_at(timestamptz,text,smallint,smallint)') IS NOT NULL
          AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='task_changed'
            AND tgrelid='public.assistant_tasks'::regclass AND tgenabled IN ('O','A'))
          AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='immutable_review'
            AND tgrelid='public.pending_actions'::regclass AND tgenabled IN ('O','A'))
          AS ready`,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(Error("timeout")), 5000);
      }),
    ]);
    return rows[0]?.ready === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
    nextCheck = Date.now() + 5000;
  }
}

export async function GET() {
  if (!probe || Date.now() >= nextCheck) {
    nextCheck = Infinity;
    probe = ready();
  }
  const ok = await probe;
  return Response.json(
    { ok },
    {
      status: ok ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
