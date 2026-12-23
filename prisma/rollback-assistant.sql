-- After stopping workers, revert app and disable live triggers. Retain all new rows
-- and nullable/defaulted columns for audit and forward recovery.
BEGIN;
DROP TRIGGER IF EXISTS sync_changed ON sync_items;
DROP TRIGGER IF EXISTS task_changed ON assistant_tasks;
DROP TRIGGER IF EXISTS pending_changed ON pending_actions;
DROP FUNCTION IF EXISTS hedwigs_changed();
DROP TRIGGER IF EXISTS immutable_review ON pending_actions;
DROP FUNCTION IF EXISTS hedwigs_freeze_review();
COMMIT;
