BEGIN;
LOCK TABLE connector_reads,connector_nonces,assistant_sync_outbox IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM connector_reads) OR EXISTS(SELECT FROM connector_nonces)
 OR EXISTS(SELECT FROM assistant_sync_outbox WHERE feed_id IS NOT NULL)
 THEN RAISE EXCEPTION 'Retain scoped grant nonces and read receipts'; END IF;
END $$;
DROP TRIGGER connector_receipt_fence ON assistant_sync_outbox;
DROP FUNCTION guard_connector_receipt();
ALTER TABLE assistant_sync_outbox DROP CONSTRAINT connector_read_fk, DROP CONSTRAINT connector_read_shape,
 DROP COLUMN feed_id, DROP COLUMN feed_ordinal, DROP COLUMN feed_proof;
DROP VIEW connector_read_access,connector_permissions;
DROP TABLE connector_reads,connector_nonces;
DROP FUNCTION guard_connector_read();
COMMIT;
