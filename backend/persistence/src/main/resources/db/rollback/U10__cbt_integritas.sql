-- Use only together with the previous backend. Export provenance before removal if required.
SET LOCAL lock_timeout = '3s';
DROP INDEX IF EXISTS idx_cbt_deadline_active;
ALTER TABLE sesi_cbt_berwaktu DROP COLUMN IF EXISTS sumber_tepercaya;
