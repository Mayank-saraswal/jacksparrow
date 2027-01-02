BEGIN;
-- Test enrollment only. Retain spent random authentication identities
-- independently of account deletion. Never store the bearer or webhook body.
CREATE TABLE connector_nonces (id text PRIMARY KEY CHECK(id ~ '^[0-9a-f]{64}$'));
CREATE TABLE connector_reads (
 id text PRIMARY KEY CHECK(id ~ '^[0-9a-f]{64}$'),
 owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 account_id text NOT NULL REFERENCES corsair_accounts(id) ON DELETE CASCADE,
 plugin text NOT NULL CHECK(plugin IN ('googlecalendar','github','outlook')),
 grant_hash bytea NOT NULL, allow_reset boolean NOT NULL,
 expires timestamptz NOT NULL, starts timestamptz NOT NULL DEFAULT clock_timestamp(),
 step text NOT NULL DEFAULT 'connector.read/v1',
 phase text NOT NULL DEFAULT 'active' CHECK(phase IN ('active','held','revoked')),
 version int NOT NULL DEFAULT 0, attempts int NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 4),
 ready_at timestamptz NOT NULL DEFAULT now(), served timestamptz, lease_until timestamptz,
 deliveries int NOT NULL DEFAULT 0 CHECK(deliveries BETWEEN 0 AND 8192),
 received int NOT NULL DEFAULT 0 CHECK(received BETWEEN 0 AND 4096),
 applied int NOT NULL DEFAULT 0, boundary int,
 position text CHECK(length(position) BETWEEN 1 AND 2048),
 page text CHECK(length(page) BETWEEN 1 AND 2048),
 visited text[] NOT NULL DEFAULT '{}' CHECK(cardinality(visited)<=3),
 resetting boolean NOT NULL DEFAULT false, checked_at timestamptz,
 checkpoint text CHECK(checkpoint ~ '^[0-9a-f]{64}$'),
 staged text CHECK(staged ~ '^[0-9a-f]{64}$'), reason text,
 CHECK(expires>starts AND expires<=starts+interval '7 days'),
 CHECK(applied BETWEEN 0 AND received AND deliveries>=received AND (boundary IS NULL OR boundary BETWEEN applied AND received)),
 CHECK(NOT resetting OR (allow_reset AND position IS NULL AND checkpoint IS NULL)),
 UNIQUE(id,account_id,plugin)
);
CREATE UNIQUE INDEX connector_one_read ON connector_reads(account_id) WHERE phase!='revoked';
CREATE INDEX connector_read_due ON connector_reads(ready_at,id) WHERE phase='active';
CREATE INDEX connector_read_owner ON connector_reads(owner_id);
CREATE INDEX connector_read_expiry ON connector_reads(expires,id);
CREATE FUNCTION guard_connector_read() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (NEW.id,NEW.owner_id,NEW.account_id,NEW.plugin,NEW.grant_hash,NEW.allow_reset,NEW.starts,NEW.expires,NEW.step)
 IS DISTINCT FROM
 (OLD.id,OLD.owner_id,OLD.account_id,OLD.plugin,OLD.grant_hash,OLD.allow_reset,OLD.starts,OLD.expires,OLD.step)
 OR OLD.phase='revoked' OR (OLD.phase='held' AND NEW.phase!='revoked')
 OR NEW.version<OLD.version OR NEW.received<OLD.received OR NEW.applied<OLD.applied OR NEW.deliveries<OLD.deliveries
 THEN RAISE EXCEPTION 'Replace stale read grant'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER connector_revision BEFORE UPDATE ON connector_reads FOR EACH ROW EXECUTE FUNCTION guard_connector_read();

CREATE VIEW connector_permissions AS
 SELECT u.id owner_id,a.id account_id,i.name plugin,
 sha256(convert_to(jsonb_build_array(u.id,u.deletion_version,a.id,a.xmin::text,i.id,i.xmin::text)::text,'UTF8')) grant_hash
 FROM users u JOIN corsair_accounts a ON a.tenant_id=u.id JOIN corsair_integrations i ON i.id=a.integration_id
 WHERE u.id NOT LIKE 'org:%' AND u.deletion_scheduled_at IS NULL AND privacy_open(u.id)
 AND NOT EXISTS(SELECT FROM corsair_accounts b JOIN corsair_integrations j ON j.id=b.integration_id
 WHERE b.tenant_id=u.id AND j.name=i.name AND b.id<>a.id);
CREATE VIEW connector_read_access AS
 SELECT r.* FROM connector_reads r JOIN connector_permissions p USING(owner_id,account_id,plugin,grant_hash)
 WHERE r.starts<=clock_timestamp() AND r.expires>clock_timestamp() AND privacy_valid(r.owner_id,NULL,r.starts);

ALTER TABLE assistant_sync_outbox ADD COLUMN feed_id text, ADD COLUMN feed_ordinal int, ADD COLUMN feed_proof text,
 ADD CONSTRAINT connector_read_fk FOREIGN KEY(feed_id,account_id,plugin) REFERENCES connector_reads(id,account_id,plugin) ON DELETE CASCADE,
 ADD CONSTRAINT connector_read_shape CHECK(
 (feed_id IS NULL AND feed_ordinal IS NULL AND feed_proof IS NULL AND state NOT IN ('feed_waiting','feed_checked','feed_revoked'))
 OR (feed_id IS NOT NULL AND feed_ordinal IS NOT NULL AND feed_ordinal BETWEEN 1 AND 4096
 AND dispatch_until IS NULL AND repair_at IS NULL AND calendar_at IS NULL
 AND state IN ('feed_waiting','feed_checked','feed_revoked') AND (state='feed_checked')=(applied_at IS NOT NULL)
 AND (state='feed_checked')=(feed_proof IS NOT NULL) AND (feed_proof IS NULL OR feed_proof ~ '^[0-9a-f]{64}$')));
CREATE UNIQUE INDEX connector_read_once ON assistant_sync_outbox(feed_id,feed_ordinal) WHERE feed_id IS NOT NULL;
CREATE FUNCTION guard_connector_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.feed_id IS NULL OR OLD.state!='feed_waiting' OR NEW.state NOT IN ('feed_checked','feed_revoked')
 OR (OLD.id,OLD.feed_id,OLD.feed_ordinal,OLD.account_id,OLD.plugin,OLD.entity,OLD.revision)
 IS DISTINCT FROM (NEW.id,NEW.feed_id,NEW.feed_ordinal,NEW.account_id,NEW.plugin,NEW.entity,NEW.revision)
 THEN RAISE EXCEPTION 'Immutable read receipt'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER connector_receipt_fence BEFORE UPDATE ON assistant_sync_outbox
 FOR EACH ROW WHEN (OLD.feed_id IS NOT NULL OR NEW.feed_id IS NOT NULL) EXECUTE FUNCTION guard_connector_receipt();
COMMIT;
