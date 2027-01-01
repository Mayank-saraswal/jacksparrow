BEGIN;
DROP TRIGGER turn_activity ON assistant_intents;
DROP FUNCTION hint_active_turn();
DROP INDEX intent_chat_replay;
COMMIT;
