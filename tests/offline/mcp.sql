-- Test-only credential broker metadata. No tokens, production migration or provider.
CREATE TABLE IF NOT EXISTS offline_mcp_grants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 workspace text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 epoch uuid NOT NULL, owner_epoch uuid NOT NULL,
 bot text NOT NULL REFERENCES bot_profiles(id) ON DELETE CASCADE,
 bot_version int NOT NULL, room text NOT NULL REFERENCES bot_rooms(id) ON DELETE CASCADE,
 audience int NOT NULL,
 issuer text NOT NULL, client_name text NOT NULL, resource text NOT NULL,
 subject_id text NOT NULL, permission text NOT NULL, account uuid NOT NULL,
 version int NOT NULL CHECK(version>0), policy text NOT NULL,
 expires timestamptz NOT NULL,
 revoked boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX IF NOT EXISTS offline_mcp_active ON offline_mcp_grants(owner_id,workspace,bot,resource) WHERE NOT revoked;
CREATE TABLE IF NOT EXISTS offline_mcp_reads (
 id uuid PRIMARY KEY, grant_id uuid NOT NULL REFERENCES offline_mcp_grants(id) ON DELETE CASCADE,
 digest text NOT NULL CHECK(digest ~ '^[a-f0-9]{64}$'),
 phase text NOT NULL DEFAULT 'preview' CHECK (phase IN ('preview','approved','listing','calling','done','failed','stopped')),
 created timestamptz NOT NULL DEFAULT clock_timestamp(), expires timestamptz NOT NULL,
 started timestamptz, deadline timestamptz, finished timestamptz,
 calls smallint NOT NULL DEFAULT 0 CHECK(calls BETWEEN 0 AND 2),
 receipt text CHECK(receipt ~ '^[a-f0-9]{64}$'),
 CHECK ((phase='done')=(receipt IS NOT NULL)),
 CHECK ((phase IN ('done','failed','stopped'))=(finished IS NOT NULL)),
 CHECK ((started IS NULL)=(deadline IS NULL))
);
ALTER TABLE offline_mcp_reads ADD COLUMN IF NOT EXISTS abandoned boolean NOT NULL DEFAULT false
 CHECK (NOT abandoned OR (phase='failed' AND receipt IS NULL AND finished >= COALESCE(deadline,expires)));
CREATE INDEX IF NOT EXISTS offline_mcp_due ON offline_mcp_reads(COALESCE(deadline,expires),id) WHERE finished IS NULL;
CREATE INDEX IF NOT EXISTS offline_mcp_window ON offline_mcp_reads(grant_id,created);
CREATE OR REPLACE FUNCTION offline_mcp_seal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='offline_mcp_grants' THEN
   IF OLD.revoked OR NOT NEW.revoked OR to_jsonb(NEW)-'revoked' IS DISTINCT FROM to_jsonb(OLD)-'revoked'
   THEN RAISE EXCEPTION 'Replace the grant'; END IF;
 ELSIF OLD.finished IS NOT NULL
   OR (NEW.id,NEW.grant_id,NEW.digest,NEW.created,NEW.expires)
   IS DISTINCT FROM (OLD.id,OLD.grant_id,OLD.digest,OLD.created,OLD.expires)
   OR NEW.calls<OLD.calls OR (OLD.deadline IS NOT NULL AND NEW.deadline IS DISTINCT FROM OLD.deadline)
 THEN RAISE EXCEPTION 'Closed read'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER offline_mcp_grant_seal BEFORE UPDATE ON offline_mcp_grants FOR EACH ROW EXECUTE FUNCTION offline_mcp_seal();
CREATE OR REPLACE TRIGGER offline_mcp_read_seal BEFORE UPDATE ON offline_mcp_reads FOR EACH ROW EXECUTE FUNCTION offline_mcp_seal();

-- A disconnected client cannot regain its previous grant by changing a role
-- back. Even cancellation of account erasure requires a new enrollment.
CREATE OR REPLACE FUNCTION offline_mcp_retire() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='memberships' THEN
  IF TG_OP='UPDATE' AND NEW.access_key=OLD.access_key THEN RETURN NULL; END IF;
  UPDATE offline_mcp_grants SET revoked=true
    WHERE NOT revoked AND owner_id=OLD.user_id AND workspace=OLD.org_id;
 ELSIF TG_TABLE_NAME='users' THEN
  UPDATE offline_mcp_grants SET revoked=true WHERE NOT revoked AND owner_id=OLD.id;
 ELSIF TG_TABLE_NAME='privacy_erasure' THEN
  UPDATE offline_mcp_grants SET revoked=true WHERE NOT revoked AND owner_id=NEW.actor;
 ELSIF TG_TABLE_NAME='bot_profiles' THEN
  UPDATE offline_mcp_grants SET revoked=true WHERE NOT revoked AND bot=OLD.id;
 ELSIF TG_TABLE_NAME='bot_rooms' THEN
  UPDATE offline_mcp_grants SET revoked=true WHERE NOT revoked AND room=OLD.id;
 ELSE
  UPDATE offline_mcp_grants SET revoked=true WHERE NOT revoked AND owner_id=NEW.owner_id
    AND bot=NEW.bot AND workspace=NEW.workspace AND resource=NEW.resource AND expires<=clock_timestamp();
  RETURN NEW;
 END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER offline_mcp_renew BEFORE INSERT ON offline_mcp_grants
 FOR EACH ROW EXECUTE FUNCTION offline_mcp_retire();
CREATE OR REPLACE TRIGGER offline_mcp_member AFTER UPDATE OR DELETE ON memberships
 FOR EACH ROW EXECUTE FUNCTION offline_mcp_retire();
CREATE OR REPLACE TRIGGER offline_mcp_epoch AFTER UPDATE ON users FOR EACH ROW
 WHEN (NEW.deletion_version<>OLD.deletion_version OR NEW.deletion_scheduled_at IS DISTINCT FROM OLD.deletion_scheduled_at)
 EXECUTE FUNCTION offline_mcp_retire();
CREATE OR REPLACE TRIGGER offline_mcp_delete AFTER INSERT ON privacy_erasure
 FOR EACH ROW EXECUTE FUNCTION offline_mcp_retire();
CREATE OR REPLACE TRIGGER offline_mcp_bot AFTER UPDATE ON bot_profiles FOR EACH ROW
 WHEN (NEW.revision<>OLD.revision OR NOT NEW.enabled OR NEW.role<>OLD.role) EXECUTE FUNCTION offline_mcp_retire();
CREATE OR REPLACE TRIGGER offline_mcp_room AFTER UPDATE ON bot_rooms FOR EACH ROW
 WHEN (NEW.revision<>OLD.revision OR NEW.lead<>OLD.lead OR NEW.members<>OLD.members) EXECUTE FUNCTION offline_mcp_retire();
