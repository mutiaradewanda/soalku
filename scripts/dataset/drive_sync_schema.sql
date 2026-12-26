-- Private immutable revision inbox. Scheduled credentials must have only
-- SELECT/INSERT/UPDATE on these two tables, not broad application privileges.
BEGIN;
CREATE TABLE IF NOT EXISTS soalku.dataset_sync_file (
  source_file_id text PRIMARY KEY,
  revision text NOT NULL,
  metadata jsonb NOT NULL,
  state text NOT NULL CHECK (state IN ('PRESENT','MISSING')),
  scanned_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS soalku.dataset_sync_inbox (
  source_file_id text NOT NULL,
  revision text NOT NULL,
  metadata jsonb NOT NULL,
  extraction_audit jsonb NOT NULL,
  candidates jsonb NOT NULL CHECK (jsonb_typeof(candidates)='array'),
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(source_file_id,revision)
);
ALTER TABLE soalku.dataset_sync_file ENABLE ROW LEVEL SECURITY;
ALTER TABLE soalku.dataset_sync_inbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON soalku.dataset_sync_file,soalku.dataset_sync_inbox FROM anon,authenticated;
COMMIT;
-- A DBA should provision a dedicated login via the dashboard/SQL editor,
-- with USAGE on soalku, SELECT/INSERT/UPDATE on these tables and matching
-- RLS policies restricted to that role (no BYPASSRLS, no DELETE). 
