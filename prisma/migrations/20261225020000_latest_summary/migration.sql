-- One replaceable receipt per owner. Do not duplicate Activity text or
-- infer which events were delivered together before this migration.
CREATE TABLE assistant_latest_summaries (
  id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  claimed_at TIMESTAMPTZ NOT NULL,
  event_ids TEXT[] NOT NULL,
  CONSTRAINT bounded_summary_members CHECK (
    cardinality(event_ids) BETWEEN 1 AND 500
    AND array_ndims(event_ids) = 1
    AND array_position(event_ids, NULL) IS NULL
  )
);
REVOKE ALL ON assistant_latest_summaries FROM PUBLIC;
