CREATE EXTENSION IF NOT EXISTS vector;
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "corsair_integrations" (
    "id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "name" TEXT NOT NULL,
    "config" JSONB NOT NULL DEFAULT '{}',
    "dek" TEXT,

    CONSTRAINT "corsair_integrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "corsair_accounts" (
    "id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "integration_id" TEXT NOT NULL,
    "config" JSONB NOT NULL DEFAULT '{}',
    "dek" TEXT,

    CONSTRAINT "corsair_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "corsair_entities" (
    "id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "account_id" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "corsair_entities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "corsair_events" (
    "id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "account_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT,

    CONSTRAINT "corsair_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "gmail_backfilled_at" TIMESTAMPTZ,
    "calendar_backfilled_at" TIMESTAMPTZ,
    "outlook_backfilled_at" TIMESTAMPTZ,
    "deletion_scheduled_at" TIMESTAMPTZ,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "channel_links" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "external_chat_id" TEXT NOT NULL,
    "linked_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "channel_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_embeddings" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "corsair_entity_id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "subject_snippet" TEXT NOT NULL,
    "content_hash" TEXT,
    "embedding" vector(1536),
    "indexed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_embeddings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "priority_scores" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "corsair_entity_id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "reason" TEXT,
    "model" TEXT,
    "source" TEXT NOT NULL DEFAULT 'llm',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "priority_scores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pending_actions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "draft_payload" JSONB NOT NULL DEFAULT '{}',
    "corsair_operation_path" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ,

    CONSTRAINT "pending_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_preferences" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "split_inbox_rules" JSONB NOT NULL DEFAULT '{}',
    "shortcut_overrides" JSONB NOT NULL DEFAULT '{}',
    "undo_send_seconds" INTEGER NOT NULL DEFAULT 10,
    "follow_up_days" INTEGER NOT NULL DEFAULT 3,
    "primary_mail_plugin" TEXT NOT NULL DEFAULT 'gmail',
    "default_task_provider" TEXT,
    "default_scheduling_provider" TEXT,

    CONSTRAINT "user_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "snoozed_threads" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "corsair_entity_id" TEXT NOT NULL,
    "snooze_until" TIMESTAMPTZ NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'snoozed',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "woken_at" TIMESTAMPTZ,

    CONSTRAINT "snoozed_threads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scheduled_emails" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "draft_payload" JSONB NOT NULL,
    "send_at" TIMESTAMPTZ NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "inngest_run_id" TEXT,
    "error" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ,

    CONSTRAINT "scheduled_emails_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "follow_ups" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "last_sent_at" TIMESTAMPTZ NOT NULL,
    "remind_at" TIMESTAMPTZ NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'watching',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "follow_ups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sync_items" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "org_id" TEXT,
    "shared_inbox_id" TEXT,
    "corsair_entity_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "snippet" TEXT NOT NULL,
    "thread_id" TEXT,
    "from_name" TEXT,
    "from_email" TEXT,
    "unread" BOOLEAN NOT NULL DEFAULT false,
    "starred" BOOLEAN NOT NULL DEFAULT false,
    "timestamp" TIMESTAMPTZ NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sync_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "link_codes" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "link_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sent_message_samples" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "corsair_entity_id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "to_domain" TEXT NOT NULL,
    "body_text" TEXT NOT NULL,
    "word_count" INTEGER NOT NULL,
    "embedding" vector(1536),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sent_message_samples_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "style_profiles" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "summary" JSONB NOT NULL DEFAULT '{}',
    "sample_count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "style_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "thread_summaries" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "entity_version" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "key_points" JSONB NOT NULL DEFAULT '[]',
    "action_items" JSONB NOT NULL DEFAULT '[]',
    "unanswered_questions" JSONB NOT NULL DEFAULT '[]',
    "model" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "thread_summaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "triage_feedback" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "from_email" TEXT NOT NULL,
    "from_domain" TEXT NOT NULL,
    "signal" TEXT NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "triage_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sender_affinities" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "signal_count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sender_affinities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rule_suggestions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'proposed',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rule_suggestions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organizations" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "gmail_backfilled_at" TIMESTAMPTZ,
    "outlook_backfilled_at" TIMESTAMPTZ,
    "member_level_analytics" BOOLEAN NOT NULL DEFAULT true,
    "default_issue_tracker" TEXT,
    "default_meeting_provider" TEXT,
    "default_support_provider" TEXT,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "memberships" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'member',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shared_inboxes" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "plugin" TEXT NOT NULL,
    "corsair_account_id" TEXT,
    "connected_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shared_inboxes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "thread_assignments" (
    "id" TEXT NOT NULL,
    "shared_inbox_id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "assignee_user_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "support_provider" TEXT,
    "support_ticket_id" TEXT,
    "updated_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "thread_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "thread_comments" (
    "id" TEXT NOT NULL,
    "shared_inbox_id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "author_user_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "thread_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting_summaries" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "meeting_id" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'fireflies',
    "title" TEXT NOT NULL DEFAULT '',
    "tldr" TEXT NOT NULL,
    "key_points" JSONB NOT NULL DEFAULT '[]',
    "action_items" JSONB NOT NULL DEFAULT '[]',
    "attendees" JSONB NOT NULL DEFAULT '[]',
    "occurred_at" TIMESTAMPTZ NOT NULL,
    "model" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meeting_summaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assignment_events" (
    "id" TEXT NOT NULL,
    "shared_inbox_id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "actor_user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "meta" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assignment_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_customers" (
    "id" TEXT NOT NULL,
    "owner_type" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "dodo_customer_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" TEXT NOT NULL,
    "billing_customer_id" TEXT NOT NULL,
    "dodo_subscription_id" TEXT NOT NULL,
    "plan" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "seats" INTEGER NOT NULL DEFAULT 1,
    "current_period_end" TIMESTAMPTZ,
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_records" (
    "id" TEXT NOT NULL,
    "owner_type" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "period_start" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "usage_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "processed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "org_id" TEXT,
    "actor_user_id" TEXT,
    "actorType" TEXT NOT NULL DEFAULT 'user',
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT,
    "ip" TEXT,
    "user_agent" TEXT,
    "meta" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_connections" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "clerk_connection_id" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "protocol" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "enforce_sso" BOOLEAN NOT NULL DEFAULT false,
    "break_glass_user_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sso_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "retention_policies" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "email_days" INTEGER,
    "slack_days" INTEGER,
    "audit_days" INTEGER NOT NULL DEFAULT 365,
    "derived_follows_source" BOOLEAN NOT NULL DEFAULT true,
    "effective_at" TIMESTAMPTZ,
    "updated_by_user_id" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "retention_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_holds" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "scope" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "legal_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_org_stats" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "metric" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,
    "dims" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "daily_org_stats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_conversations" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'New Chat',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "chat_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_messages" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "corsair_accounts_integration_id_idx" ON "corsair_accounts"("integration_id");

-- CreateIndex
CREATE INDEX "corsair_accounts_tenant_id_idx" ON "corsair_accounts"("tenant_id");

-- CreateIndex
CREATE INDEX "corsair_accounts_tenant_id_integration_id_idx" ON "corsair_accounts"("tenant_id", "integration_id");

-- CreateIndex
CREATE INDEX "corsair_entities_account_id_idx" ON "corsair_entities"("account_id");

-- CreateIndex
CREATE INDEX "corsair_entities_account_id_entity_type_idx" ON "corsair_entities"("account_id", "entity_type");

-- CreateIndex
CREATE INDEX "corsair_entities_entity_id_idx" ON "corsair_entities"("entity_id");

-- CreateIndex
CREATE INDEX "corsair_events_account_id_idx" ON "corsair_events"("account_id");

-- CreateIndex
CREATE INDEX "channel_links_user_id_idx" ON "channel_links"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "channel_links_channel_external_chat_id_key" ON "channel_links"("channel", "external_chat_id");

-- CreateIndex
CREATE INDEX "email_embeddings_user_id_idx" ON "email_embeddings"("user_id");

-- CreateIndex
CREATE INDEX "email_embeddings_corsair_entity_id_idx" ON "email_embeddings"("corsair_entity_id");

-- CreateIndex
CREATE INDEX "email_embeddings_thread_id_idx" ON "email_embeddings"("thread_id");

-- CreateIndex
CREATE UNIQUE INDEX "email_embeddings_user_id_corsair_entity_id_key" ON "email_embeddings"("user_id", "corsair_entity_id");

-- CreateIndex
CREATE INDEX "priority_scores_user_id_idx" ON "priority_scores"("user_id");

-- CreateIndex
CREATE INDEX "priority_scores_corsair_entity_id_idx" ON "priority_scores"("corsair_entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "priority_scores_user_id_thread_id_key" ON "priority_scores"("user_id", "thread_id");

-- CreateIndex
CREATE INDEX "pending_actions_user_id_idx" ON "pending_actions"("user_id");

-- CreateIndex
CREATE INDEX "pending_actions_status_idx" ON "pending_actions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "user_preferences_user_id_key" ON "user_preferences"("user_id");

-- CreateIndex
CREATE INDEX "snoozed_threads_user_id_idx" ON "snoozed_threads"("user_id");

-- CreateIndex
CREATE INDEX "snoozed_threads_status_idx" ON "snoozed_threads"("status");

-- CreateIndex
CREATE UNIQUE INDEX "snoozed_threads_user_id_thread_id_key" ON "snoozed_threads"("user_id", "thread_id");

-- CreateIndex
CREATE INDEX "scheduled_emails_user_id_idx" ON "scheduled_emails"("user_id");

-- CreateIndex
CREATE INDEX "scheduled_emails_status_idx" ON "scheduled_emails"("status");

-- CreateIndex
CREATE INDEX "follow_ups_user_id_idx" ON "follow_ups"("user_id");

-- CreateIndex
CREATE INDEX "follow_ups_status_remind_at_idx" ON "follow_ups"("status", "remind_at");

-- CreateIndex
CREATE UNIQUE INDEX "follow_ups_user_id_thread_id_key" ON "follow_ups"("user_id", "thread_id");

-- CreateIndex
CREATE INDEX "sync_items_user_id_timestamp_idx" ON "sync_items"("user_id", "timestamp");

-- CreateIndex
CREATE INDEX "sync_items_user_id_type_timestamp_idx" ON "sync_items"("user_id", "type", "timestamp");

-- CreateIndex
CREATE INDEX "sync_items_org_id_timestamp_idx" ON "sync_items"("org_id", "timestamp");

-- CreateIndex
CREATE INDEX "sync_items_shared_inbox_id_timestamp_idx" ON "sync_items"("shared_inbox_id", "timestamp");

-- CreateIndex
CREATE UNIQUE INDEX "sync_items_user_id_corsair_entity_id_key" ON "sync_items"("user_id", "corsair_entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "link_codes_code_key" ON "link_codes"("code");

-- CreateIndex
CREATE INDEX "link_codes_user_id_idx" ON "link_codes"("user_id");

-- CreateIndex
CREATE INDEX "sent_message_samples_user_id_idx" ON "sent_message_samples"("user_id");

-- CreateIndex
CREATE INDEX "sent_message_samples_user_id_to_domain_idx" ON "sent_message_samples"("user_id", "to_domain");

-- CreateIndex
CREATE UNIQUE INDEX "sent_message_samples_user_id_corsair_entity_id_key" ON "sent_message_samples"("user_id", "corsair_entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "style_profiles_user_id_key" ON "style_profiles"("user_id");

-- CreateIndex
CREATE INDEX "thread_summaries_user_id_thread_id_idx" ON "thread_summaries"("user_id", "thread_id");

-- CreateIndex
CREATE UNIQUE INDEX "thread_summaries_user_id_thread_id_entity_version_key" ON "thread_summaries"("user_id", "thread_id", "entity_version");

-- CreateIndex
CREATE INDEX "triage_feedback_user_id_from_domain_idx" ON "triage_feedback"("user_id", "from_domain");

-- CreateIndex
CREATE INDEX "triage_feedback_user_id_from_email_idx" ON "triage_feedback"("user_id", "from_email");

-- CreateIndex
CREATE INDEX "sender_affinities_user_id_idx" ON "sender_affinities"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "sender_affinities_user_id_key_key" ON "sender_affinities"("user_id", "key");

-- CreateIndex
CREATE INDEX "rule_suggestions_user_id_status_idx" ON "rule_suggestions"("user_id", "status");

-- CreateIndex
CREATE INDEX "memberships_user_id_idx" ON "memberships"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "memberships_org_id_user_id_key" ON "memberships"("org_id", "user_id");

-- CreateIndex
CREATE INDEX "shared_inboxes_org_id_idx" ON "shared_inboxes"("org_id");

-- CreateIndex
CREATE INDEX "thread_assignments_shared_inbox_id_status_idx" ON "thread_assignments"("shared_inbox_id", "status");

-- CreateIndex
CREATE INDEX "thread_assignments_assignee_user_id_idx" ON "thread_assignments"("assignee_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "thread_assignments_shared_inbox_id_thread_id_key" ON "thread_assignments"("shared_inbox_id", "thread_id");

-- CreateIndex
CREATE INDEX "thread_comments_shared_inbox_id_thread_id_idx" ON "thread_comments"("shared_inbox_id", "thread_id");

-- CreateIndex
CREATE INDEX "meeting_summaries_user_id_occurred_at_idx" ON "meeting_summaries"("user_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "meeting_summaries_user_id_meeting_id_key" ON "meeting_summaries"("user_id", "meeting_id");

-- CreateIndex
CREATE INDEX "assignment_events_shared_inbox_id_thread_id_idx" ON "assignment_events"("shared_inbox_id", "thread_id");

-- CreateIndex
CREATE UNIQUE INDEX "billing_customers_dodo_customer_id_key" ON "billing_customers"("dodo_customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "billing_customers_owner_type_owner_id_key" ON "billing_customers"("owner_type", "owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_dodo_subscription_id_key" ON "subscriptions"("dodo_subscription_id");

-- CreateIndex
CREATE INDEX "subscriptions_billing_customer_id_idx" ON "subscriptions"("billing_customer_id");

-- CreateIndex
CREATE INDEX "usage_records_owner_type_owner_id_idx" ON "usage_records"("owner_type", "owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "usage_records_owner_type_owner_id_user_id_metric_period_sta_key" ON "usage_records"("owner_type", "owner_id", "user_id", "metric", "period_start");

-- CreateIndex
CREATE INDEX "audit_logs_org_id_created_at_idx" ON "audit_logs"("org_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_created_at_idx" ON "audit_logs"("actor_user_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_org_id_action_created_at_idx" ON "audit_logs"("org_id", "action", "created_at");

-- CreateIndex
CREATE INDEX "sso_connections_org_id_idx" ON "sso_connections"("org_id");

-- CreateIndex
CREATE UNIQUE INDEX "sso_connections_domain_key" ON "sso_connections"("domain");

-- CreateIndex
CREATE UNIQUE INDEX "retention_policies_org_id_key" ON "retention_policies"("org_id");

-- CreateIndex
CREATE INDEX "legal_holds_org_id_active_idx" ON "legal_holds"("org_id", "active");

-- CreateIndex
CREATE INDEX "daily_org_stats_org_id_metric_date_idx" ON "daily_org_stats"("org_id", "metric", "date");

-- CreateIndex
CREATE UNIQUE INDEX "daily_org_stats_org_id_date_metric_dims_key" ON "daily_org_stats"("org_id", "date", "metric", "dims");

-- CreateIndex
CREATE INDEX "chat_conversations_user_id_updated_at_idx" ON "chat_conversations"("user_id", "updated_at" DESC);

-- CreateIndex
CREATE INDEX "chat_messages_conversation_id_created_at_idx" ON "chat_messages"("conversation_id", "created_at" ASC);

-- AddForeignKey
ALTER TABLE "corsair_accounts" ADD CONSTRAINT "corsair_accounts_integration_id_fkey" FOREIGN KEY ("integration_id") REFERENCES "corsair_integrations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corsair_entities" ADD CONSTRAINT "corsair_entities_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "corsair_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corsair_events" ADD CONSTRAINT "corsair_events_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "corsair_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_links" ADD CONSTRAINT "channel_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_embeddings" ADD CONSTRAINT "email_embeddings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "priority_scores" ADD CONSTRAINT "priority_scores_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_actions" ADD CONSTRAINT "pending_actions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "snoozed_threads" ADD CONSTRAINT "snoozed_threads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_emails" ADD CONSTRAINT "scheduled_emails_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sent_message_samples" ADD CONSTRAINT "sent_message_samples_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "style_profiles" ADD CONSTRAINT "style_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "thread_summaries" ADD CONSTRAINT "thread_summaries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "triage_feedback" ADD CONSTRAINT "triage_feedback_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sender_affinities" ADD CONSTRAINT "sender_affinities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rule_suggestions" ADD CONSTRAINT "rule_suggestions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_inboxes" ADD CONSTRAINT "shared_inboxes_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "thread_assignments" ADD CONSTRAINT "thread_assignments_shared_inbox_id_fkey" FOREIGN KEY ("shared_inbox_id") REFERENCES "shared_inboxes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "thread_comments" ADD CONSTRAINT "thread_comments_shared_inbox_id_fkey" FOREIGN KEY ("shared_inbox_id") REFERENCES "shared_inboxes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_summaries" ADD CONSTRAINT "meeting_summaries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignment_events" ADD CONSTRAINT "assignment_events_shared_inbox_id_fkey" FOREIGN KEY ("shared_inbox_id") REFERENCES "shared_inboxes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_billing_customer_id_fkey" FOREIGN KEY ("billing_customer_id") REFERENCES "billing_customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sso_connections" ADD CONSTRAINT "sso_connections_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "retention_policies" ADD CONSTRAINT "retention_policies_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_holds" ADD CONSTRAINT "legal_holds_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_org_stats" ADD CONSTRAINT "daily_org_stats_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "chat_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION "audit_logs_no_mutate"() RETURNS trigger AS $$
BEGIN
  IF current_setting('app.allow_audit_purge', true) = 'on' AND TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_logs is append-only (% blocked)', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "audit_logs_no_update"
  BEFORE UPDATE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION "audit_logs_no_mutate"();

CREATE TRIGGER "audit_logs_no_delete"
  BEFORE DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION "audit_logs_no_mutate"();
