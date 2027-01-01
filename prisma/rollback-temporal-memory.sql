-- Empty rollout only. Never discard effective dates or reopen historical values.
BEGIN;
LOCK TABLE chat_messages, assistant_memories, memory_index, memory_sessions
 IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $$ BEGIN
 IF EXISTS(SELECT FROM memory_index WHERE valid_from IS NOT NULL OR previous_id IS NOT NULL OR indexed_digest IS NOT NULL)
 OR EXISTS(SELECT FROM memory_sessions WHERE as_of IS NOT NULL OR checks<>'{}'::jsonb) THEN
 RAISE EXCEPTION 'Drain sessions and preserve dated records before rollback';
 END IF;
END $$;
DROP TRIGGER retire_summary ON chat_messages;
DROP FUNCTION forget_summary();
DROP INDEX memory_timeline;
DROP INDEX memory_repair;
ALTER TABLE memory_sessions DROP COLUMN checks,DROP COLUMN as_of;
ALTER TABLE memory_index DROP CONSTRAINT ordered_days,DROP COLUMN valid_from,DROP COLUMN valid_until,
 DROP COLUMN previous_id,DROP COLUMN indexed_digest;
COMMIT;
