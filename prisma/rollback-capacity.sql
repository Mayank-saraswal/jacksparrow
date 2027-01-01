BEGIN;
LOCK TABLE assistant_slots IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM assistant_slots WHERE root_key IS NOT NULL AND deadline>now()
    AND (ended_at IS NULL OR outcome IN ('timeout','aborted')))
 THEN RAISE EXCEPTION 'Drain provider reservations first'; END IF;
END $$;
DROP FUNCTION admit_attempt(jsonb);
DROP TRIGGER intent_attempt ON assistant_intents;
DROP FUNCTION remember_intent_start();
ALTER TABLE assistant_intents DROP COLUMN first_started_at, DROP COLUMN claim_times;
DROP INDEX slots_root,slots_recent;
ALTER TABLE assistant_capacity DROP COLUMN generation,DROP COLUMN probe;
ALTER TABLE assistant_slots DROP COLUMN generation,DROP COLUMN account_key,DROP COLUMN root_key,
 DROP COLUMN root_kind,DROP COLUMN run_key,DROP COLUMN step_key,DROP COLUMN operation,
 DROP COLUMN tier,DROP COLUMN model_key,DROP COLUMN ceiling,DROP COLUMN held,DROP COLUMN usage_report,
 DROP COLUMN rate_key,DROP COLUMN estimate_micros,DROP COLUMN lock_us,DROP COLUMN sent;
COMMIT;
