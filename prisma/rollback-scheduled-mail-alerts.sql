-- Stop the new workers and restore the previous app first.
BEGIN;
LOCK TABLE user_preferences IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM user_preferences WHERE scheduled_mail_alerts) THEN
    RAISE EXCEPTION 'Preserve active scheduled mail preferences before rollback';
  END IF;
END $$;
ALTER TABLE user_preferences DROP COLUMN scheduled_mail_alerts;
COMMIT;
