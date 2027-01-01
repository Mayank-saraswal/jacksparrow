BEGIN;
-- Optional, finite personal resync. Transport and local projection leases
-- stay independent. Legacy rows have no target grant and cannot issue reads.
ALTER TABLE assistant_sync_outbox
 ADD COLUMN calendar_until timestamptz,
 ADD COLUMN calendar_at timestamptz,
 ADD COLUMN calendar_state text,
 ADD COLUMN calendar_proof text,
 ADD COLUMN calendar_attempt int NOT NULL DEFAULT 0;
CREATE INDEX calendar_check_due ON assistant_sync_outbox(calendar_at, account_id, id)
 WHERE calendar_at IS NOT NULL;
CREATE INDEX calendar_check_status ON assistant_sync_outbox(account_id, calendar_until DESC)
 WHERE calendar_until IS NOT NULL;
COMMIT;
