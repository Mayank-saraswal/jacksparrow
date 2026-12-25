-- Stop writers and delivery workers first. Do not discard saved membership.
BEGIN;
LOCK TABLE assistant_latest_summaries IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM assistant_latest_summaries) THEN
    RAISE EXCEPTION 'Preserve latest summary receipts before rollback';
  END IF;
END $$;
DROP TABLE assistant_latest_summaries;
COMMIT;
