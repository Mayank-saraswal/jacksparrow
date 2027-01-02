BEGIN;
LOCK TABLE assistant_bulk_receipts,mail_snooze IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM assistant_bulk_receipts) OR EXISTS(SELECT FROM mail_snooze) THEN
   RAISE EXCEPTION 'Retain mail effect history';
 END IF;
END $$;
DROP TABLE assistant_bulk_receipts,mail_snooze;
DROP FUNCTION fence_snooze();
COMMIT;
