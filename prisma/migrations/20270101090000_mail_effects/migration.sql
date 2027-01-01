-- A thread is one approved item. A dispatch without verification is an
-- unresolved barrier, including if its worker crashed before recording timeout.
-- The parent receipt and its retention/deletion policy already bind the owner.
CREATE TABLE assistant_bulk_receipts (
  action_id text NOT NULL,
  dispatch_phase text NOT NULL DEFAULT 'dispatch' CHECK (dispatch_phase='dispatch'),
  attempt int NOT NULL,
  ordinal int NOT NULL CHECK (ordinal BETWEEN 0 AND 16),
  phase text NOT NULL CHECK (phase IN ('dispatch','uncertain','verified')),
  operation text NOT NULL CHECK (operation ~ '^[0-9a-f]{64}$'),
  item_hash text NOT NULL CHECK (item_hash ~ '^[0-9a-f]{64}$'),
  snapshot text NOT NULL CHECK (snapshot ~ '^[0-9a-f]{64}$'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (action_id,ordinal,phase),
  UNIQUE (action_id,item_hash,phase),
  FOREIGN KEY (action_id,dispatch_phase,attempt)
    REFERENCES assistant_effects(action_id,phase,attempt) ON DELETE CASCADE
);
CREATE TRIGGER protect_bulk_receipt BEFORE UPDATE OR DELETE ON assistant_bulk_receipts
  FOR EACH ROW EXECUTE FUNCTION immutable_effect();

-- No implicit grant for pre-migration snoozes. The application locks the
-- projection before replacing its current revision. The parent owns erasure.
CREATE TABLE mail_snooze (
 revision uuid PRIMARY KEY,
 snooze_id text NOT NULL REFERENCES snoozed_threads(id) ON DELETE CASCADE,
 due timestamptz NOT NULL,
 workspace text,
 grant_stamp text NOT NULL,
 origin text,
 intent text NOT NULL UNIQUE,
 retired boolean NOT NULL DEFAULT false,
 op text NOT NULL CHECK(op IN ('archive','wake','restore')),
 fence uuid NOT NULL,
 dispatched_at timestamptz NOT NULL,
 archive_sent timestamptz,
 restore_sent timestamptz,
 archived_at timestamptz,
 restored_at timestamptz,
 check_at timestamptz,
 checks int NOT NULL DEFAULT 0 CHECK(checks BETWEEN 0 AND 3),
 UNIQUE(snooze_id,due),
 CHECK(archived_at IS NULL OR archive_sent IS NOT NULL),
 CHECK(restore_sent IS NULL OR archived_at IS NOT NULL),
 CHECK(restored_at IS NULL OR restore_sent IS NOT NULL),
 CHECK(op='archive' OR archived_at IS NOT NULL)
);
CREATE UNIQUE INDEX mail_snooze_current ON mail_snooze(snooze_id) WHERE NOT retired;
CREATE INDEX mail_snooze_recovery ON mail_snooze(check_at,revision) WHERE NOT retired AND check_at IS NOT NULL;
CREATE UNIQUE INDEX mail_snooze_origin ON mail_snooze(origin) WHERE origin IS NOT NULL;
CREATE FUNCTION fence_snooze() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN
   IF NOT EXISTS(SELECT FROM snoozed_threads WHERE id=OLD.snooze_id) THEN RETURN OLD; END IF;
 ELSIF NOT OLD.retired AND
   (NEW.revision,NEW.snooze_id,NEW.due,NEW.workspace,NEW.grant_stamp,NEW.origin,NEW.intent)
     IS NOT DISTINCT FROM (OLD.revision,OLD.snooze_id,OLD.due,OLD.workspace,OLD.grant_stamp,OLD.origin,OLD.intent)
   AND (OLD.archive_sent IS NULL OR OLD.archive_sent IS NOT DISTINCT FROM NEW.archive_sent)
   AND (OLD.restore_sent IS NULL OR OLD.restore_sent IS NOT DISTINCT FROM NEW.restore_sent)
   AND (OLD.archived_at IS NULL OR OLD.archived_at IS NOT DISTINCT FROM NEW.archived_at)
   AND (OLD.restored_at IS NULL OR OLD.restored_at IS NOT DISTINCT FROM NEW.restored_at)
   AND (NEW.op=OLD.op OR (OLD.op='archive' AND OLD.archived_at IS NOT NULL))
 THEN RETURN NEW;
 END IF;
 RAISE EXCEPTION 'Snooze revision changed';
END $$;
CREATE TRIGGER preserve_snooze BEFORE UPDATE OR DELETE ON mail_snooze
 FOR EACH ROW EXECUTE FUNCTION fence_snooze();
