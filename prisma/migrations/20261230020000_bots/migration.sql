-- Additive operational state. Existing threads are never renamed or merged.
-- Empty scope is personal. The digest names an identity and grants no authority.
CREATE FUNCTION hedwigs_primary(u text, s text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
 WITH k AS (SELECT encode(sha256(convert_to(length(u)::text||':'||u||s,'UTF8')),'hex') AS h)
 SELECT (substr(h,1,12)||'8'||substr(h,14,3)||'a'||substr(h,18,15))::uuid::text FROM k
$$;
CREATE TABLE bot_profiles (
 id text PRIMARY KEY, owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 scope text NOT NULL, name text NOT NULL CHECK (name ~ '^[A-Za-z][A-Za-z0-9_-]{0,23}$'),
 role text NOT NULL CHECK (role IN ('primary','analyst','writer','planner')),
 enabled boolean NOT NULL DEFAULT true, revision int NOT NULL DEFAULT 1,
 reminders boolean NOT NULL DEFAULT false, gmail_key text,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(owner_id,scope,id),
 CHECK(scope='' OR (gmail_key IS NULL AND NOT reminders)),
 CHECK(role<>'primary' OR (enabled AND id=hedwigs_primary(owner_id,scope) AND name='Hedwigs'))
);
CREATE UNIQUE INDEX bot_primary_once ON bot_profiles(owner_id,scope) WHERE role='primary';
CREATE UNIQUE INDEX bot_handle ON bot_profiles(owner_id,scope,lower(name));
CREATE INDEX bot_roster ON bot_profiles(owner_id,scope,created_at,id);
CREATE TABLE bot_rooms (
 id text PRIMARY KEY REFERENCES chat_conversations(id) ON DELETE CASCADE CHECK (id LIKE 'bot-%'),
 owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE, scope text NOT NULL,
 name text NOT NULL, kind text NOT NULL CHECK(kind IN ('direct','group')),
 lead text NOT NULL, members text[] NOT NULL,
 revision int NOT NULL DEFAULT 1, seen bigint NOT NULL DEFAULT 0,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(owner_id,scope,lead) REFERENCES bot_profiles(owner_id,scope,id) ON DELETE CASCADE,
 CHECK(lead=ANY(members) AND array_position(members,NULL) IS NULL AND
  ((kind='direct' AND cardinality(members)=1) OR (kind='group' AND cardinality(members) BETWEEN 2 AND 6)))
);
CREATE UNIQUE INDEX bot_one_direct ON bot_rooms(lead) WHERE kind='direct';
CREATE INDEX bot_room_inbox ON bot_rooms(owner_id,scope,updated_at DESC);
-- Actual messages are in chat_messages. seq is the ingress order, independent
-- of completion timestamps. Keep attribution after intent tombstone cleanup.
CREATE TABLE bot_turns (
 id text PRIMARY KEY, room text NOT NULL REFERENCES bot_rooms(id) ON DELETE CASCADE,
 seq bigint NOT NULL UNIQUE, audience int NOT NULL, speaker text NOT NULL,
 recipients text[] NOT NULL CHECK(cardinality(recipients) BETWEEN 1 AND 2),
 deadline timestamptz NOT NULL, calls int NOT NULL DEFAULT 0 CHECK(calls BETWEEN 0 AND 4),
 reserved int NOT NULL DEFAULT 0 CHECK(reserved BETWEEN 0 AND 2),
 units int NOT NULL DEFAULT 0 CHECK(units BETWEEN 0 AND 48000),
 receipt jsonb, completed_at timestamptz
);
CREATE INDEX bot_timeline ON bot_turns(room,audience,seq DESC);
CREATE TABLE bot_work (
 id text PRIMARY KEY, root text NOT NULL REFERENCES bot_turns(id) ON DELETE CASCADE,
 recipient text NOT NULL, profile_revision int NOT NULL, fence int NOT NULL,
 attempt int NOT NULL CHECK(attempt BETWEEN 1 AND 3),
 state text NOT NULL CHECK(state IN ('running','complete','failed','stopped')),
 evidence text[] NOT NULL, result text, tier text NOT NULL,
 started_at timestamptz NOT NULL DEFAULT clock_timestamp(), ended_at timestamptz,
 usage jsonb, UNIQUE(root,recipient)
);
CREATE FUNCTION bot_room_open(r bot_rooms) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT (r.scope='' OR EXISTS(SELECT 1 FROM memberships m WHERE m.org_id=r.scope AND m.user_id=r.owner_id))
 AND (SELECT count(*) FROM bot_profiles p WHERE p.id=ANY(r.members) AND p.owner_id=r.owner_id
      AND p.scope=r.scope AND p.enabled)=cardinality(r.members)
$$;
CREATE FUNCTION bot_current(key text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM bot_turns t JOIN bot_rooms r ON r.id=t.room
 JOIN assistant_intents a ON a.id=t.id AND a.conversation=r.id
 WHERE t.id=key AND t.audience=r.revision AND a.owner_id=r.owner_id
 AND a.workspace IS NOT DISTINCT FROM nullif(r.scope,'') AND a.channel='web'
 AND (t.receipt->>'kind' IS DISTINCT FROM 'priority' OR a.grants=assistant_grants(a.owner_id,a.workspace))
 AND t.speaker=ANY(r.members) AND t.recipients <@ r.members AND bot_room_open(r))
$$;
-- Only scoped rooms need cancellation propagation. No work on ordinary reminders.
CREATE FUNCTION bot_close_work() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE bot_turns SET reserved=0 WHERE id=NEW.id;
 UPDATE bot_work SET state='stopped',ended_at=clock_timestamp(),result=NULL
 WHERE root=NEW.id AND state IN ('running','complete');
 RETURN NEW;
END $$;
CREATE TRIGGER bot_stopped AFTER UPDATE ON assistant_intents FOR EACH ROW
 WHEN (NEW.conversation LIKE 'bot-%' AND OLD.ended_at IS NULL AND NEW.ended_at IS NOT NULL AND NEW.state<>'completed')
 EXECUTE FUNCTION bot_close_work();

-- Keyset batch for staged backfill. Roster reads also materialize on demand.
CREATE FUNCTION backfill_bot_owners(after_id text, batch_size int) RETURNS text LANGUAGE sql AS $$
 WITH batch AS (SELECT id FROM users WHERE id>after_id ORDER BY id LIMIT least(greatest(batch_size,1),500)),
 saved AS (INSERT INTO bot_profiles(id,owner_id,scope,name,role)
 SELECT hedwigs_primary(id,''),id,'','Hedwigs','primary' FROM batch ON CONFLICT DO NOTHING)
 SELECT max(id) FROM batch
$$;
CREATE VIEW bot_legacy_threads AS
 SELECT id,user_id,workspace,hedwigs_primary(user_id,coalesce(workspace,'')) AS bot_id
 FROM chat_conversations WHERE id NOT LIKE 'bot-%';
