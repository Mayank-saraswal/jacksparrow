-- Keep execution identity separate from attempt identity. Pre-migration rows
-- have only the latest known start, never infer their true first start.
ALTER TABLE assistant_intents ADD COLUMN first_started_at timestamptz,
 ADD COLUMN claim_times timestamptz[] NOT NULL DEFAULT '{}';
CREATE FUNCTION remember_intent_start() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.attempts>OLD.attempts AND NEW.started_at IS NOT NULL THEN
  NEW.first_started_at=coalesce(OLD.first_started_at,OLD.started_at,NEW.started_at);
  NEW.claim_times=array_append(OLD.claim_times[1:2],NEW.started_at);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER intent_attempt BEFORE UPDATE OF attempts ON assistant_intents
 FOR EACH ROW EXECUTE FUNCTION remember_intent_start();

ALTER TABLE assistant_capacity ADD COLUMN generation bigint NOT NULL DEFAULT 0,
 ADD COLUMN probe text;
ALTER TABLE assistant_slots ADD COLUMN generation bigint,
 ADD COLUMN account_key text, ADD COLUMN root_key text, ADD COLUMN root_kind text,
 ADD COLUMN run_key text, ADD COLUMN step_key text, ADD COLUMN operation text,
 ADD COLUMN tier text, ADD COLUMN model_key text,
 ADD COLUMN ceiling int, ADD COLUMN held int, ADD COLUMN usage_report jsonb,
 ADD COLUMN rate_key text, ADD COLUMN estimate_micros bigint,
 ADD COLUMN lock_us int, ADD COLUMN sent boolean;
CREATE INDEX slots_recent ON assistant_slots(provider,started_at);
CREATE INDEX slots_root ON assistant_slots(owner_id,tenant,root_key) WHERE root_key IS NOT NULL;

-- One round trip. The provider lock protects replica-wide counters. The
-- root lock also covers siblings using different providers. No IO in either.
CREATE FUNCTION admit_attempt(p jsonb) RETURNS int LANGUAGE plpgsql VOLATILE AS $$
DECLARE
 actor text:=p->>'actor'; org text:=p->>'org'; pool text:=p->>'provider';
 team text:=CASE WHEN org IS NULL THEN 'user:'||actor ELSE 'org:'||org END;
 root text:=p->>'root'; kind text:=p->>'kind'; slot text:=p->>'id';
 budget int:=(p->>'ceiling')::int; acct text:=p->>'account';
 t timestamptz:=clock_timestamp(); locked_at timestamptz;
 cap assistant_capacity%ROWTYPE; usage record; rates record;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(pool,515));
 PERFORM pg_advisory_xact_lock(hashtextextended(root,517));
 locked_at:=clock_timestamp();
 IF NOT privacy_open(actor) OR (org IS NOT NULL AND NOT EXISTS(
   SELECT FROM memberships WHERE user_id=actor AND org_id=org)) THEN RETURN -2; END IF;
 IF kind='turn' AND NOT EXISTS(SELECT FROM assistant_intents i WHERE id=p->>'source'
    AND owner_id=actor AND workspace IS NOT DISTINCT FROM org AND version=(p->>'version')::int
    AND state='running' AND expires_at>locked_at AND lease_until>locked_at AND conversation IS NOT NULL
    AND privacy_valid(owner_id,workspace,created_at) AND grants=intent_grant(owner_id,workspace,capability)
    AND (conversation NOT LIKE 'bot-%' OR bot_current(i.id))
    AND (link_id IS NULL OR EXISTS(SELECT FROM channel_links l WHERE l.id=i.link_id AND l.user_id=actor AND l.channel=i.channel)))
 THEN RETURN -2; END IF;
 IF kind='work' AND NOT EXISTS(SELECT FROM assistant_tasks WHERE id=p->>'source' AND user_id=actor
    AND workspace IS NOT DISTINCT FROM org AND version=(p->>'version')::int AND NOT paused
    AND state='running' AND "leaseUntil">locked_at AND "expiresAt">locked_at AND privacy_valid(actor,workspace,"createdAt"))
 THEN RETURN -2; END IF;
 IF kind='effect' AND NOT EXISTS(SELECT FROM assistant_tasks WHERE id=p->>'source' AND user_id=actor
    AND workspace IS NOT DISTINCT FROM org AND version=(p->>'version')::int AND NOT paused
    AND state='verifying' AND "expiresAt">locked_at AND privacy_valid(actor,workspace,"createdAt"))
 THEN RETURN -2; END IF;
 IF kind='memory' AND NOT EXISTS(SELECT FROM memory_authorized m WHERE m.id=p->>'source' AND m.owner_id=actor
    AND m.workspace=coalesce(org,'') AND m.version=(p->>'version')::int AND m.attempt=(p->>'attempt')::int
    AND m.job='running' AND m.due>locked_at AND (m.expires_at IS NULL OR m.expires_at>locked_at))
 THEN RETURN -2; END IF;
 SELECT * INTO cap FROM assistant_capacity WHERE provider=pool AND tenant=team FOR UPDATE;
 IF cap.ready_at>locked_at THEN
   RETURN greatest(1,ceil(extract(epoch FROM cap.ready_at-locked_at)*1000)::int);
 END IF;
 SELECT count(*) FILTER(WHERE busy) total,count(*) FILTER(WHERE busy AND tenant=team) shared,
   count(*) FILTER(WHERE busy AND owner_id=actor) mine,count(*) FILTER(WHERE busy AND account_key=acct) account,
   count(*) FILTER(WHERE recent) rate,count(*) FILTER(WHERE recent AND tenant=team) team_rate,
   count(*) FILTER(WHERE recent AND owner_id=actor) owner_rate,count(*) FILTER(WHERE recent AND account_key=acct) acct_rate
 INTO rates FROM (
   SELECT tenant,owner_id,account_key,(ended_at IS NULL OR outcome IN ('timeout','aborted')) AND deadline>locked_at busy,
      started_at>locked_at-interval '60 seconds' AND sent IS DISTINCT FROM false AS recent
   FROM assistant_slots WHERE provider=pool AND started_at>locked_at-interval '91 seconds'
 ) s;
 IF rates.total>=12 OR rates.shared>=4 OR rates.mine>=2 OR rates.account>=2 THEN RETURN 2500; END IF;
 IF rates.rate>=1200 OR rates.team_rate>=400 OR rates.owner_rate>=240 OR rates.acct_rate>=180 THEN RETURN 60000; END IF;
 SELECT count(*) n,coalesce(sum(held),0) units,count(*) FILTER(WHERE provider='model') models,
   count(*) FILTER(WHERE provider='embedding') embeddings,count(*) FILTER(WHERE provider NOT IN ('embedding','model')) reads
 INTO usage FROM assistant_slots WHERE owner_id=actor AND tenant=team AND root_key=root;
 IF usage.n>=(CASE WHEN kind='work' THEN 96 ELSE 48 END)
 OR usage.units+budget>(CASE WHEN kind='work' THEN 2621440 ELSE 1048576 END)
 OR (pool='model' AND usage.models>=(CASE WHEN kind='work' THEN 40 ELSE 18 END))
 OR (pool='embedding' AND usage.embeddings>=6)
 OR (pool NOT IN ('embedding','model') AND usage.reads>=(CASE WHEN kind='work' THEN 64 ELSE 36 END))
 THEN RETURN -1; END IF;
 IF clock_timestamp()-t>=interval '5 seconds' THEN RETURN -3; END IF;
 IF cap.generation IS NULL THEN
   INSERT INTO assistant_capacity(provider,tenant) VALUES(pool,team) RETURNING * INTO cap;
 ELSIF cap.ready_at IS NOT NULL THEN
   UPDATE assistant_capacity SET generation=generation+1, probe=slot,
    ready_at=clock_timestamp()+interval '90 seconds',updated_at=clock_timestamp()
   WHERE provider=pool AND tenant=team RETURNING * INTO cap;
 END IF;
 INSERT INTO assistant_slots(id,provider,tenant,owner_id,trace,deadline,generation,account_key,
 root_key,root_kind,run_key,step_key,operation,tier,model_key,ceiling,held,lock_us)
 VALUES(slot,pool,team,actor,p->>'trace',clock_timestamp()+interval '90 seconds',cap.generation,acct,
 root,kind,p->>'run',p->>'step',p->>'op',p->>'tier',p->>'model',budget,budget,
 least(2147483647,extract(epoch FROM locked_at-t)*1000000)::int);
 RETURN 0;
END $$;
