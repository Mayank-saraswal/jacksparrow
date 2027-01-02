BEGIN;
-- Immutable operation/receipt bindings. Deletion still follows existing
-- subscription retirement and privacy cascades. No changes to other lanes.
CREATE FUNCTION guard_slack_signal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.state<>'signal' OR NEW.state NOT IN ('applied','revoked','obsolete') OR
    (to_jsonb(NEW)-ARRAY['state','applied_at']) IS DISTINCT FROM
    (to_jsonb(OLD)-ARRAY['state','applied_at'])
 THEN RAISE EXCEPTION 'Immutable Slack revision'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER slack_terminal BEFORE UPDATE ON assistant_sync_outbox
 FOR EACH ROW WHEN (OLD.subscription_id IS NOT NULL OR NEW.subscription_id IS NOT NULL)
 EXECUTE FUNCTION guard_slack_signal();
CREATE FUNCTION guard_slack_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (SELECT FROM assistant_sync_outbox WHERE id IN (OLD.operation, NEW.operation)
            AND subscription_id IS NOT NULL)
 THEN RAISE EXCEPTION 'Immutable Slack delivery'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER slack_transport BEFORE UPDATE ON connector_deliveries
 FOR EACH ROW EXECUTE FUNCTION guard_slack_delivery();
CREATE INDEX slack_ready ON assistant_sync_outbox(subscription_id,due_at,id)
 WHERE state='signal';
-- Lock one route, then validate each item against that exact live grant.
-- Sort receipt keys before unique-index acquisition across subscriptions.
-- Every accepted transport (including a new ID for a known operation)
-- counts once. Only retry of an already recorded transport is free.
CREATE FUNCTION record_slack_batch(r text, deliveries text[], resources text[], versions bigint[], kinds text[])
 RETURNS text[] LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public SET lock_timeout='450ms' AS $$
DECLARE
 g connector_authority; answers text[]; i int; total int:=cardinality(deliveries);
 used int:=0; operation_key text; proof text; known record; fresh boolean;
BEGIN
 IF total IS NULL OR total NOT BETWEEN 1 AND 6 OR cardinality(resources) IS DISTINCT FROM total
 OR cardinality(versions) IS DISTINCT FROM total OR cardinality(kinds) IS DISTINCT FROM total
 OR array_ndims(deliveries) IS DISTINCT FROM 1 OR array_lower(deliveries,1) IS DISTINCT FROM 1
 OR array_ndims(resources) IS DISTINCT FROM 1 OR array_lower(resources,1) IS DISTINCT FROM 1
 OR array_ndims(versions) IS DISTINCT FROM 1 OR array_lower(versions,1) IS DISTINCT FROM 1
 OR array_ndims(kinds) IS DISTINCT FROM 1 OR array_lower(kinds,1) IS DISTINCT FROM 1
 OR r IS NULL OR r !~ '^[0-9a-f]{64}$'
 THEN RAISE EXCEPTION 'Invalid Slack batch'; END IF;
 PERFORM 1 FROM connector_subscriptions s JOIN memberships m ON m.id=s.member_id
 JOIN users u ON s.owner_id=u.id JOIN corsair_accounts a ON a.id=s.account_id
 JOIN corsair_integrations j ON j.id=a.integration_id
 WHERE s.route=r FOR NO KEY UPDATE OF s FOR SHARE OF m,u,a,j;
 IF NOT FOUND THEN RETURN array_fill('unbound'::text,ARRAY[total]); END IF;
 SELECT * INTO g FROM connector_authority WHERE route=r;
 IF NOT FOUND THEN RETURN array_fill('unbound'::text,ARRAY[total]); END IF;

 answers:=array_fill('invalid'::text,ARRAY[total]);
 FOR i IN SELECT n FROM generate_series(1,total) AS x(n) ORDER BY deliveries[n] COLLATE "C",n LOOP
   IF deliveries[i] IS NULL OR deliveries[i] !~ '^[0-9a-f]{64}$' OR resources[i] IS NULL
   OR resources[i] !~ '^[0-9a-f]{64}$' OR versions[i] IS NULL OR kinds[i] IS NULL
   OR kinds[i] NOT IN ('new','edit','remove') OR versions[i]>extract(epoch FROM clock_timestamp())*1000000+5000000
   THEN CONTINUE; END IF;
   IF versions[i]<extract(epoch FROM g.starts)*1000000 OR versions[i]>=extract(epoch FROM g.expires)*1000000
   THEN answers[i]:='unbound'; CONTINUE; END IF;
   operation_key:=encode(sha256(convert_to(array_to_json(ARRAY['change/v1',g.id,resources[i],versions[i]::text])::text,'UTF8')),'hex');
   proof:=encode(sha256(convert_to(array_to_json(ARRAY['signal/v1',operation_key,kinds[i]])::text,'UTF8')),'hex');
   SELECT o.id,o.revision INTO known FROM connector_deliveries d
   JOIN assistant_sync_outbox o ON o.id=d.operation WHERE d.id=deliveries[i];
   IF FOUND THEN
     answers[i]:=CASE WHEN known.id=operation_key AND known.revision=proof THEN 'duplicate' ELSE 'conflict' END;
     CONTINUE;
   END IF;
   IF g.received+used>=4096 THEN
     answers[i]:=CASE WHEN EXISTS (SELECT FROM assistant_sync_outbox WHERE id=operation_key AND revision<>proof)
                      THEN 'conflict' ELSE 'full' END;
     CONTINUE;
   END IF;
   BEGIN
     INSERT INTO assistant_sync_outbox(id,account_id,entity,revision,plugin,subscription_id,source_us,change_kind,state)
     VALUES(operation_key,g.account_id,resources[i],proof,'slack',g.id,versions[i],kinds[i],'signal')
     ON CONFLICT(id) DO NOTHING;
     fresh:=FOUND;
     IF NOT fresh AND NOT EXISTS(SELECT FROM assistant_sync_outbox WHERE id=operation_key AND revision=proof)
     THEN answers[i]:='conflict'; CONTINUE; END IF;
     INSERT INTO connector_deliveries(id,operation) VALUES(deliveries[i],operation_key);
     used:=used+1;
     answers[i]:=CASE WHEN fresh THEN 'accepted' ELSE 'duplicate' END;
   EXCEPTION
     -- A simultaneous winner on another route rolls back only this insert.
     WHEN unique_violation THEN answers[i]:='conflict';
   END;
 END LOOP;
 IF used>0 THEN
   UPDATE connector_subscriptions SET received=received+used WHERE id=g.id AND expires>clock_timestamp();
   IF NOT FOUND THEN RAISE EXCEPTION 'Expired grant' USING ERRCODE='P0411'; END IF;
 END IF;
 -- Re-read authority after writes. The earlier locks cannot cover an
 -- account inserted after admission. Roll back every provisional success.
 IF NOT EXISTS(SELECT FROM connector_authority WHERE id=g.id)
 THEN RAISE EXCEPTION 'Changed consent' USING ERRCODE='P0411'; END IF;
 RETURN answers;
EXCEPTION
 WHEN SQLSTATE 'P0411' THEN RETURN array_fill('unbound'::text,ARRAY[total]);
 WHEN lock_not_available THEN RETURN array_fill('busy'::text,ARRAY[total]);
END $$;

CREATE OR REPLACE FUNCTION record_connector_signal(r text,delivery text,resource text,seq bigint,op text)
 RETURNS text LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 SELECT (record_slack_batch(r,ARRAY[delivery],ARRAY[resource],ARRAY[seq],ARRAY[op]))[1]
$$;
COMMIT;
