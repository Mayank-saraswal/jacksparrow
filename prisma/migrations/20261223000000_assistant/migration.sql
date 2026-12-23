-- Repair missing historical chat tables when installing on an existing database.
CREATE TABLE IF NOT EXISTS "chat_conversations" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'New Chat',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "chat_conversations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chat_conversations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE IF NOT EXISTS "chat_messages" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chat_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "chat_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "chat_conversations_user_id_updated_at_idx" ON "chat_conversations"("user_id", "updated_at" DESC);
CREATE INDEX IF NOT EXISTS "chat_messages_conversation_id_created_at_idx" ON "chat_messages"("conversation_id", "created_at" ASC);
-- CreateEnum
CREATE TYPE "TaskState" AS ENUM ('queued', 'running', 'waiting_for_approval', 'waiting_for_event', 'verifying', 'completed', 'failed', 'canceled');

-- AlterTable
ALTER TABLE "pending_actions" ADD COLUMN     "binding" TEXT,
ADD COLUMN     "claimed_at" TIMESTAMPTZ,
ADD COLUMN     "conversation_id" TEXT,
ADD COLUMN     "expires_at" TIMESTAMPTZ,
ADD COLUMN     "outcome" TEXT,
ADD COLUMN     "task_id" TEXT;

-- AlterTable
ALTER TABLE "user_preferences" ADD COLUMN     "notify" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "recall" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "time_zone" TEXT NOT NULL DEFAULT 'UTC';

-- AlterTable
ALTER TABLE "scheduled_emails" ADD COLUMN     "binding" TEXT;

-- AlterTable
ALTER TABLE "chat_conversations" ADD COLUMN     "summary" TEXT,
ADD COLUMN     "workspace" TEXT;

-- CreateTable
CREATE TABLE "assistant_tasks" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "conversation_id" TEXT,
    "workspace" TEXT,
    "goal" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "state" "TaskState" NOT NULL DEFAULT 'queued',
    "scope" JSONB NOT NULL DEFAULT '{}',
    "timeZone" TEXT NOT NULL DEFAULT 'UTC',
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "wakeAt" TIMESTAMPTZ,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "leaseUntil" TIMESTAMPTZ,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "budget" INTEGER NOT NULL DEFAULT 3,
    "version" INTEGER NOT NULL DEFAULT 0,
    "result" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "assistant_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_runs" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL,
    "state" "TaskState" NOT NULL,
    "startedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMPTZ,

    CONSTRAINT "assistant_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_events" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "seen" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_memories" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'personal',
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "assistant_memories_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "assistant_tasks_user_id_updatedAt_idx" ON "assistant_tasks"("user_id", "updatedAt");

-- CreateIndex
CREATE INDEX "assistant_tasks_state_wakeAt_idx" ON "assistant_tasks"("state", "wakeAt");

-- CreateIndex
CREATE INDEX "assistant_tasks_state_expiresAt_idx" ON "assistant_tasks"("state", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "assistant_runs_taskId_attempt_key" ON "assistant_runs"("taskId", "attempt");

-- CreateIndex
CREATE UNIQUE INDEX "assistant_events_taskId_key_key" ON "assistant_events"("taskId", "key");

-- CreateIndex
CREATE INDEX "assistant_memories_user_id_updatedAt_idx" ON "assistant_memories"("user_id", "updatedAt");

-- AddForeignKey
ALTER TABLE "assistant_tasks" ADD CONSTRAINT "assistant_tasks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_runs" ADD CONSTRAINT "assistant_runs_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "assistant_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_events" ADD CONSTRAINT "assistant_events_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "assistant_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_memories" ADD CONSTRAINT "assistant_memories_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Only an invalidation hint. Never include document content or credentials.
CREATE FUNCTION hedwigs_changed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_id text; topic text := 'assistant';
BEGIN
  owner_id := COALESCE(NEW.user_id, OLD.user_id);
  IF TG_TABLE_NAME = 'sync_items' THEN topic := COALESCE(NEW.type, OLD.type); END IF;
  PERFORM pg_notify('hedwigs_changes', json_build_object('owner',owner_id,'type',topic)::text);
  RETURN NULL;
END $$;
CREATE TRIGGER sync_changed AFTER INSERT OR UPDATE OR DELETE ON sync_items FOR EACH ROW EXECUTE FUNCTION hedwigs_changed();
CREATE TRIGGER task_changed AFTER INSERT OR UPDATE OR DELETE ON assistant_tasks FOR EACH ROW EXECUTE FUNCTION hedwigs_changed();
CREATE TRIGGER pending_changed AFTER INSERT OR UPDATE OR DELETE ON pending_actions FOR EACH ROW EXECUTE FUNCTION hedwigs_changed();

-- A review ID always names one immutable revision. Edits insert a new ID.
CREATE FUNCTION hedwigs_freeze_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.user_id, NEW.channel, NEW.kind, NEW.draft_payload, NEW.binding, NEW.expires_at, NEW.task_id)
    IS DISTINCT FROM (OLD.user_id, OLD.channel, OLD.kind, OLD.draft_payload, OLD.binding, OLD.expires_at, OLD.task_id) THEN
    RAISE EXCEPTION 'Create a new approval revision';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER immutable_review BEFORE UPDATE ON pending_actions FOR EACH ROW EXECUTE FUNCTION hedwigs_freeze_review();
