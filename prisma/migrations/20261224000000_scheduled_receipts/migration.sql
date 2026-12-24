-- An absent lease means this worker never claimed the send.
-- Do not infer eligibility from an old delivery time.
ALTER TABLE "scheduled_emails" ADD COLUMN "lease_until" TIMESTAMPTZ(3);
CREATE INDEX "scheduled_emails_lease_until_idx" ON "scheduled_emails" ("lease_until")
  WHERE "lease_until" IS NOT NULL;
