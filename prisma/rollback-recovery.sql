-- Drain versioned consumers and clocks first. Preserve every queue and effect row.
BEGIN;
LOCK TABLE assistant_intents, assistant_tasks IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $$ BEGIN
 IF EXISTS(SELECT FROM assistant_intents WHERE wake_version=version AND state IN ('queued','running') AND wake_until>now())
 OR EXISTS(SELECT FROM assistant_tasks WHERE wake_version=version AND wake_until>now() AND state NOT IN ('canceled','completed','failed'))
 THEN RAISE EXCEPTION 'Drain active wake reservations before rollback'; END IF;
END $$;
DROP FUNCTION claim_direct(text,text), admit_direct(text,text,text,text,text,text,jsonb), turn_congested();
DROP INDEX intents_expiry,intents_active_owner;
ALTER TABLE assistant_tasks DROP COLUMN wake_token,DROP COLUMN wake_version,DROP COLUMN wake_until,DROP COLUMN wake_count;
ALTER TABLE assistant_intents DROP COLUMN wake_token,DROP COLUMN wake_version,DROP COLUMN wake_until,DROP COLUMN wake_count;
COMMIT;
