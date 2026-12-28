SET LOCAL lock_timeout = '3s';

-- A teacher's reusable question set is independent of immutable exam snapshots.
CREATE TABLE bank_soal_privat (
    id UUID PRIMARY KEY,
    guru_id BIGINT NOT NULL REFERENCES pengguna(id),
    tingkat VARCHAR(3) NOT NULL CHECK (tingkat IN ('SD','SMP','SMA')),
    mapel VARCHAR(150) NOT NULL CHECK (btrim(mapel)<>''),
    topik VARCHAR(255) NOT NULL CHECK (btrim(topik)<>''),
    judul VARCHAR(255) NOT NULL CHECK (btrim(judul)<>''),
    daftar_soal JSONB NOT NULL CHECK (jsonb_array_length(daftar_soal) BETWEEN 1 AND 50),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_bank_soal_privat_guru ON bank_soal_privat(guru_id, created_at DESC, id);
ALTER TABLE bank_soal_privat ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON bank_soal_privat FROM PUBLIC;
DO $$ DECLARE api_role TEXT; BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL ON %I.bank_soal_privat FROM %I',current_schema(),api_role);
    END IF;
  END LOOP;
END $$;
-- NULL targeting preserves previous exam eligibility.
ALTER TABLE ujian_privat ADD COLUMN jenis VARCHAR(10) NOT NULL DEFAULT 'UJIAN' CHECK(jenis IN ('UJIAN','LATIHAN','REMEDIAL'));
ALTER TABLE ujian_privat ADD COLUMN target_kelas VARCHAR(80);
ALTER TABLE ujian_privat ADD COLUMN target_siswa JSONB
    CHECK (target_siswa IS NULL OR (jsonb_typeof(target_siswa)='array' AND jsonb_array_length(target_siswa) BETWEEN 1 AND 200));
ALTER TABLE ujian_privat ADD CONSTRAINT ujian_privat_target_mode CHECK(target_kelas IS NULL OR target_siswa IS NULL);
-- Import existing unreleased snapshots only; released keys are no longer confidential.
INSERT INTO bank_soal_privat(id,guru_id,tingkat,mapel,topik,judul,daftar_soal,created_at)
SELECT id,guru_id,tingkat,mapel,topik,judul,daftar_soal,created_at FROM ujian_privat WHERE dirilis_at IS NULL;
