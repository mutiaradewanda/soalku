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

## V2 academic review and safe scheduled intake

The V2 parser adds narrowly scoped independent arithmetic, algebra, factor,
combinatorics, polynomial and calculus checks. It also re-extracts the legacy
English source with explicit grades and unlabeled four-choice answers. Exact
content hashes bind manually reviewed English items and independently solved
corrections to the original source. A changed source cannot inherit the review.
Original keys are private provenance fields; the public export strips all
`source_*` fields. The checks do **not** establish academic correctness for
unrecognized grammar, missing figures, ambiguous language, unknown grade, or
Arabic PDF extraction. Keep those rows private until a qualified reviewer has
checked the original rendering and all choices.

The scheduled intake is deliberately not a public-bank writer:
`scheduled_sync.py` enumerates the exact shared folder (with pagination),
compares file id, version, modified time, name and path against the private
revision ledger, and stages changed files and candidate questions in
`soalku.dataset_sync_inbox`. Missing files are recorded only after a complete,
nonempty listing; unexpected mass shrink is refused. All scheduled candidates
are quarantined pending review, with the preliminary validation status retained
as evidence. A failed extraction does not overwrite the existing reviewed
production bank or Storage object. The job emits counts without credentials or
source contents. Review each changed document before merging and publishing;
when a previously reviewed source has been modified or removed, explicitly
check/revoke the affected approved release rows before the next export.

### Activate the daily workflow

1. Apply `drive_sync_schema.sql` in the intended Supabase database. Create a
   dedicated PostgreSQL login, grant only schema USAGE, SELECT/INSERT/UPDATE on
   `dataset_sync_file`, SELECT/INSERT on `dataset_sync_inbox`, plus corresponding
   RLS policies. Do not allow DELETE, broad schema table access, administrative
   roles or BYPASSRLS. Use the Supabase connection pooler if direct IPv6 access
   is unavailable; require SSL.
2. Enable the Drive API on an authorized Google Cloud project. Create a
   dedicated read-only service account and grant it Viewer access to the source
   folder only (the folder owner may need to grant it). Do not make the Drive
   folder public or change existing sharing.
3. In GitHub repository Settings > Secrets and variables > Actions, add
   `GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON` and `SOALKU_DATASET_DB_URL` (the restricted
   PostgreSQL login connection URI). Never put actual secrets in the repository
   or frontend. The public repo contains the workflow, not raw dataset files.
4. Run **Drive dataset sync (private inbox)** manually with `dry_run: true`.
   Confirm the full folder count and expected revision delta. Then run it with
   dry_run false, check inbox counts and private RLS, and re-run to test
   idempotence. Once a successful run is observed, the cron at 02:23 WIB daily
   is the active intake schedule. If credentials are absent, the workflow fails
   explicitly rather than claiming successful synchronization.
5. Review the staged revisions, reconcile question counts against their original
   sources, independently validate any new/changed questions, then run the
   audited merge and export steps above. Do not promote an entire inbox batch
   automatically based on a source key alone.

No Render configuration is required by this workflow.

## V3 item-level review (27 December 2026)

The exact-hash review ledger `manual_review.py` covers 150 source items:
two SMA Informatika packets and one grade-10 English packet. Independently
selected answers and reviewed explanations approved 129 items; 21 ambiguous
or malformed items remain quarantined with reasons. Four additional
self-contained stems were recovered from a false-positive context flag.
No unknown grade, missing diagram, missing option, or damaged math expression
was overridden. V3 audit: 189 documents, 7,994 rows, 304 VERIFIED,
7,019 STRUCTURE_VALID, 671 QUARANTINE. A review is bound to file ID, item
number, and the exact original stem/options/key. Raw source data remains
private; only reviewed questions enter the snapshot.

## Private academic AI pilot (no production writes)

Recheck all V3 rows without any provider calls:

```sh
python3 scripts/dataset/validate_academic_ai.py --input scripts/dataset-output/v3/dataset_import.csv --output scripts/dataset-output/v3/academic-audit-new
```

Use new output directories; files are created with private permissions and existing evidence is never overwritten. The preflight ledger stores IDs, payload hashes, original status and candidate decisions. Existing quarantine is never sent to Gemini; exact review, metadata, context and option checks are conservative. `MANUAL_MATCH_REVIEW`, `EXACT_MATCH_REVIEW`, and `AI_MATCH_REVIEW` are **review candidates, not publication approval**. Four V3 context exceptions are bound to their exact full payload hashes; any edit requires a fresh review.

After the owner approves the budget and rights to send source text, enter the Gemini API key in a trusted Terminal session (not the chat, repo, or GitHub CI). Confirm the model is enabled for the key and has enough quota. The pilot performs two independent blind requests per selected complete item, reverses options in the second request, validates the output schema and compares both answers with the original key. A failed request stops the batch; do not rerun blindly or exceed the approved budget. No Supabase or Drive credentials are needed.

```zsh
read -s 'GEMINI_API_KEY?Gemini API key: '; echo
export GEMINI_API_KEY
python3 scripts/dataset/validate_academic_ai.py --input scripts/dataset-output/v3/dataset_import.csv --output scripts/dataset-output/v3/academic-pilot-100 --execute --limit 100 --model gemini-3.1-flash-lite
unset GEMINI_API_KEY
```

At most 200 provider calls; the five-second per-call pacing alone takes ~17 minutes, plus API latency. Provider quota/rate limit may stop the batch before completion. `pilot.jsonl` stores private results incrementally. Keep raw answer evidence and API keys out of GitHub. Review against source and teacher judgment, reconcile discrepancies, then obtain separate approval before publishing. No dataset synchronization or publication is performed by this command.
