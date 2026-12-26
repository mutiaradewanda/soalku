-- Execute as a database administrator, export the single JSON value to
-- bank_soal_verified.json, then upload it to the existing public bucket.
-- Do not export source Drive identifiers or quarantine/structure-only rows.
SELECT jsonb_build_object(
  'updated_at', now(),
  'total', count(*),
  'questions', coalesce(jsonb_agg(payload - ARRAY['source_file_id','source_title','source_folder','source_number'] ORDER BY id), '[]'::jsonb)
) FROM soalku.dataset_soal WHERE status='VERIFIED';
