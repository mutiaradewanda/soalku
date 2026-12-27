SET LOCAL lock_timeout = '3s';
-- All old snapshots are preserved but their browser-supplied provenance cannot be certified retroactively.
ALTER TABLE sesi_cbt_berwaktu ADD COLUMN IF NOT EXISTS sumber_tepercaya BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_cbt_deadline_active ON sesi_cbt_berwaktu(berakhir_at) WHERE selesai_at IS NULL AND berakhir_at IS NOT NULL;
