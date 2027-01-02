BEGIN;
-- No legacy callbacks or existing OAuth grants are enrolled. This first
-- contract reserves a mailbox for ONE private, in-app reply watch.
CREATE TABLE gmail_subscriptions (
 id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
 owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 account_id text NOT NULL REFERENCES corsair_accounts(id) ON DELETE CASCADE,
 task_id text NOT NULL REFERENCES assistant_tasks(id) ON DELETE CASCADE,
 task_version int NOT NULL, grant_hash bytea NOT NULL,
 route text NOT NULL CHECK(route ~ '^[0-9a-f]{64}$'),
 policy text NOT NULL CHECK(policy ~ '^[0-9a-f]{64}$'),
 allow_resync boolean NOT NULL, starts timestamptz NOT NULL, expires timestamptz NOT NULL,
 renew_at timestamptz NOT NULL, renewal int NOT NULL DEFAULT 0,
 watch_history text NOT NULL, history_id text NOT NULL,
 step text NOT NULL DEFAULT 'gmail.history/v1', version int NOT NULL DEFAULT 0,
 phase text NOT NULL DEFAULT 'history' CHECK(phase IN ('history','baseline','thread','review','revoked','complete')),
 ready_at timestamptz NOT NULL DEFAULT now(), lease_until timestamptz, served timestamptz,
 attempts int NOT NULL DEFAULT 0, reason text, checked_at timestamptz,
 received int NOT NULL DEFAULT 0 CHECK(received BETWEEN 0 AND 4096),
 page text CHECK(length(page) BETWEEN 1 AND 2048),
 visited text[] NOT NULL DEFAULT '{}' CHECK(cardinality(visited)<=12),
 candidates text[] NOT NULL DEFAULT '{}' CHECK(cardinality(candidates)<=256),
 last_record text, pending text, resetting boolean NOT NULL DEFAULT false,
 CHECK(expires>starts AND expires<=starts+interval '7 days' AND renew_at<=expires),
 CHECK(history_id ~ '^[1-9][0-9]{0,19}$' AND history_id::numeric<=18446744073709551615),
 CHECK(watch_history ~ '^[1-9][0-9]{0,19}$' AND watch_history::numeric<=18446744073709551615),
 UNIQUE(id,account_id)
);
CREATE UNIQUE INDEX gmail_route ON gmail_subscriptions(route) WHERE phase NOT IN ('revoked','complete');
CREATE UNIQUE INDEX gmail_account ON gmail_subscriptions(account_id) WHERE phase NOT IN ('revoked','complete');
CREATE INDEX gmail_due ON gmail_subscriptions(ready_at,id) WHERE phase IN ('history','baseline','thread');
CREATE INDEX gmail_task ON gmail_subscriptions(task_id);
CREATE INDEX gmail_owner ON gmail_subscriptions(owner_id);
CREATE INDEX gmail_expiry ON gmail_subscriptions(expires,id);
CREATE FUNCTION guard_mail_watch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (NEW.id,NEW.route,NEW.policy,NEW.owner_id,NEW.account_id,NEW.task_id,NEW.task_version,NEW.grant_hash,NEW.starts,NEW.allow_resync,NEW.step)
 IS DISTINCT FROM
 (OLD.id,OLD.route,OLD.policy,OLD.owner_id,OLD.account_id,OLD.task_id,OLD.task_version,OLD.grant_hash,OLD.starts,OLD.allow_resync,OLD.step)
 OR OLD.phase IN ('revoked','complete') OR NEW.history_id::numeric<OLD.history_id::numeric
 OR NEW.watch_history::numeric<OLD.watch_history::numeric OR NEW.received<OLD.received
 OR NEW.version<OLD.version OR NEW.renewal<OLD.renewal OR NEW.expires<OLD.expires
 THEN RAISE EXCEPTION 'Replace stale Gmail watch'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER gmail_revision BEFORE UPDATE ON gmail_subscriptions FOR EACH ROW EXECUTE FUNCTION guard_mail_watch();
-- Reuse the normalized outbox and transport ledger. No Gmail resources,
-- display addresses, subjects, access tokens or raw messages are queued.
ALTER TABLE assistant_sync_outbox ADD COLUMN mail_id text, ADD COLUMN mail_watermark text,
 ADD CONSTRAINT gmail_owner_fk FOREIGN KEY(mail_id,account_id) REFERENCES gmail_subscriptions(id,account_id) ON DELETE CASCADE,
 ADD CONSTRAINT gmail_shape CHECK(
 (mail_id IS NULL AND mail_watermark IS NULL AND state NOT IN ('mail_hint','mail_checked','mail_revoked'))
 OR (mail_id IS NOT NULL AND mail_watermark IS NOT NULL AND mail_watermark ~ '^[1-9][0-9]{0,19}$'
 AND mail_watermark::numeric<=18446744073709551615 AND plugin='gmail' AND subscription_id IS NULL
 AND dispatch_until IS NULL AND repair_at IS NULL AND calendar_at IS NULL
 AND state IN ('mail_hint','mail_checked','mail_revoked') AND (state='mail_checked')=(applied_at IS NOT NULL)));
CREATE UNIQUE INDEX gmail_signal_once ON assistant_sync_outbox(mail_id,mail_watermark) WHERE mail_id IS NOT NULL;
-- Snapshot includes local row epochs. Even a same-id reconnect or timestamp
-- reuse invalidates the grant. A logical restore requires re-enrollment.
CREATE VIEW gmail_permissions AS
 SELECT t.id AS task_id,t.version AS task_version,t.user_id AS owner_id,a.id AS account_id,
 gmail_watch_key(a) AS binding,a.updated_at AS account_at,t.scope->>'threadId' AS thread,
 t.scope->>'sender' AS sender,t.conversation_id,t."expiresAt" AS deadline,
 sha256(convert_to(jsonb_build_array(t.id,t.xmin::text,t.version,t.conversation_id,c.created_at,
 t.scope,u.deletion_version,a.id,a.xmin::text,i.id,i.xmin::text)::text,'UTF8')) AS grant_hash
 FROM assistant_tasks t JOIN users u ON t.user_id=u.id
 JOIN chat_conversations c ON c.id=t.conversation_id AND c.user_id=u.id AND c.workspace IS NULL
 JOIN corsair_accounts a ON a.tenant_id=u.id JOIN corsair_integrations i ON i.id=a.integration_id AND i.name='gmail'
 WHERE t.workspace IS NULL AND t.kind='reply' AND t.state='waiting_for_event' AND NOT t.paused
 AND u.deletion_scheduled_at IS NULL AND t."expiresAt">clock_timestamp()
 AND privacy_valid(u.id,NULL,t."createdAt") AND privacy_valid(u.id,NULL,c.created_at)
 AND c.id !~ '^(bot|tg|wa)-' AND c.title NOT LIKE 'channel:%' AND NOT EXISTS(SELECT FROM bot_rooms b WHERE b.id=c.id)
 AND t.scope->>'account'=gmail_watch_key(a) AND t.scope->>'threadId' ~ '^[A-Za-z0-9_-]{1,160}$'
 AND NOT EXISTS(SELECT FROM corsair_accounts b JOIN corsair_integrations j ON j.id=b.integration_id
  WHERE b.tenant_id=u.id AND j.name='gmail' AND b.id<>a.id)
 AND NOT EXISTS(SELECT FROM assistant_tasks q WHERE q.user_id=u.id AND q.kind='routine'
  AND q.scope#>>'{test,spec,trigger}'='after_reply' AND q.scope#>>'{test,spec,watchId}'=t.id
  AND q.state='waiting_for_event' AND q."expiresAt">clock_timestamp());
CREATE VIEW gmail_authority AS
 SELECT s.*,p.binding,p.thread,p.sender,p.account_at,p.conversation_id
 -- Scope by the requested binding before computing row epochs. The
 -- correlated OFFSET 0 is intentional. PostgreSQL otherwise flattens the
 -- view and may evaluate every owner for one prepared route lookup.
 FROM gmail_subscriptions s JOIN LATERAL (
  SELECT m.binding,m.thread,m.sender,m.account_at,m.conversation_id
  FROM gmail_permissions m WHERE m.task_id=s.task_id AND m.task_version=s.task_version
    AND m.account_id=s.account_id AND m.owner_id=s.owner_id AND m.grant_hash=s.grant_hash
  OFFSET 0
 ) p ON true
 WHERE s.starts<=clock_timestamp() AND s.expires>clock_timestamp() AND s.phase IN ('history','baseline','thread')
 AND s.step='gmail.history/v1';
CREATE FUNCTION record_mail_signal(r text,delivery text,seq text,published timestamptz,expected text)
 RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public SET lock_timeout='450ms' AS $$
DECLARE g gmail_authority; op text; known text; fresh boolean; seen boolean;
BEGIN
 IF r IS NULL OR delivery IS NULL OR seq IS NULL OR published IS NULL OR r !~ '^[0-9a-f]{64}$'
 OR delivery !~ '^[0-9a-f]{64}$' OR seq !~ '^[1-9][0-9]{0,19}$' OR seq::numeric>18446744073709551615
 OR published>clock_timestamp()+interval '5 seconds' THEN RETURN 'invalid'; END IF;
 -- A lost ACK may be retried after completion. An exact authenticated
 -- transport receipt is enough to ACK, never enough to schedule new work.
 IF EXISTS(SELECT FROM connector_deliveries d JOIN assistant_sync_outbox o ON o.id=d.operation
  JOIN gmail_subscriptions s ON s.id=o.mail_id
  WHERE d.id=delivery AND o.mail_watermark=seq AND s.route=r AND published>=s.starts AND published<s.expires)
 THEN RETURN 'duplicate'; END IF;
 PERFORM 1 FROM gmail_subscriptions s JOIN assistant_tasks t ON t.id=s.task_id
 JOIN users u ON s.owner_id=u.id JOIN corsair_accounts a ON a.id=s.account_id
 JOIN corsair_integrations i ON i.id=a.integration_id JOIN chat_conversations c ON c.id=t.conversation_id
 WHERE s.route=r AND s.id=expected AND s.phase IN ('history','baseline','thread') FOR UPDATE OF s FOR SHARE OF t,u,a,i,c;
 IF NOT FOUND THEN RETURN 'unbound'; END IF;
 SELECT * INTO g FROM gmail_authority WHERE id=expected AND route=r AND published>=starts AND published<expires;
 IF NOT FOUND THEN RETURN 'unbound'; END IF;
 op:=encode(sha256(convert_to(array_to_json(ARRAY['gmail.hint/v1',g.id,seq])::text,'UTF8')),'hex');
 SELECT operation INTO known FROM connector_deliveries WHERE id=delivery;
 IF FOUND THEN RETURN CASE WHEN known=op THEN 'duplicate' ELSE 'conflict' END; END IF;
 IF g.received>=4096 THEN RETURN 'full'; END IF;
 seen:=seq::numeric<=g.history_id::numeric;
 INSERT INTO assistant_sync_outbox(id,account_id,entity,revision,plugin,mail_id,mail_watermark,state,applied_at)
 VALUES(op,g.account_id,r,op,'gmail',g.id,seq,CASE WHEN seen THEN 'mail_checked' ELSE 'mail_hint' END,
   CASE WHEN seen THEN clock_timestamp() END) ON CONFLICT(id) DO NOTHING;
 fresh:=FOUND;
 INSERT INTO connector_deliveries VALUES(delivery,op);
 -- A hint cannot outrun a lease, retry delay or the check cadence floor.
 UPDATE gmail_subscriptions SET received=received+1,
 ready_at=CASE WHEN fresh AND NOT seen AND attempts=0 AND lease_until IS NULL
 THEN least(ready_at,greatest(clock_timestamp(),checked_at+interval '1 minute')) ELSE ready_at END WHERE id=g.id;
 RETURN CASE WHEN fresh THEN 'accepted' ELSE 'duplicate' END;
EXCEPTION WHEN unique_violation THEN RETURN 'conflict';
END $$;
COMMIT;
