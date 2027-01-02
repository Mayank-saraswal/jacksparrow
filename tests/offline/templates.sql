-- Test fixture only. Only the parent roster owns Bots and chats.
CREATE TABLE IF NOT EXISTS lab_bot_templates (
 id uuid NOT NULL, version integer NOT NULL CHECK(version BETWEEN 1 AND 32),
 PRIMARY KEY(id,version),
 workspace text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 author text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 publisher text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 recipient text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 CHECK (author<>publisher AND author<>recipient AND publisher<>recipient),
 source text NOT NULL, source_revision int NOT NULL,
 FOREIGN KEY(author,workspace,source) REFERENCES bot_profiles(owner_id,scope,id) ON DELETE CASCADE,
 room text NOT NULL REFERENCES bot_rooms(id) ON DELETE CASCADE, audience int NOT NULL,
 role text NOT NULL CHECK(role IN ('analyst','writer','planner')),
 style text NOT NULL CHECK(style IN ('brief','steps')),
 authority text NOT NULL CHECK(authority ~ '^[a-f0-9]{64}$'),
 request uuid NOT NULL, UNIQUE(author,request),
 definition text NOT NULL CHECK(definition ~ '^[a-f0-9]{64}$'),
 issued timestamptz NOT NULL DEFAULT clock_timestamp(),
 published timestamptz, retired timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS lab_bot_current ON lab_bot_templates(source,recipient) WHERE retired IS NULL;
CREATE INDEX IF NOT EXISTS lab_bot_publisher ON lab_bot_templates(publisher);
CREATE INDEX IF NOT EXISTS lab_bot_recipient ON lab_bot_templates(recipient);

CREATE TABLE IF NOT EXISTS lab_bot_preview (
 id uuid NOT NULL, version int NOT NULL, purpose text NOT NULL CHECK(purpose IN ('publish','clone')),
 PRIMARY KEY(id,version,purpose),
 FOREIGN KEY(id,version) REFERENCES lab_bot_templates(id,version) ON DELETE CASCADE,
 challenge uuid NOT NULL UNIQUE, expires timestamptz NOT NULL,
 accepted timestamptz, bot text, direct text,
 CHECK (accepted IS NULL OR accepted<expires),
 CHECK ((bot IS NULL)=(direct IS NULL) AND (bot IS NOT NULL)=(purpose='clone' AND accepted IS NOT NULL))
);
-- A clone is independent. Its local presentation carries no link back to
-- the author, original Bot or template. No executable configuration here.
CREATE TABLE IF NOT EXISTS lab_bot_styles (
 bot text PRIMARY KEY REFERENCES bot_profiles(id) ON DELETE CASCADE,
 style text NOT NULL CHECK(style IN ('brief','steps')),
 source_revision int NOT NULL CHECK(source_revision>0),
 definition_version int NOT NULL CHECK(definition_version BETWEEN 1 AND 32)
);

-- Disposable fixture upgrade. The review pins the entire definition.
ALTER TABLE lab_bot_templates ADD COLUMN IF NOT EXISTS recipe jsonb;
ALTER TABLE lab_bot_styles ADD COLUMN IF NOT EXISTS recipe jsonb;

CREATE OR REPLACE FUNCTION lab_template_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (to_jsonb(OLD)-'published'-'retired') IS DISTINCT FROM (to_jsonb(NEW)-'published'-'retired')
   OR OLD.retired IS NOT NULL OR (OLD.published IS NOT NULL AND NEW.published IS DISTINCT FROM OLD.published)
   OR (OLD.published IS NULL AND NEW.published IS NOT NULL AND NEW.retired IS NOT NULL)
 THEN RAISE EXCEPTION 'Template unavailable'; END IF;
 RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER lab_template_immutable BEFORE UPDATE ON lab_bot_templates
 FOR EACH ROW EXECUTE FUNCTION lab_template_guard();
CREATE OR REPLACE FUNCTION lab_preview_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.accepted IS NOT NULL OR (NEW.id,NEW.version,NEW.purpose) IS DISTINCT FROM
     (OLD.id,OLD.version,OLD.purpose)
    OR (NEW.challenge=OLD.challenge AND NEW.expires>OLD.expires)
    OR (NEW.accepted IS NOT NULL AND (NEW.challenge,NEW.expires) IS DISTINCT FROM (OLD.challenge,OLD.expires))
 THEN RAISE EXCEPTION 'Preview unavailable'; END IF;
 RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER lab_preview_immutable BEFORE UPDATE ON lab_bot_preview
 FOR EACH ROW EXECUTE FUNCTION lab_preview_guard();

-- The trusted coordinator mints a short-lived, one-use request. No
-- permanent marker is necessary after a consumed invitation is erased.
CREATE TABLE IF NOT EXISTS lab_template_permits (
 request uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 author text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 publisher text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 recipient text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 source text NOT NULL REFERENCES bot_profiles(id) ON DELETE CASCADE,
 room text NOT NULL REFERENCES bot_rooms(id) ON DELETE CASCADE,
 stamp text NOT NULL CHECK(stamp ~ '^[a-f0-9]{64}$'),
 expires timestamptz NOT NULL DEFAULT clock_timestamp()+interval '5 minutes'
);
CREATE INDEX IF NOT EXISTS lab_template_permit_due ON lab_template_permits(expires,request);
CREATE INDEX IF NOT EXISTS lab_template_permit_owner ON lab_template_permits(author,expires);
CREATE INDEX IF NOT EXISTS lab_template_issued ON lab_bot_templates(issued,id,version);
CREATE INDEX IF NOT EXISTS lab_template_retired ON lab_bot_templates(retired,id,version) WHERE retired IS NOT NULL;

-- Retire challenges on loss of membership or deletion even if a later
-- session reuses the same Clerk ID. Independent recipient Bots remain.
CREATE OR REPLACE FUNCTION lab_template_detach() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='memberships' THEN
   IF TG_OP='UPDATE' AND OLD.access_key=NEW.access_key THEN RETURN NULL; END IF;
   DELETE FROM lab_template_permits WHERE workspace=OLD.org_id AND OLD.user_id IN (author,publisher,recipient);
   DELETE FROM lab_bot_templates WHERE workspace=OLD.org_id AND OLD.user_id IN (author,publisher,recipient);
   DELETE FROM lab_bot_styles s USING bot_profiles b WHERE s.bot=b.id AND b.owner_id=OLD.user_id AND b.scope=OLD.org_id;
 ELSIF TG_TABLE_NAME='users' THEN
   DELETE FROM lab_template_permits WHERE OLD.id IN (author,publisher,recipient);
   DELETE FROM lab_bot_templates WHERE OLD.id IN (author,publisher,recipient);
   DELETE FROM lab_bot_styles s USING bot_profiles b WHERE s.bot=b.id AND b.owner_id=OLD.id;
 ELSE
   DELETE FROM lab_template_permits WHERE NEW.actor IN (author,publisher,recipient);
   DELETE FROM lab_bot_templates WHERE NEW.actor IN (author,publisher,recipient);
   DELETE FROM lab_bot_styles s USING bot_profiles b WHERE s.bot=b.id AND b.owner_id=NEW.actor;
 END IF;
 RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER lab_template_member AFTER UPDATE OR DELETE ON memberships
 FOR EACH ROW EXECUTE FUNCTION lab_template_detach();
CREATE OR REPLACE TRIGGER lab_template_epoch AFTER UPDATE OF deletion_version ON users
 FOR EACH ROW WHEN (NEW.deletion_version<>OLD.deletion_version) EXECUTE FUNCTION lab_template_detach();
CREATE OR REPLACE TRIGGER lab_template_delete AFTER INSERT ON privacy_erasure
 FOR EACH ROW EXECUTE FUNCTION lab_template_detach();

-- Even a same-version restoration must not reopen a withdrawn offer.
CREATE OR REPLACE FUNCTION lab_template_withdraw() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='bot_profiles' THEN
   DELETE FROM lab_template_permits WHERE source=OLD.id;
   UPDATE lab_bot_templates SET retired=clock_timestamp() WHERE source=OLD.id AND retired IS NULL;
 ELSE
   DELETE FROM lab_template_permits WHERE room=OLD.id;
   UPDATE lab_bot_templates SET retired=clock_timestamp() WHERE room=OLD.id AND retired IS NULL;
 END IF;
 RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER lab_template_source AFTER UPDATE ON bot_profiles
 FOR EACH ROW WHEN (OLD IS DISTINCT FROM NEW) EXECUTE FUNCTION lab_template_withdraw();
CREATE OR REPLACE TRIGGER lab_template_room AFTER UPDATE ON bot_rooms
 FOR EACH ROW WHEN ((OLD.lead,OLD.members,OLD.revision,OLD.kind,OLD.owner_id,OLD.scope)
 IS DISTINCT FROM (NEW.lead,NEW.members,NEW.revision,NEW.kind,NEW.owner_id,NEW.scope))
 EXECUTE FUNCTION lab_template_withdraw();
