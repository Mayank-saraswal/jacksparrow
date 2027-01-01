-- SQL-owned operational state, accessed by parameterized Prisma transactions.
-- A change detector only. Each adapter still verifies live authorization.
CREATE FUNCTION assistant_grants(owner_key text, workspace_key text) RETURNS bytea
LANGUAGE sql STABLE AS $$
 SELECT sha256(convert_to(coalesce(jsonb_agg(jsonb_build_array(a.id,a.integration_id,
   extract(epoch FROM a.updated_at),a.tenant_id) ORDER BY a.id)::text,'[]'),'UTF8'))
 FROM corsair_accounts a WHERE a.tenant_id=owner_key OR a.tenant_id='org:'||workspace_key
$$;
CREATE TABLE assistant_intents (
 grants bytea NOT NULL, tools text[] NOT NULL DEFAULT '{}',
 id text PRIMARY KEY, seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 workspace text, channel text NOT NULL CHECK (channel IN ('web','telegram','whatsapp')),
 conversation text REFERENCES chat_conversations(id) ON DELETE SET NULL,
 link_id text, digest text NOT NULL, input jsonb,
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','running','completed','canceled','review','expired','failed')),
 phase text NOT NULL DEFAULT 'accepted' CHECK(phase IN ('accepted','executing','generation','tool','delivery')),
 version int NOT NULL DEFAULT 1, attempts int NOT NULL DEFAULT 0, reason text,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), started_at timestamptz,
 available_at timestamptz NOT NULL DEFAULT now(), lease_until timestamptz, ended_at timestamptz,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '15 minutes',
 tokens int, calls int NOT NULL DEFAULT 0,
 CHECK ((channel='web')=(link_id IS NULL))
);
CREATE INDEX intents_lane ON assistant_intents (conversation,seq) WHERE state IN ('queued','running');
CREATE INDEX intents_due ON assistant_intents (available_at,seq) WHERE state='queued';
CREATE INDEX intents_interrupt ON assistant_intents (lease_until) WHERE state='running';
CREATE INDEX intents_owner ON assistant_intents(owner_id,seq DESC);
CREATE INDEX intents_workspace ON assistant_intents(workspace,owner_id) WHERE state IN ('queued','running');
CREATE INDEX intents_gc ON assistant_intents(ended_at) WHERE ended_at IS NOT NULL;
CREATE INDEX assistant_fair_due ON assistant_tasks ("wakeAt",user_id,id)
 WHERE NOT paused AND state IN ('queued','waiting_for_event');
CREATE INDEX assistant_lost_lease ON assistant_tasks ("leaseUntil",id)
 WHERE NOT paused AND state IN ('running','verifying');
CREATE INDEX chat_recent_order ON chat_messages(conversation_id,created_at DESC,id DESC);
CREATE INDEX assistant_pending_notice ON assistant_events ("createdAt",id)
 WHERE delivery IN ('queued','summary_queued');
CREATE FUNCTION notify_intent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.ended_at IS NOT NULL AND OLD.ended_at IS NULL THEN
   PERFORM pg_notify('hedwigs_changes',json_build_object('owner',NEW.owner_id,'type','assistant')::text);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER intent_finished AFTER UPDATE ON assistant_intents FOR EACH ROW EXECUTE FUNCTION notify_intent();

CREATE TABLE assistant_capacity (
 provider text NOT NULL, tenant text NOT NULL, failures int NOT NULL DEFAULT 0,
 ready_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(provider,tenant)
);
CREATE TABLE assistant_slots (
 trace text NOT NULL,
 id text PRIMARY KEY, provider text NOT NULL, tenant text NOT NULL, owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 started_at timestamptz NOT NULL DEFAULT clock_timestamp(), deadline timestamptz NOT NULL, ended_at timestamptz, outcome text
);
CREATE INDEX slots_trace ON assistant_slots(owner_id,tenant,started_at DESC);
CREATE INDEX slots_busy ON assistant_slots(provider,tenant,deadline) WHERE ended_at IS NULL;
CREATE INDEX slots_retention ON assistant_slots(deadline);
CREATE TABLE assistant_mail_cursor (
 account_id text PRIMARY KEY REFERENCES corsair_accounts(id) ON DELETE CASCADE,
 binding text NOT NULL, since_at timestamptz NOT NULL, until_at timestamptz NOT NULL, page text,
 ready_at timestamptz NOT NULL DEFAULT now(), version int NOT NULL DEFAULT 0,
 failures int NOT NULL DEFAULT 0, outcome text
);
CREATE INDEX mail_page_due ON assistant_mail_cursor(ready_at);
CREATE TABLE assistant_sync_outbox (
 id text PRIMARY KEY, account_id text NOT NULL REFERENCES corsair_accounts(id) ON DELETE CASCADE,
 entity text NOT NULL, revision text NOT NULL, plugin text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), due_at timestamptz NOT NULL DEFAULT now(),
 attempts int NOT NULL DEFAULT 0, state text NOT NULL DEFAULT 'queued'
);
CREATE INDEX sync_due ON assistant_sync_outbox(due_at,id) WHERE state='queued';
CREATE INDEX sync_gc ON assistant_sync_outbox(created_at) WHERE state='delivered';
