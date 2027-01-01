-- No transcript backfill. Unstamped legacy vectors are ineligible until repaired.
ALTER TABLE memory_index
 ADD COLUMN valid_from date,
 ADD COLUMN valid_until date,
 ADD COLUMN previous_id text REFERENCES assistant_memories(id) ON DELETE SET NULL,
 ADD COLUMN indexed_digest text,
 ADD CONSTRAINT ordered_days CHECK(valid_until IS NULL OR (valid_from IS NOT NULL AND valid_from < valid_until));
CREATE INDEX memory_timeline ON memory_index(owner_id,workspace,subject,valid_from DESC) WHERE valid_from IS NOT NULL;
CREATE INDEX memory_repair ON memory_index(model,id) WHERE semantic AND job='done';
ALTER TABLE memory_sessions ADD COLUMN as_of date,
 ADD COLUMN checks jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(checks)='object');
-- Invalidate the derived text and candidate output after a transcript edit.
-- Do not retain a second copy of the transcript.
CREATE FUNCTION forget_summary() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE chat_conversations SET summary=NULL WHERE id=OLD.conversation_id AND summary IS NOT NULL;
 RETURN OLD;
END $$;
CREATE TRIGGER retire_summary AFTER UPDATE OF content,role,conversation_id OR DELETE ON chat_messages
 FOR EACH ROW EXECUTE FUNCTION forget_summary();
