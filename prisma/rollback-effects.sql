-- Offline rollback only. Never discard a replay guard or pending recovery.
DO $$ BEGIN
 IF EXISTS(SELECT FROM assistant_effects) OR EXISTS(SELECT FROM assistant_replays)
   OR EXISTS(SELECT FROM assistant_intents WHERE progress IS NOT NULL OR ended_at IS NULL)
 THEN RAISE EXCEPTION 'Retain effect receipts and active checkpoints'; END IF;
END $$;
DROP TABLE assistant_effects,assistant_replays;
DROP FUNCTION immutable_effect(),replay_actor(text,text,text);
DROP TRIGGER clear_progress ON assistant_intents;
DROP FUNCTION erase_intent_progress();
ALTER TABLE assistant_intents DROP COLUMN progress, DROP CONSTRAINT web_request_key_canonical;
