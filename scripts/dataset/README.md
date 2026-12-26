# SoalKu dataset pipeline

Source: shared Google Drive folder `1GBVbpgRJv7K2IA_Yk0wJE1P1O3XkkfcL`. Drive files remain unchanged. Use an authorized Drive reader to export each document into an input directory with a `manifest.json` array (id, title, folder, level, mime) and `texts/<id>.json` containing `text`, plus optional extraction errors/missing pages. Refresh the manifest and changed documents on each import. Keep raw text private; don't commit generated artifacts.

## Import and audit

1. Run `python3 scripts/dataset/import_dataset.py --input <export-directory> --output scripts/dataset-output`; inspect `audit.json`, `review-queue.json` and the source documents. Check explicitly for missing files/pages.
2. `VERIFIED` means a narrow independent mathematical checker agrees with a unique source answer; `STRUCTURE_VALID` means only the schema/options/key and source metadata pass. `QUARANTINE` and `DUPLICATE` never enter CBT. A teacher must review the original question, all distractors, key, grade, context and explanation before approving a structure-only item. Do not guess missing images or OCR text. The automated checker is not an academic guarantee.
3. Take a backed-up snapshot of the dataset table before repeating imports. Apply `schema.sql` once in Supabase SQL Editor. For an existing table, run `psql "$SUPABASE_DB_URL" -f scripts/dataset/sync.sql` from the repository root instead of using Table Editor CSV append. Use a secure DB connection and environment variable; never commit credentials. The merge is idempotent for identical payloads. It deliberately does not silently delete rows absent from a refresh; audit source deletions and quarantine stale records before export. Changes can invalidate a previous verification, so re-review updated rows.
4. Run `verify.sql`. Compare database record counts and statuses against the import audit. For initial production: 189 documents, 7,964 candidate/placeholder rows, 63 VERIFIED, 7,269 STRUCTURE_VALID, 632 QUARANTINE.
5. Publish only `VERIFIED` rows using `export_verified.sql` (or the verified JSON generated during the same audited import). Upload to existing Supabase Storage bucket `Soalku-project` as `bank_soal_verified.json`. The current app reads the separate reviewed snapshot; the public legacy `bank_soal_master.json` is not overwritten. Avoid deploying a stale snapshot, and check its total against SQL.
6. The frontend optionally supports the `VITE_DATASET_JSON_URL` override; ensure it points to the reviewed JSON, not the legacy master. All served rows require a reviewed validation status. Missing reviewed coverage means an explicit empty state, not generated answer keys.

## Testing

```sh
python3 -m unittest discover -s scripts/dataset -p 'test_*.py'
cd frontend
node --test tests/*.test.mjs
npm run build
```

In the live app, check a student with a supported grade (SD 4/5, SMP 7/8, SMA 10), select the dataset subject, start each CBT mode, answer/submit/resume, and confirm result persistence. Verify no unreviewed row is served and no cross-grade mixing occurs. Check grades with zero verified questions show an empty state. Verify teacher account features separately. Source-only files with missing question markers or layout issues need teacher/manual re-extraction review.

## Scheduled sync

No remote Apps Script triggers were modified. The old Apps Script generator is retired in source because it could overwrite the master with incomplete data. Disable any existing trigger manually and use the audited import process. Scheduling an authorized Drive export + staged import requires configuring a runtime and protected Drive/DB credentials; never put a service-role key in a public frontend.
