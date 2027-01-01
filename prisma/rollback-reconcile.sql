BEGIN;
LOCK TABLE corsair_entities,assistant_mail_cursor,assistant_sync_outbox IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 IF to_regclass('public.calendar_check_due') IS NOT NULL THEN
 RAISE EXCEPTION 'Roll back Calendar rechecks first'; END IF;
 IF EXISTS(SELECT FROM assistant_sync_outbox WHERE repair_at IS NOT NULL AND applied_at IS NULL)
 OR EXISTS(SELECT FROM assistant_mail_cursor WHERE outcome='checking' AND ready_at>now())
 THEN RAISE EXCEPTION 'Drain mail checks and unapplied cache revisions first'; END IF;
END $$;
DROP TRIGGER capture_feed_revision ON corsair_entities;
DROP FUNCTION capture_feed();
DROP FUNCTION gmail_watch_key(corsair_accounts);
DROP FUNCTION feed_revision(corsair_entities,corsair_accounts);
DELETE FROM assistant_sync_outbox WHERE state='cached';
DROP INDEX sync_unapplied,sync_repair_source,mail_binding,reply_occurrence;
ALTER TABLE assistant_sync_outbox DROP COLUMN repair_at,DROP COLUMN repairs,DROP COLUMN repair_reason,DROP COLUMN applied_at;
DROP INDEX mail_visit,reply_pending;
DROP TABLE assistant_mail_checks;
ALTER TABLE assistant_mail_cursor DROP COLUMN last_visit,DROP COLUMN observed_until,DROP COLUMN subscription,
 DROP COLUMN history_id,DROP COLUMN history_page,DROP COLUMN history_at,DROP COLUMN history_pages;
UPDATE assistant_mail_cursor SET since_at=now()-interval '24 hours',until_at=now(),page=NULL,ready_at=now() WHERE failures<6;
COMMIT;
