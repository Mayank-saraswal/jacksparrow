-- Stop workers and writes before rollback. Never silently unmute an owner.
BEGIN;
LOCK TABLE user_preferences IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM user_preferences WHERE quiet_start IS NOT NULL) THEN
    RAISE EXCEPTION 'Preserve active quiet hours before rollback';
  END IF;
END $$;
DROP FUNCTION hedwigs_quiet_at(TIMESTAMPTZ, TEXT, SMALLINT, SMALLINT);
ALTER TABLE user_preferences DROP CONSTRAINT valid_quiet_hours,
  DROP COLUMN quiet_start, DROP COLUMN quiet_end, DROP COLUMN quiet_zone;
COMMIT;
