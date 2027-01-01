-- Extend the existing inbox. Progress is short-lived and never a grant.
-- Fail atomically if the previous case-sensitive ingress admitted mixed-case
-- web IDs. Renaming an intent would break durable message and worker pointers.
ALTER TABLE assistant_intents ADD COLUMN progress jsonb,
  ADD CONSTRAINT web_request_key_canonical CHECK(channel <> 'web' OR id=lower(id));
ALTER TABLE assistant_intents ADD CONSTRAINT bounded_progress
  CHECK (progress IS NULL OR (ended_at IS NULL AND octet_length(progress::text)<=65536));
CREATE FUNCTION erase_intent_progress() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.ended_at IS NOT NULL THEN NEW.progress := NULL; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER clear_progress BEFORE UPDATE OF ended_at ON assistant_intents
  FOR EACH ROW WHEN (OLD.progress IS NOT NULL) EXECUTE FUNCTION erase_intent_progress();

-- A compact, non-reversible key for an additional 60 days. No chat text.
CREATE TABLE assistant_replays (
 key_hash bytea PRIMARY KEY, actor_hash bytea NOT NULL, digest text NOT NULL,
 forget_at timestamptz NOT NULL
);
CREATE INDEX replays_due ON assistant_replays(forget_at);
CREATE FUNCTION replay_actor(person text, org text, transport text) RETURNS bytea
 LANGUAGE sql IMMUTABLE AS $$
 SELECT sha256(convert_to(jsonb_build_array(person,org,transport)::text,'UTF8'))
$$;

-- Append-only history follows the parent action on owner deletion.
-- A dispatch barrier can be crossed at most once per immutable action.
CREATE TABLE assistant_effects (
 action_id text NOT NULL REFERENCES pending_actions(id) ON DELETE CASCADE,
 task_id text NOT NULL, operation text NOT NULL CHECK(operation ~ '^[0-9a-f]{64}$'),
 phase text NOT NULL CHECK(phase IN
   ('claimed','dispatch','blocked','acknowledged','verified','uncertain','intervention')),
 attempt int NOT NULL CHECK(attempt BETWEEN 1 AND 3),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 link_id text CHECK(link_id IS NULL OR phase='dispatch'),
 provider_ref text CHECK(provider_ref ~ '^[0-9a-fA-F.-]{1,40}$'),
 evidence text CHECK(evidence ~ '^[0-9a-f]{64}$'),
 PRIMARY KEY(action_id,phase,attempt)
);
CREATE INDEX effect_task ON assistant_effects(task_id);
CREATE UNIQUE INDEX one_effect_dispatch ON assistant_effects(action_id) WHERE phase='dispatch';
CREATE UNIQUE INDEX one_effect_result ON assistant_effects(action_id) WHERE phase IN ('acknowledged','verified');
CREATE FUNCTION immutable_effect() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' AND NOT EXISTS(SELECT FROM pending_actions WHERE id=OLD.action_id) THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'Effect receipts are immutable';
END $$;
CREATE TRIGGER protect_effect BEFORE UPDATE OR DELETE ON assistant_effects
 FOR EACH ROW EXECUTE FUNCTION immutable_effect();
