-- SQL-owned side tables. Existing personal and calendar rows stay untouched.
CREATE TABLE memory_sources (
 id text PRIMARY KEY, owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 observed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE memory_index (
 id text PRIMARY KEY REFERENCES assistant_memories(id) ON DELETE CASCADE,
 owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 workspace text NOT NULL DEFAULT '',
 audience text NOT NULL CHECK(audience IN ('personal','shared','workspace','thread','bot','group')),
 room text, revision int, version int NOT NULL CHECK(version>0), supersedes int,
 status text NOT NULL CHECK(status IN ('confirmed','candidate')),
 subject text, tags text[] NOT NULL DEFAULT '{}',
 source_ref text NOT NULL, source_at timestamptz NOT NULL,
 observed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 membership text, link_digest text, channel text NOT NULL, link_id text, origin text, source_digest text,
 expires_at timestamptz, semantic boolean NOT NULL DEFAULT false,
 embedding vector(1536), model text,
 job text NOT NULL DEFAULT 'queued' CHECK(job IN ('queued','claimed','running','done','failed')),
 due timestamptz NOT NULL DEFAULT now(), attempt int NOT NULL DEFAULT 0,
 CHECK ((room IS NOT NULL)=(audience IN ('bot','group','thread'))),
 CHECK ((revision IS NOT NULL)=(audience IN ('bot','group'))),
 CHECK (workspace='' OR audience NOT IN ('personal','shared')),
 CHECK (audience<>'workspace' OR workspace<>''),
 CHECK ((channel IN ('telegram','whatsapp'))=(link_id IS NOT NULL)),
 CHECK (semantic OR embedding IS NULL)
);
CREATE INDEX memory_owner ON memory_index(owner_id,workspace,audience,room,revision);
CREATE INDEX memory_due ON memory_index(due,id) WHERE job IN ('queued','claimed','running');
CREATE INDEX memory_expiry ON memory_index(expires_at) WHERE expires_at IS NOT NULL;
CREATE TABLE memory_sessions (
 id text PRIMARY KEY, owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 membership text, link_digest text, workspace text NOT NULL, room text, revision int, channel text NOT NULL, link_id text,
 evidence jsonb NOT NULL, remote boolean NOT NULL DEFAULT false,
 opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '10 minutes',
 CHECK(jsonb_typeof(evidence)='array' AND jsonb_array_length(evidence)<=12)
);
CREATE INDEX memory_lifetime ON memory_sessions(expires_at);
-- Keep output provenance after working sessions expire. Never copy the answer.
CREATE TABLE memory_outputs (
 id text PRIMARY KEY REFERENCES chat_messages(id) ON DELETE CASCADE
);
-- Check original user input, channel binding and audience at every use.
CREATE VIEW memory_authorized AS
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
