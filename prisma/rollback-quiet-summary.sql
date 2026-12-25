-- Stop delivery and preference writes first. Keep past Activity outcomes.
BEGIN;
LOCK TABLE user_preferences, assistant_events IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM user_preferences WHERE quiet_summary IS NOT NULL)
    OR EXISTS (SELECT 1 FROM assistant_events WHERE delivery = 'summary_queued') THEN
    RAISE EXCEPTION 'Preserve active or pending quiet summaries before rollback';
  END IF;
END $$;
ALTER TABLE user_preferences DROP COLUMN quiet_summary;
COMMIT;
