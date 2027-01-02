-- Disposable test fixture only. Enrollment is by the trusted harness. It
-- attests the people actually present separately from Calendar invitations.
CREATE TABLE IF NOT EXISTS lab_meetings (
 id uuid PRIMARY KEY, record uuid UNIQUE NOT NULL,
 owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 workspace text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 roster text[] NOT NULL CHECK (cardinality(roster) BETWEEN 2 AND 8 AND array_position(roster,NULL) IS NULL),
 account text NOT NULL REFERENCES corsair_accounts(id) ON DELETE CASCADE,
 entity text NOT NULL UNIQUE REFERENCES corsair_entities(id) ON DELETE CASCADE,
 revision text NOT NULL CHECK(revision ~ '^[a-f0-9]{64}$'),
 issued timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires timestamptz NOT NULL DEFAULT clock_timestamp()+interval '24 hours',
 CHECK(expires<=issued+interval '24 hours 1 second'),
 selected_source text NOT NULL CHECK(selected_source IN ('meet_api','docs')),
 retired boolean NOT NULL DEFAULT false,
 transcript uuid UNIQUE, request uuid UNIQUE, started timestamptz, stopped timestamptz,
 CHECK((transcript IS NULL)=(started IS NULL) AND (request IS NULL)=(started IS NULL)),
 CHECK(stopped IS NULL OR (started IS NOT NULL AND stopped>=started))
);
CREATE INDEX IF NOT EXISTS lab_meet_expiry ON lab_meetings(expires,id);
CREATE INDEX IF NOT EXISTS lab_meet_account ON lab_meetings(account);
CREATE INDEX IF NOT EXISTS lab_meet_people ON lab_meetings USING gin(roster);
-- Independent synthetic provider observations, never supplied by the
-- participant. Both representations can exist for the same meeting.
CREATE TABLE IF NOT EXISTS lab_meet_artifacts (
 meeting uuid NOT NULL REFERENCES lab_meetings(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('meet_api','docs')),
 artifact uuid UNIQUE NOT NULL, revision uuid NOT NULL, access_epoch uuid NOT NULL,
 state text NOT NULL CHECK(state IN ('readable','inaccessible','revoked')),
 PRIMARY KEY(meeting,kind)
);
CREATE TABLE IF NOT EXISTS lab_meet_previews (
 meeting uuid PRIMARY KEY REFERENCES lab_meetings(id) ON DELETE CASCADE,
 proof text NOT NULL CHECK(proof ~ '^[a-f0-9]{64}$'),
 challenge uuid NOT NULL UNIQUE DEFAULT gen_random_uuid()
);
CREATE TABLE IF NOT EXISTS lab_meet_reviews (
 meeting uuid PRIMARY KEY REFERENCES lab_meetings(id) ON DELETE CASCADE,
 proof text NOT NULL CHECK(proof ~ '^[a-f0-9]{64}$'),
 reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS lab_meet_choices (
 meeting uuid NOT NULL REFERENCES lab_meetings(id) ON DELETE CASCADE,
 participant text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 challenge uuid UNIQUE NOT NULL, proof text NOT NULL CHECK(proof ~ '^[a-f0-9]{64}$'),
 valid_until timestamptz NOT NULL, accepted timestamptz,
 PRIMARY KEY(meeting,participant), CHECK(accepted IS NULL OR accepted<valid_until)
);
CREATE TABLE IF NOT EXISTS lab_meet_entries (
 meeting uuid NOT NULL REFERENCES lab_meetings(id) ON DELETE CASCADE,
 participant text NOT NULL, entry uuid UNIQUE NOT NULL,
 artifact uuid NOT NULL, source_revision uuid NOT NULL, access_epoch uuid NOT NULL,
 ordinal smallint NOT NULL CHECK(ordinal BETWEEN 1 AND 16),
 phrase text NOT NULL CHECK(phrase IN ('outline_accepted','outline_deferred','review_requested','no_decision')),
 observed timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(meeting,ordinal),
 FOREIGN KEY(meeting,participant) REFERENCES lab_meet_choices(meeting,participant) ON DELETE CASCADE
);
-- Only pseudonymous replay markers outlive a session. A new cache key or
-- ETag does not turn the same scheduled occurrence into a fresh grant.
CREATE TABLE IF NOT EXISTS lab_meet_spent(marker bytea PRIMARY KEY CHECK(octet_length(marker)=32));
-- A duplicate primary row or another ID for this series slot permanently
-- retires consent, even for cancelled records and later-removed aliases.
CREATE OR REPLACE FUNCTION lab_meet_duplicate(source jsonb, other_id text, other jsonb)
 RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
 SELECT source->>'id' IN (other_id,other->>'id') OR
   (source->>'recurringEventId'=other->>'recurringEventId' AND
    -- Only a distinct canonical instant proves this is another slot.
    -- Offsets, absent times and alternate encodings are ambiguous.
    (source#>>'{originalStartTime,dateTime}'=other#>>'{originalStartTime,dateTime}' OR
     coalesce(other#>>'{originalStartTime,dateTime}','')
       !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'))
$$;
CREATE OR REPLACE FUNCTION lab_meet_alias() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.account_id,951109));
 DELETE FROM lab_meetings g USING corsair_entities e
 WHERE g.account=NEW.account_id AND e.id=g.entity AND e.id<>NEW.id
 AND lab_meet_duplicate(e.data,NEW.entity_id,NEW.data);
 RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER lab_meet_alias_change AFTER INSERT OR UPDATE ON corsair_entities
 FOR EACH ROW WHEN (NEW.entity_type='events' AND NEW.data->>'calendarId'='primary')
 EXECUTE FUNCTION lab_meet_alias();

CREATE OR REPLACE FUNCTION lab_meet_stamp() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 source jsonb;
 identity jsonb;
 inserted int;
BEGIN
 NEW.expires:=least(NEW.expires,NEW.issued+interval '24 hours');
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.account,951109));
 SELECT e.data INTO STRICT source FROM corsair_entities e
 JOIN corsair_accounts a ON e.account_id=a.id
 JOIN corsair_integrations i ON a.integration_id=i.id AND i.name='googlecalendar'
 WHERE a.id=NEW.account AND a.tenant_id=NEW.owner_id AND e.id=NEW.entity AND e.entity_type='events'
   AND e.entity_id=e.data->>'id' AND e.data->>'calendarId'='primary' AND e.updated_at>=a.updated_at
   AND feed_revision(e,a)=NEW.revision AND octet_length(e.data::text)<=8192
 FOR SHARE OF e,a,i;
 IF EXISTS(SELECT FROM corsair_entities e WHERE e.account_id=NEW.account AND e.id<>NEW.entity
    AND e.entity_type='events' AND e.data->>'calendarId'='primary'
    AND lab_meet_duplicate(source,e.entity_id,e.data)) THEN RAISE EXCEPTION 'Meeting unavailable'; END IF;
 identity:=CASE WHEN source?'recurringEventId'
   THEN jsonb_build_array('series',source->>'recurringEventId',source#>>'{originalStartTime,dateTime}')
   ELSE jsonb_build_array('single',source->>'id') END;
 INSERT INTO lab_meet_spent(marker) VALUES
   (sha256(convert_to('lab-meet/session/v1/'||NEW.id::text,'UTF8'))),
   (sha256(convert_to('lab-meet/record/v1/'||NEW.record::text,'UTF8'))),
   (sha256(convert_to(jsonb_build_array('lab-meet/occurrence/v1',NEW.owner_id,identity)::text,'UTF8')))
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS inserted=ROW_COUNT;
 IF inserted<>3 OR NEW.started IS NOT NULL OR NOT (NEW.owner_id=ANY(NEW.roster)) THEN
  RAISE EXCEPTION 'Meeting unavailable';
 END IF;
 RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER lab_meet_claim BEFORE INSERT ON lab_meetings
 FOR EACH ROW EXECUTE FUNCTION lab_meet_stamp();

CREATE OR REPLACE FUNCTION lab_meet_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Meeting unavailable'; END;
$$;
CREATE OR REPLACE TRIGGER lab_meet_spent_guard BEFORE UPDATE OR DELETE ON lab_meet_spent
 FOR EACH ROW EXECUTE FUNCTION lab_meet_immutable();
CREATE OR REPLACE TRIGGER lab_meet_entries_guard BEFORE UPDATE ON lab_meet_entries
 FOR EACH ROW EXECUTE FUNCTION lab_meet_immutable();
CREATE OR REPLACE TRIGGER lab_meet_entries_retention BEFORE DELETE ON lab_meet_entries
 FOR EACH ROW WHEN (pg_trigger_depth()=0) EXECUTE FUNCTION lab_meet_immutable();
CREATE OR REPLACE TRIGGER lab_meet_choice_guard BEFORE UPDATE ON lab_meet_choices
 FOR EACH ROW WHEN (OLD.accepted IS NOT NULL
   OR (OLD.meeting,OLD.participant) IS DISTINCT FROM (NEW.meeting,NEW.participant)
   OR (NEW.accepted IS NOT NULL AND (OLD.proof,OLD.challenge,OLD.valid_until)
      IS DISTINCT FROM (NEW.proof,NEW.challenge,NEW.valid_until)))
 EXECUTE FUNCTION lab_meet_immutable();
CREATE OR REPLACE TRIGGER lab_meet_choice_retention BEFORE DELETE ON lab_meet_choices
 FOR EACH ROW WHEN (pg_trigger_depth()=0) EXECUTE FUNCTION lab_meet_immutable();
CREATE OR REPLACE TRIGGER lab_meet_binding BEFORE UPDATE ON lab_meetings
 FOR EACH ROW WHEN (
  (NEW.id,NEW.record,NEW.owner_id,NEW.workspace,NEW.account,NEW.entity,NEW.revision,NEW.issued)
     IS DISTINCT FROM (OLD.id,OLD.record,OLD.owner_id,OLD.workspace,OLD.account,OLD.entity,OLD.revision,OLD.issued)
  OR NEW.selected_source<>OLD.selected_source OR (OLD.retired AND NOT NEW.retired)
  OR NEW.expires>OLD.expires
  OR (OLD.started IS NOT NULL AND (NEW.started,NEW.transcript,NEW.request) IS DISTINCT FROM (OLD.started,OLD.transcript,OLD.request))
  OR (OLD.stopped IS NOT NULL AND NEW.stopped IS DISTINCT FROM OLD.stopped))
 EXECUTE FUNCTION lab_meet_immutable();

CREATE OR REPLACE TRIGGER lab_meet_artifact_identity BEFORE UPDATE ON lab_meet_artifacts
 FOR EACH ROW WHEN ((OLD.meeting,OLD.kind,OLD.artifact) IS DISTINCT FROM (NEW.meeting,NEW.kind,NEW.artifact))
 EXECUTE FUNCTION lab_meet_immutable();
CREATE OR REPLACE TRIGGER lab_meet_preview_immutable BEFORE UPDATE OR DELETE ON lab_meet_previews
 FOR EACH ROW WHEN (pg_trigger_depth()=0) EXECUTE FUNCTION lab_meet_immutable();
CREATE OR REPLACE TRIGGER lab_meet_review_immutable BEFORE UPDATE OR DELETE ON lab_meet_reviews
 FOR EACH ROW WHEN (pg_trigger_depth()=0) EXECUTE FUNCTION lab_meet_immutable();

-- A lost or edited representation burns the enrollment. Restoring even
-- the identical metadata cannot revive it. A different representation
-- never becomes the new source. Leave minimal scope for explicit erasure.
CREATE OR REPLACE FUNCTION lab_meet_retire_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD IS NOT DISTINCT FROM NEW THEN RETURN NULL; END IF;
 UPDATE lab_meetings SET retired=true WHERE id=OLD.meeting AND selected_source=OLD.kind AND NOT retired;
 IF FOUND THEN
   DELETE FROM lab_meet_reviews WHERE meeting=OLD.meeting;
   DELETE FROM lab_meet_previews WHERE meeting=OLD.meeting;
   DELETE FROM lab_meet_choices WHERE meeting=OLD.meeting; -- cascades entries
 END IF;
 RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER lab_meet_artifact_loss AFTER UPDATE OR DELETE ON lab_meet_artifacts
 FOR EACH ROW EXECUTE FUNCTION lab_meet_retire_source();

-- A change in the live roster ends the session, even if it is later
-- reversed. No consent or excerpt can transfer to a changed audience.
CREATE OR REPLACE FUNCTION lab_meet_detach() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 CASE TG_TABLE_NAME
 WHEN 'lab_meetings' THEN DELETE FROM lab_meetings WHERE id=OLD.id;
 WHEN 'corsair_entities' THEN DELETE FROM lab_meetings WHERE entity=OLD.id;
 WHEN 'corsair_accounts' THEN DELETE FROM lab_meetings WHERE account=OLD.id;
 WHEN 'corsair_integrations' THEN DELETE FROM lab_meetings g USING corsair_accounts a
  WHERE g.account=a.id AND a.integration_id=OLD.id;
 WHEN 'memberships' THEN
  IF TG_OP='UPDATE' AND OLD.access_key=NEW.access_key THEN RETURN NULL; END IF;
  DELETE FROM lab_meetings WHERE workspace=OLD.org_id AND roster @> ARRAY[OLD.user_id];
 WHEN 'privacy_erasure' THEN DELETE FROM lab_meetings WHERE roster @> ARRAY[NEW.actor];
 ELSE DELETE FROM lab_meetings WHERE roster @> ARRAY[OLD.id];
 END CASE;
 RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER lab_meet_presence AFTER UPDATE OF roster ON lab_meetings
 FOR EACH ROW WHEN (OLD.roster IS DISTINCT FROM NEW.roster) EXECUTE FUNCTION lab_meet_detach();
CREATE OR REPLACE TRIGGER lab_meet_source AFTER UPDATE ON corsair_entities
 FOR EACH ROW WHEN (OLD.entity_type='events' AND OLD IS DISTINCT FROM NEW) EXECUTE FUNCTION lab_meet_detach();
CREATE OR REPLACE TRIGGER lab_meet_account_change AFTER UPDATE ON corsair_accounts
 FOR EACH ROW WHEN (OLD IS DISTINCT FROM NEW) EXECUTE FUNCTION lab_meet_detach();
CREATE OR REPLACE TRIGGER lab_meet_plugin_change AFTER UPDATE ON corsair_integrations
 FOR EACH ROW WHEN (OLD.name='googlecalendar' AND OLD IS DISTINCT FROM NEW) EXECUTE FUNCTION lab_meet_detach();
CREATE OR REPLACE TRIGGER lab_meet_membership AFTER UPDATE OR DELETE ON memberships
 FOR EACH ROW EXECUTE FUNCTION lab_meet_detach();
CREATE OR REPLACE TRIGGER lab_meet_epoch AFTER UPDATE OF deletion_version,deletion_scheduled_at ON users
 FOR EACH ROW WHEN ((OLD.deletion_version,OLD.deletion_scheduled_at) IS DISTINCT FROM
 (NEW.deletion_version,NEW.deletion_scheduled_at)) EXECUTE FUNCTION lab_meet_detach();
CREATE OR REPLACE TRIGGER lab_meet_user AFTER DELETE ON users FOR EACH ROW EXECUTE FUNCTION lab_meet_detach();
CREATE OR REPLACE TRIGGER lab_meet_erasure AFTER INSERT ON privacy_erasure FOR EACH ROW EXECUTE FUNCTION lab_meet_detach();

-- Repeat the temporal fence at the insert itself. A stalled transaction
-- must not carry an earlier eligibility result beyond the active window.
CREATE OR REPLACE FUNCTION lab_meet_window() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM g.id FROM lab_meetings g
 JOIN corsair_entities e ON g.entity=e.id
 JOIN lab_meet_artifacts a ON a.meeting=g.id AND a.kind=g.selected_source
 WHERE g.id=NEW.meeting AND NEW.participant=ANY(g.roster) AND NOT g.retired
   AND a.state='readable' AND a.artifact=NEW.artifact AND a.revision=NEW.source_revision
   AND a.access_epoch=NEW.access_epoch
   AND g.stopped IS NULL AND g.started<=NEW.observed
   AND NEW.observed BETWEEN clock_timestamp()-interval '30 seconds' AND clock_timestamp()
   AND clock_timestamp()<least(g.expires,(e.data#>>'{end,dateTime}')::timestamptz)
   AND NOT EXISTS(SELECT FROM unnest(g.roster) p WHERE NOT EXISTS(
     SELECT FROM lab_meet_choices c WHERE c.meeting=g.id AND c.participant=p
      AND c.accepted<=g.started AND c.valid_until>clock_timestamp()))
 FOR UPDATE OF g FOR SHARE OF a NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable'; END IF;
 RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER lab_meet_entry_window BEFORE INSERT ON lab_meet_entries
 FOR EACH ROW EXECUTE FUNCTION lab_meet_window();
