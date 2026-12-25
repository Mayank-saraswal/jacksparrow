-- Existing delivery preferences and every Activity event stay intact.
ALTER TABLE user_preferences
  ADD COLUMN quiet_start SMALLINT,
  ADD COLUMN quiet_end SMALLINT,
  ADD COLUMN quiet_zone TEXT,
  ADD CONSTRAINT valid_quiet_hours CHECK (
    num_nonnulls(quiet_start, quiet_end, quiet_zone) = 0 OR (
      num_nonnulls(quiet_start, quiet_end, quiet_zone) = 3
      AND quiet_start BETWEEN 0 AND 1439 AND quiet_end BETWEEN 0 AND 1439
      AND quiet_start <> quiet_end AND length(quiet_zone) BETWEEN 1 AND 80
    )
  );

-- Both the minute sweep and the final claim use the same wall-clock rule.
-- The interval includes the start and excludes the end, even overnight.
CREATE FUNCTION hedwigs_quiet_at(instant TIMESTAMPTZ, zone_name TEXT, starts SMALLINT, ends SMALLINT)
RETURNS boolean LANGUAGE plpgsql STABLE STRICT SET search_path = pg_catalog AS $$
DECLARE
  local_time TIME;
  minute_of_day INTEGER;
BEGIN
  local_time := (instant AT TIME ZONE zone_name)::time;
  minute_of_day := extract(hour FROM local_time) * 60 + extract(minute FROM local_time);
  IF starts < ends THEN
    RETURN minute_of_day >= starts AND minute_of_day < ends;
  END IF;
  RETURN minute_of_day >= starts OR minute_of_day < ends;
EXCEPTION WHEN invalid_parameter_value THEN
  -- A removed time zone should hold only this owner's linked notifications.
  RETURN true;
END $$;
