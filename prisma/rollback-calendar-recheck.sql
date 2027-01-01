BEGIN;
LOCK TABLE assistant_sync_outbox IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM assistant_sync_outbox WHERE calendar_at IS NOT NULL AND calendar_until>now())
 THEN RAISE EXCEPTION 'Drain Calendar rechecks first'; END IF;
END $$;
DROP INDEX calendar_check_due,calendar_check_status;
ALTER TABLE assistant_sync_outbox DROP COLUMN calendar_until,DROP COLUMN calendar_at,
 DROP COLUMN calendar_state,DROP COLUMN calendar_proof,DROP COLUMN calendar_attempt;
COMMIT;
