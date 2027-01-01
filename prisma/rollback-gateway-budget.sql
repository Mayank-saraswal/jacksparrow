BEGIN;
LOCK TABLE gateway_month, gateway_attempt IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS(SELECT FROM gateway_month) OR EXISTS(SELECT FROM gateway_attempt) THEN
    RAISE EXCEPTION 'Retain production budget history';
  END IF;
END $$;
DROP TABLE gateway_attempt;
DROP TABLE gateway_month;
COMMIT;
