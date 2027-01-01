BEGIN;
-- One account lease, a separate last-known subscription and a bounded
-- checkpoint for each explicit watch. The legacy page is never a history ID.
ALTER TABLE assistant_mail_cursor
 ADD COLUMN last_visit timestamptz, ADD COLUMN observed_until timestamptz,
 ADD COLUMN subscription bigint NOT NULL DEFAULT 0, ADD COLUMN history_id text,
 ADD COLUMN history_page text, ADD COLUMN history_at timestamptz,
 ADD COLUMN history_pages int NOT NULL DEFAULT 0;
CREATE TABLE assistant_mail_checks (
 id text PRIMARY KEY REFERENCES assistant_tasks(id) ON DELETE CASCADE,
 account_id text NOT NULL REFERENCES corsair_accounts(id) ON DELETE CASCADE,
 task_version int NOT NULL, checked_at timestamptz, ready_at timestamptz NOT NULL DEFAULT now(),
 failures int NOT NULL DEFAULT 0, reason text, position int NOT NULL DEFAULT 0, batch text
);
CREATE INDEX mail_check_due ON assistant_mail_checks(account_id,ready_at,id);
CREATE INDEX reply_pending ON assistant_tasks(user_id,"createdAt",id)
 WHERE kind='reply' AND state='waiting_for_event' AND NOT paused;
CREATE INDEX mail_visit ON assistant_mail_cursor(last_visit,account_id);

-- The Gmail variant of agent/binding.ts accountKey, including grant time.
-- Use this at claim and delivery as well as checking the connection in JS.
CREATE FUNCTION gmail_watch_key(a corsair_accounts) RETURNS text LANGUAGE sql STABLE AS $$
 SELECT 'gmail · '||right(a.id,6)||'|'||encode(sha256(convert_to(
 '['||to_json(a.tenant_id)::text||',"gmail",{"id":'||to_json(a.id)::text||',"updatedAt":"'||
 to_char(a.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')||'"}]','UTF8')),'hex')
$$;
-- Keep dispatch status independent of the effect-free consumer checkpoint.
ALTER TABLE assistant_sync_outbox ADD COLUMN repair_at timestamptz,
 ADD COLUMN repairs int NOT NULL DEFAULT 0, ADD COLUMN repair_reason text,
 ADD COLUMN applied_at timestamptz;
CREATE INDEX sync_repair_source ON assistant_sync_outbox(entity,revision);
CREATE INDEX mail_binding ON assistant_mail_cursor(binding);
CREATE INDEX reply_occurrence ON assistant_events(key);
CREATE INDEX sync_unapplied ON assistant_sync_outbox(repair_at,id)
 WHERE applied_at IS NULL AND repair_at IS NOT NULL;
-- Same text tuple, milliseconds and compact JSON array as syncRevision and hash.
CREATE FUNCTION feed_revision(e corsair_entities,a corsair_accounts) RETURNS text
 LANGUAGE sql STABLE AS $$
 SELECT encode(sha256(convert_to(array_to_json(ARRAY[a.tenant_id,a.id,
   to_char(a.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   e.id,e.version,to_char(e.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')])::text,'UTF8')),'hex')
$$;
CREATE FUNCTION capture_feed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE acct corsair_accounts; provider text; rev text;
BEGIN
 IF NEW.entity_type NOT IN ('messages','events') THEN RETURN NEW; END IF;
 SELECT * INTO acct FROM corsair_accounts WHERE id=NEW.account_id;
 IF acct.tenant_id IS NULL OR acct.tenant_id LIKE 'org:%' OR NOT privacy_open(acct.tenant_id)
    OR NOT EXISTS(SELECT FROM users WHERE id=acct.tenant_id) THEN RETURN NEW; END IF;
 SELECT name INTO provider FROM corsair_integrations WHERE id=acct.integration_id;
 IF (provider='gmail' AND NEW.entity_type='messages') OR
    (provider='googlecalendar' AND NEW.entity_type='events') THEN
  rev:=feed_revision(NEW,acct);
  INSERT INTO assistant_sync_outbox(id,account_id,entity,revision,plugin,state,repair_at)
  VALUES(encode(sha256(convert_to(array_to_json(ARRAY['sync',rev,provider])::text,'UTF8')),'hex'),
    acct.id,NEW.id,rev,provider,'cached',clock_timestamp()+interval '90 seconds')
  ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER capture_feed_revision AFTER INSERT OR UPDATE OF data,version,updated_at,account_id
 ON corsair_entities FOR EACH ROW EXECUTE FUNCTION capture_feed();
COMMIT;
