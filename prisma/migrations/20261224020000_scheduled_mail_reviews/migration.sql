-- Personal acknowledgment is independent of Gmail's send outcome.
ALTER TABLE scheduled_emails
  ADD COLUMN reviewed_at TIMESTAMPTZ(3),
  ADD COLUMN review_version INTEGER NOT NULL DEFAULT 0;
