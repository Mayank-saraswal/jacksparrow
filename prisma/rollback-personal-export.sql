-- Drain v2 HTTP requests first. Invalidates previews only.
ALTER TABLE users DROP COLUMN personal_export_proof, DROP COLUMN personal_export_until;
