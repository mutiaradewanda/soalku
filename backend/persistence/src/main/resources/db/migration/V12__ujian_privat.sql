SET LOCAL lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS ujian_privat (
    id UUID PRIMARY KEY,
    guru_id BIGINT NOT NULL REFERENCES pengguna(id),
    tingkat VARCHAR(3) NOT NULL CHECK(tingkat IN ('SD','SMP','SMA')),
    mapel VARCHAR(150) NOT NULL CHECK(btrim(mapel)<>''),
    topik VARCHAR(255) NOT NULL CHECK(btrim(topik)<>''),
    judul VARCHAR(255) NOT NULL CHECK(btrim(judul)<>''),
    daftar_soal JSONB NOT NULL CHECK(jsonb_array_length(daftar_soal) BETWEEN 1 AND 50),
    durasi_menit INTEGER NOT NULL CHECK(durasi_menit BETWEEN 5 AND 120),
    mulai_at TIMESTAMPTZ NOT NULL,
    tutup_at TIMESTAMPTZ NOT NULL CHECK(tutup_at>mulai_at),
    dirilis_at TIMESTAMPTZ CHECK(dirilis_at>=tutup_at),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ujian_privat_guru ON ujian_privat(guru_id,created_at DESC,id);
CREATE INDEX IF NOT EXISTS idx_ujian_privat_tingkat ON ujian_privat(tingkat,tutup_at DESC,id);
ALTER TABLE sesi_cbt_berwaktu ADD COLUMN IF NOT EXISTS ujian_privat_id UUID REFERENCES ujian_privat(id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ujian_privat_attempt ON sesi_cbt_berwaktu(siswa_id,ujian_privat_id) WHERE ujian_privat_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ujian_privat_attempts ON sesi_cbt_berwaktu(ujian_privat_id) WHERE ujian_privat_id IS NOT NULL;
-- This supports history queries on legacy string session references without UUID cast failures.
CREATE INDEX IF NOT EXISTS idx_cbt_history_join ON sesi_cbt_berwaktu(siswa_id, (id::text));
-- Private questions exist in both bank and immutable session snapshots; neither is a direct client API.
ALTER TABLE ujian_privat ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ujian_privat,sesi_cbt_berwaktu FROM PUBLIC;
DO $$ DECLARE api_role TEXT; BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL ON %I.ujian_privat, %I.sesi_cbt_berwaktu FROM %I',current_schema(),current_schema(),api_role);
    END IF;
  END LOOP;
END $$;
