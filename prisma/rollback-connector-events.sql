BEGIN;
LOCK TABLE connector_subscriptions,connector_deliveries,assistant_sync_outbox IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM connector_subscriptions) OR EXISTS(SELECT FROM connector_deliveries)
 OR EXISTS(SELECT FROM assistant_sync_outbox WHERE subscription_id IS NOT NULL OR dispatch_until IS NOT NULL)
 THEN RAISE EXCEPTION 'Retain connector subscriptions and event receipts'; END IF;
END $$;
DROP FUNCTION record_connector_signal(text,text,text,bigint,text);
DROP VIEW connector_authority;
DROP FUNCTION connector_epoch(text);
DROP TABLE connector_deliveries;
DROP INDEX connector_due;
ALTER TABLE assistant_sync_outbox DROP COLUMN dispatch_until,DROP COLUMN change_kind,DROP COLUMN source_us,DROP COLUMN subscription_id;
DROP TABLE connector_subscriptions;
DROP FUNCTION connector_immutable();
COMMIT;
