-- Server only. A saved event boundary has no independent access rights.
ALTER TABLE chat_messages
  ADD COLUMN summary_after_id TEXT,
  ADD CONSTRAINT assistant_only_summary_cursor CHECK (
    summary_after_id IS NULL OR (role = 'assistant' AND length(summary_after_id) > 0)
  );
