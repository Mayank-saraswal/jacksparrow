-- A language is saved only on explicit opt-in. Never enable a destination here.
ALTER TABLE user_preferences
  ADD COLUMN quiet_summary TEXT,
  ADD CONSTRAINT valid_quiet_summary CHECK (
    quiet_summary IS NULL OR (quiet_start IS NOT NULL AND quiet_summary IN ('en', 'hi'))
  );
