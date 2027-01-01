BEGIN;
-- No imported grants. A trusted enrollment must bind the exact Slack
-- installation and channel to one consenting workspace administrator.
CREATE TABLE connector_subscriptions (
 id text PRIMARY KEY DEFAULT gen_random_uuid()::text
 CHECK(id ~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'),
 route text NOT NULL UNIQUE CHECK(route ~ '^[0-9a-f]{64}$'),
 account_id text NOT NULL REFERENCES corsair_accounts(id) ON DELETE CASCADE,
 member_id text NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
 owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 audience uuid NOT NULL, owner_epoch uuid NOT NULL, grant_hash bytea NOT NULL,
 profile text NOT NULL CHECK(profile='slack.channel.activity/v1'),
 starts timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires timestamptz NOT NULL, CHECK(expires>starts AND expires<=starts+interval '30 days'),
 received int NOT NULL DEFAULT 0 CHECK(received BETWEEN 0 AND 4096),
 served timestamptz, watermark bigint,
 UNIQUE(id,account_id)
);
CREATE INDEX connector_expiry ON connector_subscriptions(expires,id);
CREATE INDEX connector_member ON connector_subscriptions(member_id,id);
CREATE INDEX connector_owner ON connector_subscriptions(owner_id);
-- A change of filter, destination, expiry, grant or audience requires fresh
-- consent and a new id. Old queued work must never follow a new subscriber.
CREATE FUNCTION connector_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (to_jsonb(NEW)-ARRAY['received','served','watermark']) IS DISTINCT FROM
    (to_jsonb(OLD)-ARRAY['received','served','watermark']) OR
    NEW.received<OLD.received OR (OLD.watermark IS NOT NULL AND (NEW.watermark IS NULL OR NEW.watermark<OLD.watermark))
 THEN RAISE EXCEPTION 'Replace connector subscription with fresh consent'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER connector_revision BEFORE UPDATE ON connector_subscriptions FOR EACH ROW EXECUTE FUNCTION connector_immutable();
-- This lane never calls publishSync, embedding, model tools or provider APIs.
-- The event key is independent of the transport delivery ID.
ALTER TABLE assistant_sync_outbox
 -- Existing dispatches have no authenticated producer marker. Preserve
 -- their receipts, but never republish or consume a legacy envelope.
 ADD COLUMN dispatch_until timestamptz,
 ADD COLUMN subscription_id text,
 ADD COLUMN source_us bigint,
 ADD COLUMN change_kind text,
 ADD CONSTRAINT connector_owner FOREIGN KEY(subscription_id,account_id)
 REFERENCES connector_subscriptions(id,account_id) ON DELETE CASCADE,
 ADD CONSTRAINT connector_shape CHECK (
   (subscription_id IS NULL AND change_kind IS NULL AND source_us IS NULL AND state NOT IN ('signal','applied','obsolete','revoked'))
   OR (subscription_id IS NOT NULL AND dispatch_until IS NULL AND plugin='slack' AND source_us IS NOT NULL AND source_us>0
       AND change_kind IS NOT NULL AND change_kind IN ('new','edit','remove')
       AND state IN ('signal','applied','obsolete','revoked') AND (state='applied')=(applied_at IS NOT NULL)
       AND repair_at IS NULL AND calendar_at IS NULL));
CREATE INDEX connector_due ON assistant_sync_outbox(account_id,due_at,id) WHERE state='signal';
CREATE UNIQUE INDEX connector_revision_once ON assistant_sync_outbox(subscription_id,entity,source_us)
 WHERE subscription_id IS NOT NULL;
CREATE TABLE connector_deliveries (
 id text PRIMARY KEY CHECK(id ~ '^[0-9a-f]{64}$'),
 operation text NOT NULL REFERENCES assistant_sync_outbox(id) ON DELETE CASCADE
);
CREATE INDEX connector_receipt ON connector_deliveries(operation);
-- Live database authority. The caller additionally locks these base rows
-- before accepting or projecting an event. A stale grant is never renewed here.
-- This fingerprint is deliberately local to this database. Rebinding,
-- token refresh, configuration rotation or logical restore requires consent.
CREATE FUNCTION connector_epoch(acct text) RETURNS bytea LANGUAGE sql STABLE
 SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 SELECT sha256(convert_to(jsonb_build_array(
   a.tenant_id,a.id,a.xmin::text,i.id,i.xmin::text,
   encode(intent_grant(a.tenant_id,NULL,'slack'),'hex'))::text,'UTF8'))
 FROM corsair_accounts a JOIN corsair_integrations i ON i.id=a.integration_id
 WHERE a.id=acct AND i.name='slack' AND NOT EXISTS (
   SELECT FROM corsair_accounts b JOIN corsair_integrations j ON j.id=b.integration_id
   WHERE b.tenant_id=a.tenant_id AND j.name=i.name AND b.id<>a.id)
$$;
CREATE VIEW connector_authority AS
 SELECT s.id, s.account_id, s.route, s.starts, s.expires, s.received, s.watermark,
 m.org_id,m.user_id,s.member_id
 FROM connector_subscriptions s
 JOIN memberships m ON m.id=s.member_id AND m.access_key=s.audience AND m.role='admin'
 JOIN users u ON u.id=m.user_id AND s.owner_id=u.id AND u.deletion_version=s.owner_epoch
 JOIN corsair_accounts a ON a.id=s.account_id AND a.tenant_id='org:'||m.org_id
 JOIN corsair_integrations i ON a.integration_id=i.id AND i.name='slack'
 WHERE privacy_valid(m.user_id,m.org_id,s.starts) AND u.deletion_scheduled_at IS NULL
 AND s.grant_hash=connector_epoch(a.id)
 AND s.starts<=clock_timestamp() AND s.expires>clock_timestamp();
-- This function performs one bounded local transaction per delivery. The
-- subscription lock serializes its counter and consent with the sweep.
-- Signature verification is the server adapter's responsibility.
CREATE FUNCTION record_connector_signal(r text,delivery text,resource text,seq bigint,op text)
 RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public SET lock_timeout='450ms' AS $$
DECLARE grant_row connector_authority; operation_key text; proof text; known record; fresh boolean;
BEGIN
 IF r IS NULL OR delivery IS NULL OR resource IS NULL OR seq IS NULL OR op IS NULL OR
    r !~ '^[0-9a-f]{64}$' OR delivery !~ '^[0-9a-f]{64}$' OR resource !~ '^[0-9a-f]{64}$'
    OR op NOT IN ('new','edit','remove') OR seq>extract(epoch FROM clock_timestamp())*1000000+5000000
 THEN RETURN 'invalid'; END IF;
 PERFORM 1 FROM connector_subscriptions s JOIN memberships m ON m.id=s.member_id
 JOIN users u ON s.owner_id=u.id JOIN corsair_accounts a ON a.id=s.account_id
 JOIN corsair_integrations i ON i.id=a.integration_id
 WHERE s.route=r FOR UPDATE OF s FOR SHARE OF m,u,a,i;
 IF NOT FOUND THEN RETURN 'unbound'; END IF;
 SELECT * INTO grant_row FROM connector_authority
 WHERE route=r AND seq>=extract(epoch FROM starts)*1000000 AND seq<extract(epoch FROM expires)*1000000;
 IF NOT FOUND THEN RETURN 'unbound'; END IF;
 operation_key:=encode(sha256(convert_to(array_to_json(ARRAY['change/v1',grant_row.id,resource,seq::text])::text,'UTF8')),'hex');
 proof:=encode(sha256(convert_to(array_to_json(ARRAY['signal/v1',operation_key,op])::text,'UTF8')),'hex');
 SELECT o.id,o.revision INTO known FROM connector_deliveries d
 JOIN assistant_sync_outbox o ON o.id=d.operation WHERE d.id=delivery;
 IF FOUND THEN
   RETURN CASE WHEN known.id=operation_key AND known.revision=proof THEN 'duplicate' ELSE 'conflict' END;
 END IF;
 IF grant_row.received>=4096 THEN RETURN 'full'; END IF;
 INSERT INTO assistant_sync_outbox(id,account_id,entity,revision,plugin,subscription_id,source_us,change_kind,state)
 VALUES(operation_key,grant_row.account_id,resource,proof,'slack',grant_row.id,seq,op,'signal')
 ON CONFLICT(id) DO NOTHING;
 fresh:=FOUND;
 IF NOT fresh AND NOT EXISTS(SELECT FROM assistant_sync_outbox o WHERE o.id=operation_key AND o.revision=proof)
 THEN RETURN 'conflict'; END IF;
 -- A cross-subscription race on a delivery must roll back its outbox insert.
 INSERT INTO connector_deliveries(id,operation) VALUES(delivery,operation_key);
 UPDATE connector_subscriptions SET received=received+1
 WHERE id=grant_row.id AND expires>clock_timestamp();
 IF NOT FOUND THEN RAISE EXCEPTION 'Expired consent'; END IF;
 RETURN CASE WHEN fresh THEN 'accepted' ELSE 'duplicate' END;
EXCEPTION
 WHEN unique_violation THEN RETURN 'conflict';
 WHEN lock_not_available THEN RETURN 'busy';
END $$;
COMMIT;
