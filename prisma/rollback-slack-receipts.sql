BEGIN;
LOCK TABLE connector_subscriptions,assistant_sync_outbox,connector_deliveries IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM connector_subscriptions) OR EXISTS(SELECT FROM assistant_sync_outbox WHERE subscription_id IS NOT NULL)
 THEN RAISE EXCEPTION 'Retain Slack grants and receipts'; END IF;
END $$;
DROP INDEX slack_ready;
DROP TRIGGER slack_transport ON connector_deliveries;
DROP FUNCTION guard_slack_delivery();
DROP TRIGGER slack_terminal ON assistant_sync_outbox;
DROP FUNCTION guard_slack_signal();
CREATE OR REPLACE FUNCTION record_connector_signal(r text,delivery text,resource text,seq bigint,op text)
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
DROP FUNCTION record_slack_batch(text,text[],text[],bigint[],text[]);
COMMIT;
