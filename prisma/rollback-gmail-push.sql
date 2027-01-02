BEGIN;
LOCK TABLE gmail_subscriptions,assistant_sync_outbox IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM gmail_subscriptions) OR EXISTS(SELECT FROM assistant_sync_outbox WHERE mail_id IS NOT NULL)
 THEN RAISE EXCEPTION 'Retain Gmail subscriptions and recovery receipts'; END IF;
END $$;
DROP FUNCTION record_mail_signal(text,text,text,timestamptz,text);
DROP VIEW gmail_authority,gmail_permissions;
ALTER TABLE assistant_sync_outbox DROP CONSTRAINT gmail_owner_fk, DROP CONSTRAINT gmail_shape,
 DROP COLUMN mail_watermark, DROP COLUMN mail_id;
DROP TABLE gmail_subscriptions;
DROP FUNCTION guard_mail_watch();
COMMIT;
