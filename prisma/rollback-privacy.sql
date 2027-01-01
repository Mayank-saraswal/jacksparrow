-- Offline only. Never drop a purge fence, webhook watermark or outstanding private archive.
BEGIN;
LOCK TABLE users, memberships, assistant_intents, privacy_erasure, privacy_exports, privacy_webhooks
 IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $$ BEGIN
 IF EXISTS(SELECT FROM users WHERE style_version IS NULL) OR EXISTS(SELECT FROM privacy_erasure) OR EXISTS(SELECT FROM privacy_exports) OR EXISTS(SELECT FROM privacy_webhooks)
 OR EXISTS(SELECT FROM memberships WHERE access_since<>'-infinity') OR EXISTS(SELECT FROM assistant_intents WHERE capability<>'*')
 THEN RAISE EXCEPTION 'Privacy rollback would remove active fences'; END IF;
END $$;
CREATE OR REPLACE FUNCTION bot_room_open(r bot_rooms) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT (r.scope='' OR EXISTS(SELECT 1 FROM memberships m WHERE m.org_id=r.scope AND m.user_id=r.owner_id))
 AND (SELECT count(*) FROM bot_profiles p WHERE p.id=ANY(r.members) AND p.owner_id=r.owner_id
      AND p.scope=r.scope AND p.enabled)=cardinality(r.members)
$$;
CREATE OR REPLACE VIEW memory_authorized AS
 SELECT x.* FROM memory_index x
 JOIN assistant_memories m ON m.id=x.id AND m.user_id=x.owner_id AND m.scope='v2'
 WHERE (x.workspace='' OR EXISTS (SELECT FROM memberships w WHERE w.user_id=x.owner_id AND w.org_id=x.workspace AND w.id=x.membership))
 AND (x.link_id IS NULL OR EXISTS (SELECT FROM channel_links l WHERE l.user_id=x.owner_id AND l.id=x.link_id AND l.channel=x.channel
 AND encode(sha256(convert_to(l.external_chat_id,'UTF8')),'hex')=x.link_digest))
 AND (x.origin IS NULL OR EXISTS (
 SELECT FROM chat_messages q JOIN chat_conversations c ON c.id=q.conversation_id
 WHERE q.role='user' AND q.id=x.source_ref AND q.conversation_id=x.origin AND c.user_id=x.owner_id
 AND c.workspace IS NOT DISTINCT FROM nullif(x.workspace,'')
 AND encode(sha256(convert_to(q.content,'UTF8')),'hex')=x.source_digest))
 AND (x.revision IS NULL OR EXISTS (SELECT FROM bot_rooms r WHERE r.id=x.room AND r.owner_id=x.owner_id
 AND r.scope=x.workspace AND r.revision=x.revision AND bot_room_open(r)));

DROP TRIGGER invalidate_note ON assistant_memories;
DROP TRIGGER invalidate_chat ON chat_conversations;
DROP TRIGGER invalidate_bot ON bot_rooms;
DROP TRIGGER invalidate_link ON channel_links;
DROP FUNCTION privacy_invalidate();
DROP TRIGGER retire_mail ON corsair_accounts;
DROP FUNCTION privacy_mail_retired(),privacy_source(corsair_entities,corsair_accounts);
DROP TRIGGER prevent_recreation ON users;
DROP TRIGGER protect_membership ON memberships;
DROP TRIGGER protect_connector ON corsair_accounts;
DROP TRIGGER protect_sync ON sync_items;
DROP TRIGGER protect_link ON link_codes;
DROP TRIGGER protect_intent ON assistant_intents;
DROP TRIGGER protect_task ON assistant_tasks;
DROP TRIGGER protect_note ON assistant_memories;
DROP TRIGGER detach_authority ON channel_links;
DROP TRIGGER renew_authority ON memberships;
DROP TRIGGER retire_authority ON memberships;
DROP INDEX bot_work_retire;
ALTER TABLE assistant_intents DROP COLUMN capability;
DROP FUNCTION privacy_write(),privacy_grant(),privacy_retire(),privacy_detach(),intent_grant(text,text,text);
DROP FUNCTION privacy_valid(text,text,timestamptz);
DROP FUNCTION privacy_since(text,text),privacy_open(text);
ALTER TABLE memberships DROP COLUMN access_since,DROP COLUMN access_key;
ALTER TABLE users DROP COLUMN deletion_version,DROP COLUMN style_version;
DROP TABLE privacy_erasure,privacy_exports,privacy_webhooks;
DROP FUNCTION privacy_subject(text);
COMMIT;
