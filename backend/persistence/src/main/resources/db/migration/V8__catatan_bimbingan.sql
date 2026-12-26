SET LOCAL lock_timeout = '3s';
-- Additive migration: does not alter existing results or invitations.
CREATE TABLE IF NOT EXISTS catatan_bimbingan (
    guru_id BIGINT NOT NULL REFERENCES pengguna(id),
    siswa_id BIGINT NOT NULL REFERENCES pengguna(id),
    catatan VARCHAR(4000) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    diperbarui_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (guru_id, siswa_id)
);
CREATE INDEX IF NOT EXISTS idx_catatan_bimbingan_siswa ON catatan_bimbingan(siswa_id, diperbarui_at DESC);
