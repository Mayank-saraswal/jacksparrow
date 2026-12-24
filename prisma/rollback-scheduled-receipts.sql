-- Stop workers and restore the previous application first. Never erase a claim.
BEGIN;
LOCK TABLE scheduled_emails IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM scheduled_emails WHERE lease_until IS NOT NULL OR status = 'verifying') THEN
    RAISE EXCEPTION 'Resolve outstanding scheduled email checks before rollback';
  END IF;
END $$;
ALTER TABLE scheduled_emails DROP COLUMN lease_until;
COMMIT;
