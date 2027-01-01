-- The existing queue rows are the durable outbox. A dispatch lease can only
-- suppress a hint for its own version. It is never an execution grant.
ALTER TABLE assistant_intents ADD COLUMN wake_token uuid, ADD COLUMN wake_version int,
 ADD COLUMN wake_until timestamptz, ADD COLUMN wake_count smallint;
ALTER TABLE assistant_tasks ADD COLUMN wake_token uuid, ADD COLUMN wake_version int,
 ADD COLUMN wake_until timestamptz, ADD COLUMN wake_count smallint;
CREATE INDEX intents_active_owner ON assistant_intents(owner_id,lease_until)
 WHERE state IN ('queued','running');
CREATE INDEX intents_expiry ON assistant_intents(expires_at) WHERE state IN ('queued','running');

-- Bound new work if more than a full clock of already old conversation heads
-- is waiting. Replays must still succeed. No network or execution inside SQL.
CREATE FUNCTION turn_congested() RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM assistant_intents WHERE state='queued' AND available_at<now()-interval '4 minutes'
   AND expires_at>now() OFFSET 2999 LIMIT 1)
$$;

-- VOLATILE runs the checks in fresh READ COMMITTED snapshots after each
-- advisory lock, even on pooled connections. Preserve order 511 then 513.
CREATE FUNCTION admit_direct(k text, actor text, prior_room text, new_room text, caption text, fingerprint text, payload jsonb)
 RETURNS TABLE(code int,room text) LANGUAGE plpgsql VOLATILE AS $$
DECLARE prior assistant_intents%ROWTYPE; tomb assistant_replays%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(k,511));
 SELECT * INTO prior FROM assistant_intents WHERE id=k;
 IF FOUND THEN
   IF prior.owner_id=actor AND prior.workspace IS NULL AND prior.channel='web'
      AND prior.digest=fingerprint AND prior.conversation IS NOT NULL THEN
     RETURN QUERY SELECT 200,prior.conversation;
   ELSE RETURN QUERY SELECT 409,NULL::text; END IF;
   RETURN;
 END IF;
 SELECT * INTO tomb FROM assistant_replays WHERE key_hash=sha256(convert_to(k,'UTF8'));
 IF FOUND THEN
   RETURN QUERY SELECT CASE WHEN tomb.actor_hash=replay_actor(actor,NULL,'web') AND tomb.digest=fingerprint
     THEN 410 ELSE 409 END,NULL::text;
   RETURN;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(actor,513));
 IF NOT privacy_open(actor) THEN RETURN QUERY SELECT 403,NULL::text; RETURN; END IF;
 IF EXISTS(SELECT FROM assistant_intents WHERE owner_id=actor AND state IN ('queued','running') OFFSET 15 LIMIT 1)
    OR turn_congested() THEN RETURN QUERY SELECT 429,NULL::text; RETURN; END IF;
 IF prior_room IS NULL THEN
   INSERT INTO users(id,updated_at) SELECT actor,clock_timestamp()
    WHERE NOT EXISTS(SELECT FROM users WHERE id=actor) ON CONFLICT(id) DO NOTHING;
   INSERT INTO chat_conversations(id,user_id,title,updated_at) VALUES(new_room,actor,caption,clock_timestamp());
 ELSE
   IF NOT EXISTS(SELECT FROM chat_conversations WHERE id=prior_room AND user_id=actor AND workspace IS NULL
     AND title NOT LIKE 'channel:%' AND id !~ '^(bot|tg|wa)-') THEN RETURN QUERY SELECT 404,NULL::text; RETURN; END IF;
   UPDATE assistant_intents SET state='completed',version=version+1,
    reason=CASE WHEN progress->>'language'='hi' THEN 'superseded_hi' ELSE 'superseded' END,
    ended_at=now(),input=NULL,lease_until=NULL WHERE conversation=prior_room AND owner_id=actor
    AND workspace IS NULL AND channel='web' AND state IN ('running','queued')
    AND phase='executing' AND progress->>'reader' IN ('cloud','replacement');
 END IF;
 INSERT INTO assistant_intents(id,owner_id,channel,conversation,digest,input,grants)
 VALUES(k,actor,'web',coalesce(prior_room,new_room),fingerprint,payload,intent_grant(actor,NULL,'*'));
 RETURN QUERY SELECT 201,coalesce(prior_room,new_room);
END $$;

-- Shorten only the first private web claim. Every other state (including
-- redrive and revocation) still goes through the general claim procedure.
CREATE FUNCTION claim_direct(k text, actor text) RETURNS SETOF assistant_intents LANGUAGE plpgsql VOLATILE AS $$
BEGIN
 PERFORM 1 FROM assistant_intents WHERE id=k AND owner_id=actor AND channel='web'
 AND workspace IS NULL AND link_id IS NULL AND state='queued' AND attempts=0 AND phase='accepted'
 AND available_at<=now() AND conversation IS NOT NULL AND conversation NOT LIKE 'bot-%'
 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(actor,514));
 RETURN QUERY UPDATE assistant_intents a SET state='running',attempts=1,
   lease_until=clock_timestamp()+interval '75 seconds',started_at=clock_timestamp(),version=version+1
 WHERE id=k AND expires_at>clock_timestamp() AND privacy_valid(owner_id,workspace,created_at)
   AND grants=intent_grant(owner_id,workspace,capability)
   AND NOT EXISTS(SELECT FROM assistant_intents b WHERE b.conversation=a.conversation AND b.seq<a.seq AND b.state IN ('queued','running'))
   AND NOT EXISTS(SELECT FROM assistant_intents b WHERE b.owner_id=actor AND b.state='running' AND b.lease_until>clock_timestamp() OFFSET 2 LIMIT 1)
 RETURNING a.*;
END $$;
