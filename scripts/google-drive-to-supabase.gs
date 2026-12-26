/**
 * Retired legacy writer. It used an AI extraction pass and overwrote the public
 * master even when files were skipped. The reviewed pipeline is documented in
 * scripts/dataset/README.md. This guard prevents accidental execution of the
 * legacy function if this version is deployed to Apps Script.
 *
 * Existing remote Apps Script triggers are NOT changed by this repository edit.
 */
function syncDriveToSupabase() {
  throw new Error("Sinkronisasi legacy dinonaktifkan. Gunakan pipeline audit scripts/dataset/README.md; jangan menimpa bank_soal_master.json.");
}
