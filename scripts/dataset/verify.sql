SELECT status, count(*) AS jumlah, count(DISTINCT source_file_id) AS dokumen
FROM soalku.dataset_soal GROUP BY status ORDER BY status;
SELECT count(DISTINCT source_file_id) AS total_dokumen, count(*) AS total_rows,
       count(*) FILTER (WHERE payload->>'validation_status' IS DISTINCT FROM status) AS status_mismatch
FROM soalku.dataset_soal;
SELECT payload->>'level' AS jenjang, status, count(*) AS jumlah
FROM soalku.dataset_soal GROUP BY 1, 2 ORDER BY 1, 2;
