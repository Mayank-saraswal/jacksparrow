BEGIN;
-- The committed row is the only cursor. Hints contain no request, room or
-- provider data. Terminal transitions already emit 'assistant'.
CREATE FUNCTION hint_active_turn() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 -- UPDATE OF version also fires on version=version+0 (the lease check).
 -- Notify on admission, a new lease/retry, or a change in interruptibility.
 IF NEW.channel='web' AND NEW.state IN ('queued','running') AND (
    TG_OP='INSERT' OR OLD.version IS DISTINCT FROM NEW.version OR
    (OLD.phase IS DISTINCT FROM NEW.phase AND NEW.phase IN ('generation','tool'))
 ) THEN
   PERFORM pg_notify('hedwigs_changes',json_build_object('owner',NEW.owner_id,'type','turn')::text);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER turn_activity AFTER INSERT OR UPDATE OF version ON assistant_intents
 FOR EACH ROW EXECUTE FUNCTION hint_active_turn();
CREATE INDEX intent_chat_replay ON assistant_intents(conversation,seq DESC) WHERE channel='web';
COMMIT;
