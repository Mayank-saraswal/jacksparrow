-- Stop new page writes. Allow the last active follow-up to expire first.
BEGIN;
LOCK TABLE chat_messages IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM chat_messages WHERE summary_after_id IS NOT NULL
    AND created_at > CURRENT_TIMESTAMP - interval '15 minutes'
  ) THEN
    RAISE EXCEPTION 'Wait for active summary continuations to expire before rollback';
  END IF;
END $$;
ALTER TABLE chat_messages DROP COLUMN summary_after_id;
COMMIT;
