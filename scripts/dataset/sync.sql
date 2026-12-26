-- Run from repository root with psql against the intended Supabase database.
-- First apply schema.sql and take a backup. No deletion is performed.
\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE dataset_import_stage (LIKE soalku.dataset_soal INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES) ON COMMIT DROP;
\copy dataset_import_stage(id,status,source_file_id,source_number,payload,reasons) FROM 'scripts/dataset-output/dataset_import.csv' WITH (FORMAT csv, HEADER true, ENCODING 'UTF8')
-- Refuse empty imports and preserve previous rows if a snapshot is incomplete.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM dataset_import_stage) THEN
    RAISE EXCEPTION 'Empty dataset import';
  END IF;
END $$;
INSERT INTO soalku.dataset_soal (id,status,source_file_id,source_number,payload,reasons)
SELECT id,status,source_file_id,source_number,payload,reasons FROM dataset_import_stage
ON CONFLICT (id) DO UPDATE SET
  status=excluded.status, source_file_id=excluded.source_file_id,
  source_number=excluded.source_number, payload=excluded.payload, reasons=excluded.reasons
WHERE (dataset_soal.status,dataset_soal.payload,dataset_soal.reasons)
  IS DISTINCT FROM (excluded.status,excluded.payload,excluded.reasons);
COMMIT;
