-- Restore the prior app and stop writes before attempting this rollback.
BEGIN;
LOCK TABLE scheduled_emails IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM scheduled_emails WHERE reviewed_at IS NOT NULL OR review_version <> 0
  ) THEN
    RAISE EXCEPTION 'Preserve scheduled mail reviews and revisions before rollback';
  END IF;
END $$;
ALTER TABLE scheduled_emails DROP COLUMN reviewed_at, DROP COLUMN review_version;
COMMIT;
