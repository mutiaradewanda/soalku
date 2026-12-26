-- Isolated dataset table. No existing tables or policies are modified.
-- CSV import into this table is intentionally private; public JSON is a separate reviewed release.
BEGIN;
CREATE TABLE IF NOT EXISTS soalku.dataset_soal (
    id text PRIMARY KEY CHECK (id ~ '^[a-f0-9]{32}$'),
    status text NOT NULL CHECK (status IN ('VERIFIED','STRUCTURE_VALID','QUARANTINE','DUPLICATE')),
    source_file_id text NOT NULL,
    source_number integer NOT NULL CHECK (source_number >= 0),
    payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
    reasons jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(reasons) = 'array'),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (payload->>'id' = id),
    CHECK (payload->>'validation_status' = status)
);
ALTER TABLE soalku.dataset_soal ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS dataset_soal_source_idx ON soalku.dataset_soal(source_file_id, source_number);
CREATE INDEX IF NOT EXISTS dataset_soal_status_idx ON soalku.dataset_soal(status);
CREATE INDEX IF NOT EXISTS dataset_soal_level_subject_idx ON soalku.dataset_soal((payload->>'level'), (payload->>'subject'));
COMMIT;
SELECT to_regclass('soalku.dataset_soal') AS dataset_table;
