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
          -- One catalog join preserves information_schema privilege and type
          -- checks without expanding its views separately for each relation.
          AND NOT EXISTS (
            SELECT FROM (VALUES
              ('assistant_events','delivery'),
              ('scheduled_emails','lease_until'),
              ('scheduled_emails','reviewed_at'),
              ('scheduled_emails','review_version'),
              ('user_preferences','scheduled_mail_alerts'),
              ('user_preferences','quiet_start'),
              ('user_preferences','quiet_end'),
              ('user_preferences','quiet_zone'),
              ('user_preferences','quiet_summary'),
              ('assistant_latest_summaries','id'),
              ('assistant_latest_summaries','event_ids'),
              ('assistant_latest_summaries','claimed_at'),
              ('chat_messages','summary_after_id'),
              ('assistant_runs','session'),
              ('assistant_intents','wake_token'),
              ('assistant_intents','wake_version'),
              ('assistant_intents','wake_until'),
              ('assistant_intents','wake_count'),
              ('assistant_tasks','wake_token'),
              ('assistant_tasks','wake_version'),
              ('assistant_tasks','wake_until'),
              ('assistant_tasks','wake_count'),
              ('users','personal_export_proof'),
              ('users','personal_export_until'),
              ('assistant_bulk_receipts','snapshot'), ('mail_snooze','grant_stamp'), ('mail_snooze','fence'),
              ('gateway_month','period'),
              ('gateway_month','contract'),
              ('gateway_month','ceiling'),
              ('gateway_month','committed'),
              ('gateway_month','held'),
              ('gateway_month','stopped'),
              ('gateway_month','inflight'),
              ('gateway_attempt','id'),
              ('gateway_attempt','period'),
              ('gateway_attempt','kind'),
              ('gateway_attempt','reserved'),
              ('gateway_attempt','opened'),
              ('gateway_attempt','dispatched'),
              ('gateway_attempt','settled'),
              ('gateway_attempt','input_tokens'),
              ('gateway_attempt','output_tokens'),
              ('gateway_attempt','charged')
            ) required(rel,col)
            WHERE NOT EXISTS (
              SELECT FROM information_schema.columns c
              WHERE c.table_schema='public'
                AND c.table_name=required.rel::name AND c.column_name=required.col::name
                AND (required.col <> 'session' OR c.data_type='jsonb')))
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
          AND to_regclass('public.privacy_exports') IS NOT NULL
          AND to_regclass('public.privacy_webhooks') IS NOT NULL
          AND to_regclass('public.assistant_replays') IS NOT NULL
          AND to_regclass('public.one_effect_dispatch') IS NOT NULL
          AND to_regclass('public.assistant_slots') IS NOT NULL
          AND to_regclass('public.assistant_capacity') IS NOT NULL
          AND to_regclass('public.assistant_mail_cursor') IS NOT NULL
          AND to_regclass('public.assistant_mail_checks') IS NOT NULL
          AND to_regclass('public.assistant_sync_outbox') IS NOT NULL
          AND to_regclass('public.connector_authority') IS NOT NULL
          AND to_regclass('public.connector_read_access') IS NOT NULL
          AND to_regclass('public.gmail_authority') IS NOT NULL
          AND to_regprocedure('public.record_mail_signal(text,text,text,timestamptz,text)') IS NOT NULL
          AND to_regprocedure('public.record_slack_batch(text,text[],text[],bigint[],text[])') IS NOT NULL
          AND to_regprocedure('public.record_connector_signal(text,text,text,bigint,text)') IS NOT NULL
          AND to_regclass('public.calendar_check_due') IS NOT NULL
          AND EXISTS(SELECT FROM pg_attribute WHERE attrelid=to_regclass('public.assistant_sync_outbox')
            AND attname='calendar_until' AND NOT attisdropped)
          AND to_regprocedure('public.hedwigs_quiet_at(timestamptz,text,smallint,smallint)') IS NOT NULL
          AND (SELECT count(*) FROM pg_attribute
            WHERE attrelid=to_regclass('public.assistant_sweeps') AND NOT attisdropped
            AND attname IN ('id','scheduled_at','finished_at','last_success_at','outcome','offered','fallback','failed'))=8
          AND NOT EXISTS (
            SELECT FROM (VALUES
              ('assistant_sync_outbox','slack_terminal','guard_slack_signal'),
              ('connector_deliveries','slack_transport','guard_slack_delivery'),
              ('connector_subscriptions','connector_revision','connector_immutable'),
              ('connector_reads','connector_revision','guard_connector_read'),
              ('assistant_sync_outbox','connector_receipt_fence','guard_connector_receipt'),
              ('gmail_subscriptions','gmail_revision','guard_mail_watch'),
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
              ('assistant_sync_outbox','slack_ready',false),
              ('assistant_sync_outbox','connector_revision_once',true), ('assistant_sync_outbox','connector_due',false),
              ('connector_deliveries','connector_deliveries_pkey',true),
              ('connector_reads','connector_one_read',true),
              ('connector_reads','connector_read_due',false),
              ('connector_nonces','connector_nonces_pkey',true),
              ('assistant_sync_outbox','connector_read_once',true),
              ('assistant_sync_outbox','gmail_signal_once',true),
              ('gmail_subscriptions','gmail_route',true),
              ('gmail_subscriptions','gmail_account',true),
              ('assistant_sync_outbox','calendar_check_due',false),
              ('assistant_intents','intent_chat_replay',false),
              ('memory_index','memory_repair',false),
              ('gateway_attempt','gateway_unsettled',false),
              ('assistant_bulk_receipts','assistant_bulk_receipts_pkey',true), ('mail_snooze','mail_snooze_current',true), ('mail_snooze','mail_snooze_recovery',false),
              ('gateway_month','gateway_month_pkey',true),
              ('gateway_attempt','gateway_attempt_pkey',true)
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
      headers: {
        "Cache-Control": "no-store",
        ...(process.env.HEDWIGS_BUILD_SHA
          ? { "X-Hedwigs-Revision": process.env.HEDWIGS_BUILD_SHA }
          : {}),
      },
    },
  );
}
