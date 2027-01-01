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
          AND EXISTS(SELECT FROM pg_attribute WHERE attrelid=to_regclass('public.memory_sessions') AND attname='checks' AND NOT attisdropped)
          AND to_regclass('public.memory_outputs') IS NOT NULL
          AND to_regclass('public.bot_profiles') IS NOT NULL
          AND to_regclass('public.bot_rooms') IS NOT NULL
          AND to_regclass('public.bot_turns') IS NOT NULL
          AND to_regclass('public.bot_work') IS NOT NULL
          AND to_regprocedure('public.bot_current(text)') IS NOT NULL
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
          AND to_regclass('public.assistant_replays') IS NOT NULL
          AND to_regclass('public.one_effect_dispatch') IS NOT NULL
          AND to_regclass('public.assistant_slots') IS NOT NULL
          AND to_regclass('public.assistant_capacity') IS NOT NULL
          AND to_regclass('public.assistant_mail_cursor') IS NOT NULL
          AND to_regclass('public.assistant_mail_checks') IS NOT NULL
          AND to_regclass('public.assistant_sync_outbox') IS NOT NULL
          AND to_regclass('public.calendar_check_due') IS NOT NULL
          AND EXISTS(SELECT FROM pg_attribute WHERE attrelid=to_regclass('public.assistant_sync_outbox')
            AND attname='calendar_until' AND NOT attisdropped)
          AND to_regprocedure('public.hedwigs_quiet_at(timestamptz,text,smallint,smallint)') IS NOT NULL
          AND (SELECT count(*) FROM pg_attribute
            WHERE attrelid=to_regclass('public.assistant_sweeps') AND NOT attisdropped
            AND attname IN ('id','scheduled_at','finished_at','last_success_at','outcome','offered','fallback','failed'))=8
          AND NOT EXISTS (
            SELECT FROM (VALUES
              ('assistant_effects','protect_effect','immutable_effect'),
              ('assistant_intents','bot_stopped','bot_close_work'),
              ('assistant_intents','clear_progress','erase_intent_progress'),
              ('assistant_intents','intent_attempt','remember_intent_start'),
              ('assistant_intents','intent_finished','notify_intent'),
              ('assistant_intents','protect_intent','privacy_write'),
              ('assistant_intents','turn_activity','hint_active_turn'),
              ('assistant_memories','invalidate_note','privacy_invalidate'),
              ('assistant_memories','protect_note','privacy_write'),
              ('assistant_tasks','protect_task','privacy_write'),
              ('assistant_tasks','task_changed','hedwigs_changed'),
              ('audit_logs','audit_logs_no_delete','audit_logs_no_mutate'),
              ('audit_logs','audit_logs_no_update','audit_logs_no_mutate'),
              ('bot_rooms','invalidate_bot','privacy_invalidate'),
              ('channel_links','detach_authority','privacy_detach'),
              ('channel_links','invalidate_link','privacy_invalidate'),
              ('chat_conversations','invalidate_chat','privacy_invalidate'),
              ('chat_messages','retire_summary','forget_summary'),
              ('corsair_accounts','protect_connector','privacy_write'),
              ('corsair_accounts','retire_mail','privacy_mail_retired'),
              ('corsair_entities','capture_feed_revision','capture_feed'),
              ('link_codes','protect_link','privacy_write'),
              ('memberships','protect_membership','privacy_write'),
              ('memberships','renew_authority','privacy_grant'),
              ('memberships','retire_authority','privacy_retire'),
              ('pending_actions','immutable_review','hedwigs_freeze_review'),
              ('pending_actions','pending_changed','hedwigs_changed'),
              ('sync_items','protect_sync','privacy_write'),
              ('sync_items','sync_changed','hedwigs_changed'),
              ('users','prevent_recreation','privacy_write')
            ) guards(relation,trigger_name,fn)
            WHERE NOT EXISTS (
              SELECT FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
              WHERE t.tgrelid=to_regclass('public.'||guards.relation)
                AND t.tgname=guards.trigger_name AND NOT t.tgisinternal
                AND t.tgenabled IN ('O','A') AND p.proname=guards.fn
                AND p.pronamespace='public'::regnamespace))
          AND NOT EXISTS (
            SELECT FROM (VALUES
              ('bot_profiles','bot_primary_once',true),
              ('bot_rooms','bot_one_direct',true),
              ('assistant_effects','one_effect_dispatch',true),
              ('assistant_effects','one_effect_result',true),
              ('assistant_mail_checks','mail_check_due',false),
              ('assistant_tasks','reply_pending',false),
              ('assistant_sync_outbox','sync_repair_source',false),
              ('assistant_sync_outbox','calendar_check_due',false),
              ('assistant_intents','intent_chat_replay',false),
              ('memory_index','memory_repair',false)
            ) keys(relation,idx,unique_key)
            WHERE NOT EXISTS (
              SELECT FROM pg_index i WHERE i.indrelid=to_regclass('public.'||keys.relation)
                AND i.indexrelid=to_regclass('public.'||keys.idx)
                AND i.indisvalid AND i.indisready AND i.indisunique=keys.unique_key))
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
