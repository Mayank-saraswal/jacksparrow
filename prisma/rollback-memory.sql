-- Use only before feature admission with every writer and worker stopped.
-- A populated installation must retain the V2 scope and replay controls.
BEGIN;
LOCK TABLE assistant_memories,memory_index,memory_outputs,memory_sessions,memory_sources IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
 IF EXISTS(SELECT FROM assistant_memories WHERE scope='v2')
 OR EXISTS(SELECT FROM memory_index) OR EXISTS(SELECT FROM memory_outputs)
 OR EXISTS(SELECT FROM memory_sessions) OR EXISTS(SELECT FROM memory_sources) THEN
  RAISE EXCEPTION 'Preserve scoped memory and replay guards before rollback';
 END IF;
END $$;
DROP VIEW memory_authorized;
DROP TABLE memory_outputs,memory_sessions,memory_index,memory_sources;
COMMIT;
