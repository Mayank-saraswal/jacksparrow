-- Existing account and delivery preferences do not imply consent.
ALTER TABLE user_preferences ADD COLUMN scheduled_mail_alerts BOOLEAN NOT NULL DEFAULT FALSE;
