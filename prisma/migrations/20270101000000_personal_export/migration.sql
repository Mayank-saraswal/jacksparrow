-- SQL-owned ephemeral preview. No ticket, session ID or downloadable text.
ALTER TABLE users
  ADD COLUMN personal_export_proof bytea,
  ADD COLUMN personal_export_until timestamptz,
  ADD CONSTRAINT personal_export_pair CHECK (
    (personal_export_proof IS NULL) = (personal_export_until IS NULL)
    AND octet_length(personal_export_proof) = 64
  );
