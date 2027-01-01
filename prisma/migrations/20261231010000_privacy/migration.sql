-- Keep a local deletion fence even if identity deletion fails after app purge.
-- subject is a domain-separated digest. Only unfinished work needs the Clerk ID.
CREATE FUNCTION privacy_subject(u text) RETURNS bytea LANGUAGE sql IMMUTABLE STRICT AS $$
 SELECT sha256(convert_to('erase/v1/'||u,'UTF8'))
$$;
ALTER TABLE users ADD COLUMN style_version uuid DEFAULT gen_random_uuid(), ADD COLUMN deletion_version uuid NOT NULL DEFAULT gen_random_uuid();
CREATE TABLE privacy_erasure (
 subject bytea PRIMARY KEY, ticket uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 actor text, due timestamptz NOT NULL, stage text NOT NULL CHECK(stage IN ('grace','local','identity','done')),
 lease timestamptz, fence int NOT NULL DEFAULT 0, attempts int NOT NULL DEFAULT 0,
 retry_at timestamptz NOT NULL DEFAULT now(), reason text CHECK(reason IN ('hold','local','identity','storage')),
 completed timestamptz,
 CHECK ((stage='done')=(actor IS NULL)), CHECK(actor IS NULL OR subject=privacy_subject(actor))
);
-- Legacy requests need fresh confirmation before a new worker can erase data.
CREATE TABLE privacy_exports (
 ticket uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id text NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
 state text NOT NULL CHECK(state IN ('queued','building','ready','failed','expired')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), expires timestamptz NOT NULL,
 lease timestamptz, fence int NOT NULL DEFAULT 0, pages int NOT NULL DEFAULT 0,
 hashes text[] NOT NULL DEFAULT '{}', cursor_key text NOT NULL DEFAULT '', category int NOT NULL DEFAULT 0, bytes int NOT NULL DEFAULT 0,
 CHECK(pages BETWEEN 0 AND 512), CHECK(bytes BETWEEN 0 AND 33554432)
);
CREATE INDEX privacy_exports_expiry ON privacy_exports(expires);
CREATE TABLE privacy_webhooks (
 subject bytea PRIMARY KEY, event_at bigint NOT NULL, removed boolean NOT NULL,
 source text NOT NULL, revision bigint NOT NULL, role text
);
CREATE FUNCTION privacy_open(u text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT NOT EXISTS(SELECT FROM privacy_erasure WHERE subject=privacy_subject(u))
$$;
-- New memberships and changes of authority get a fresh epoch, even with a reused external ID.
ALTER TABLE memberships ADD COLUMN access_since timestamptz NOT NULL DEFAULT '-infinity',
 ADD COLUMN access_key uuid NOT NULL DEFAULT gen_random_uuid();
CREATE FUNCTION privacy_since(u text, w text) RETURNS timestamptz LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN w IS NULL THEN '-infinity'::timestamptz ELSE coalesce(
 (SELECT access_since FROM memberships WHERE user_id=u AND org_id=w),'infinity'::timestamptz) END
$$;
CREATE FUNCTION privacy_valid(u text,w text,observed timestamptz) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT privacy_open(u) AND observed>=privacy_since(u,w)
$$;
CREATE FUNCTION privacy_grant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' OR (NEW.role,NEW.id,NEW.user_id,NEW.org_id) IS DISTINCT FROM (OLD.role,OLD.id,OLD.user_id,OLD.org_id) THEN
   NEW.access_since:=clock_timestamp(); NEW.access_key:=gen_random_uuid();
 ELSE NEW.access_since:=OLD.access_since; NEW.access_key:=OLD.access_key;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER renew_authority BEFORE INSERT OR UPDATE ON memberships FOR EACH ROW EXECUTE FUNCTION privacy_grant();
-- Fence old work before access can be reacquired. Dispatched approvals retain their original receipts.
CREATE FUNCTION privacy_retire() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.access_key=OLD.access_key THEN RETURN NEW; END IF;
 UPDATE assistant_intents SET state='failed',reason='revoked',input=NULL,ended_at=clock_timestamp(),version=version+1
 WHERE owner_id=OLD.user_id AND workspace=OLD.org_id AND ended_at IS NULL;
 UPDATE assistant_tasks SET state='failed',result=NULL,paused=true,version=version+1,"leaseUntil"=NULL WHERE user_id=OLD.user_id AND workspace=OLD.org_id
 AND kind<>'approval' AND state IN ('queued','running','verifying','waiting_for_event','waiting_for_approval');
 UPDATE memory_index SET membership=NULL,embedding=NULL,tags='{}',job='failed',version=version+1
 WHERE owner_id=OLD.user_id AND workspace=OLD.org_id AND membership IS NOT NULL;
 DELETE FROM memory_sessions WHERE owner_id=OLD.user_id AND workspace=OLD.org_id;
 UPDATE bot_work SET result=NULL WHERE root IN (SELECT t.id FROM bot_turns t JOIN bot_rooms r ON r.id=t.room
 WHERE r.owner_id=OLD.user_id AND r.scope=OLD.org_id) AND result IS NOT NULL;
 RETURN OLD;
END $$;
CREATE TRIGGER retire_authority AFTER DELETE OR UPDATE ON memberships FOR EACH ROW EXECUTE FUNCTION privacy_retire();
CREATE FUNCTION privacy_detach() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND (NEW.external_chat_id,NEW.channel,NEW.user_id,NEW.linked_at)
 IS NOT DISTINCT FROM (OLD.external_chat_id,OLD.channel,OLD.user_id,OLD.linked_at) THEN RETURN NEW; END IF;
 UPDATE assistant_intents SET state='failed',reason='revoked',input=NULL,ended_at=clock_timestamp(),version=version+1
 WHERE owner_id=OLD.user_id AND link_id=OLD.id AND ended_at IS NULL;
 UPDATE assistant_events e SET delivery='skipped'
 WHERE e.delivery_link_id=OLD.id AND e.delivery IN ('queued','summary_queued')
 AND EXISTS(SELECT FROM assistant_tasks t WHERE t.id=e."taskId" AND t.user_id=OLD.user_id);
 UPDATE memory_index SET link_digest=NULL,embedding=NULL,tags='{}',job='failed',version=version+1
 WHERE owner_id=OLD.user_id AND link_id=OLD.id;
 DELETE FROM memory_sessions WHERE owner_id=OLD.user_id AND link_id=OLD.id;
 RETURN OLD;
END $$;
CREATE TRIGGER detach_authority AFTER DELETE OR UPDATE ON channel_links FOR EACH ROW EXECUTE FUNCTION privacy_detach();
-- A stale importer cannot recreate a purged account or write a non-FK orphan.
CREATE FUNCTION privacy_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE u text;
BEGIN
 IF TG_ARGV[0]='tenant' THEN u:=NEW.tenant_id;
 ELSIF TG_ARGV[0]='owner' THEN u:=NEW.owner_id;
 ELSIF TG_ARGV[0]='id' THEN u:=NEW.id;
 ELSE u:=NEW.user_id; END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended(u,529));
 IF NOT privacy_open(u) THEN RAISE EXCEPTION 'Account unavailable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER prevent_recreation BEFORE INSERT ON users FOR EACH ROW EXECUTE FUNCTION privacy_write('id');
CREATE TRIGGER protect_membership BEFORE INSERT OR UPDATE ON memberships FOR EACH ROW EXECUTE FUNCTION privacy_write('user');
CREATE TRIGGER protect_connector BEFORE INSERT OR UPDATE ON corsair_accounts FOR EACH ROW EXECUTE FUNCTION privacy_write('tenant');
CREATE TRIGGER protect_sync BEFORE INSERT OR UPDATE ON sync_items FOR EACH ROW EXECUTE FUNCTION privacy_write('user');
CREATE TRIGGER protect_link BEFORE INSERT OR UPDATE ON link_codes FOR EACH ROW EXECUTE FUNCTION privacy_write('user');
CREATE TRIGGER protect_intent BEFORE INSERT ON assistant_intents FOR EACH ROW EXECUTE FUNCTION privacy_write('owner');
CREATE TRIGGER protect_task BEFORE INSERT ON assistant_tasks FOR EACH ROW EXECUTE FUNCTION privacy_write('user');
CREATE TRIGGER protect_note BEFORE INSERT OR UPDATE ON assistant_memories FOR EACH ROW EXECUTE FUNCTION privacy_write('user');
CREATE INDEX bot_work_retire ON bot_work(ended_at) WHERE result IS NOT NULL;
-- Only unambiguous single-adapter reads narrow the conservative default.
ALTER TABLE assistant_intents ADD COLUMN capability text NOT NULL DEFAULT '*';
CREATE FUNCTION intent_grant(u text,w text,cap text) RETURNS bytea LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN cap='*' THEN assistant_grants(u,w)

 ELSE (SELECT sha256(convert_to(coalesce(jsonb_agg(jsonb_build_array(a.id,a.integration_id,
   extract(epoch FROM a.updated_at),a.tenant_id) ORDER BY a.id)::text,'[]'),'UTF8'))
 FROM corsair_accounts a JOIN corsair_integrations i ON a.integration_id=i.id
 WHERE a.tenant_id=u AND i.name=cap) END
$$;
CREATE OR REPLACE FUNCTION bot_room_open(r bot_rooms) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM chat_conversations c WHERE c.id=r.id AND c.user_id=r.owner_id AND c.workspace IS NOT DISTINCT FROM nullif(r.scope,'') AND privacy_valid(c.user_id,c.workspace,c.created_at))
 AND (SELECT count(*) FROM bot_profiles p WHERE p.id=ANY(r.members) AND p.owner_id=r.owner_id
      AND p.scope=r.scope AND p.enabled)=cardinality(r.members)
$$;
CREATE OR REPLACE VIEW memory_authorized AS
 SELECT x.* FROM memory_index x
 JOIN assistant_memories m ON m.id=x.id AND m.user_id=x.owner_id AND m.scope='v2'
 WHERE privacy_valid(x.owner_id,nullif(x.workspace,''),x.observed_at) AND (x.workspace='' OR EXISTS (SELECT FROM memberships w WHERE w.user_id=x.owner_id AND w.org_id=x.workspace AND w.id=x.membership))
 AND (x.link_id IS NULL OR EXISTS (SELECT FROM channel_links l WHERE l.user_id=x.owner_id AND l.id=x.link_id AND l.channel=x.channel
 AND encode(sha256(convert_to(l.external_chat_id,'UTF8')),'hex')=x.link_digest))
 AND (x.origin IS NULL OR EXISTS (
 SELECT FROM chat_messages q JOIN chat_conversations c ON c.id=q.conversation_id
 WHERE q.role='user' AND q.id=x.source_ref AND q.conversation_id=x.origin AND c.user_id=x.owner_id
 AND c.workspace IS NOT DISTINCT FROM nullif(x.workspace,'')
 AND encode(sha256(convert_to(q.content,'UTF8')),'hex')=x.source_digest))
 AND (x.revision IS NULL OR EXISTS (SELECT FROM bot_rooms r WHERE r.id=x.room AND r.owner_id=x.owner_id
 AND r.scope=x.workspace AND r.revision=x.revision AND bot_room_open(r)));
-- Invalidate an inventory when its source is withdrawn. Active reads recheck
-- state after object download. Owner deletion also verifies the folder is empty.
CREATE FUNCTION privacy_invalidate() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE u text;
BEGIN
 IF TG_ARGV[0]='owner' THEN u:=OLD.owner_id; ELSE u:=OLD.user_id; END IF;
 UPDATE privacy_exports SET state='expired' WHERE owner_id=u AND state<>'expired';
 RETURN OLD;
END $$;
CREATE TRIGGER invalidate_note AFTER UPDATE OR DELETE ON assistant_memories FOR EACH ROW EXECUTE FUNCTION privacy_invalidate('user');
CREATE TRIGGER invalidate_chat AFTER DELETE ON chat_conversations FOR EACH ROW EXECUTE FUNCTION privacy_invalidate('user');
CREATE TRIGGER invalidate_bot AFTER UPDATE OF revision OR DELETE ON bot_rooms FOR EACH ROW EXECUTE FUNCTION privacy_invalidate('owner');
CREATE TRIGGER invalidate_link AFTER UPDATE OR DELETE ON channel_links FOR EACH ROW EXECUTE FUNCTION privacy_invalidate('user');
CREATE FUNCTION privacy_source(e corsair_entities,a corsair_accounts) RETURNS text LANGUAGE sql STABLE AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array(e.id,e.version,e.updated_at,a.id,a.tenant_id,a.updated_at)::text,'UTF8')),'hex')
$$;
-- Personal caches are derived. Do not remove provider objects or org records.
CREATE FUNCTION privacy_mail_retired() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.tenant_id NOT LIKE 'org:%' AND EXISTS(SELECT FROM corsair_integrations WHERE id=OLD.integration_id AND name IN ('gmail','outlook')) THEN
  DELETE FROM email_embeddings WHERE user_id=OLD.tenant_id;
  DELETE FROM thread_summaries WHERE user_id=OLD.tenant_id;
  DELETE FROM sent_message_samples WHERE user_id=OLD.tenant_id;
  DELETE FROM style_profiles WHERE user_id=OLD.tenant_id;
  UPDATE privacy_exports SET state='expired' WHERE owner_id=OLD.tenant_id;
 END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER retire_mail AFTER DELETE OR UPDATE OF tenant_id,integration_id ON corsair_accounts
 FOR EACH ROW EXECUTE FUNCTION privacy_mail_retired();
