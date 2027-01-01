BEGIN;
LOCK TABLE assistant_sweeps IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT FROM assistant_sweeps) THEN
    RAISE EXCEPTION 'Archive and reconcile worker health records before rollback';
  END IF;
END $$;
DROP TABLE assistant_sweeps;
COMMIT;
