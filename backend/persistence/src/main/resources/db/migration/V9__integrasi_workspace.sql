SET LOCAL lock_timeout = '3s';

CREATE TABLE profil_pengguna (
    pengguna_id BIGINT PRIMARY KEY REFERENCES pengguna(id) ON DELETE CASCADE,
    jenis VARCHAR(6) NOT NULL CHECK (jenis IN ('SISWA','MENTOR')),
    identitas VARCHAR(100),
    jenjang VARCHAR(5) NOT NULL CHECK (jenjang IN ('SD','SMP','SMA','SEMUA')),
    kelas VARCHAR(80),
    nama_ortu VARCHAR(150),
    kontak VARCHAR(254),
    mapel VARCHAR(150),
    wali_kelas BOOLEAN NOT NULL DEFAULT FALSE,
    kelas_wali VARCHAR(80),
    guru_mapel BOOLEAN NOT NULL DEFAULT FALSE,
    mapel_ajar VARCHAR(150),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX uq_profil_identitas ON profil_pengguna(jenis,lower(identitas)) WHERE identitas IS NOT NULL;

-- Per-artifact persistence for the current rich private study and teacher authoring UI.
CREATE TABLE modul_belajar_pribadi (
    pengguna_id BIGINT NOT NULL REFERENCES pengguna(id) ON DELETE CASCADE,
    id BIGINT NOT NULL CHECK(id > 0),
    tingkat VARCHAR(3) NOT NULL CHECK(tingkat IN ('SD','SMP','SMA')),
    isi JSONB NOT NULL CHECK(jsonb_typeof(isi)='object'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(pengguna_id,id)
);
CREATE INDEX idx_modul_pribadi_owner ON modul_belajar_pribadi(pengguna_id,created_at DESC,id);
CREATE TABLE bank_soal_guru (
    guru_id BIGINT NOT NULL REFERENCES pengguna(id) ON DELETE CASCADE,
    id BIGINT NOT NULL CHECK(id > 0),
    tingkat VARCHAR(3) NOT NULL CHECK(tingkat IN ('SD','SMP','SMA')),
    mapel VARCHAR(150) NOT NULL CHECK(btrim(mapel)<>''),
    topik VARCHAR(255) NOT NULL CHECK(btrim(topik)<>''),
    isi JSONB NOT NULL CHECK(jsonb_typeof(isi)='object'),
    status_review VARCHAR(12) NOT NULL DEFAULT 'MENUNGGU' CHECK(status_review IN ('MENUNGGU','DISETUJUI','DITOLAK')),
    catatan_reviewer VARCHAR(4000),
    direview_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(guru_id,id),
    CHECK((status_review='MENUNGGU' AND direview_at IS NULL) OR (status_review<>'MENUNGGU' AND direview_at IS NOT NULL))
);
CREATE INDEX idx_bank_guru_owner ON bank_soal_guru(guru_id,created_at DESC,id);
CREATE INDEX idx_bank_guru_approved ON bank_soal_guru(guru_id,tingkat,mapel,id) WHERE status_review='DISETUJUI';

-- Existing rows retain timed behavior; new practice modes have no deadline.
ALTER TABLE sesi_cbt_berwaktu ADD COLUMN mode VARCHAR(20) NOT NULL DEFAULT 'BERWAKTU' CHECK(mode IN ('ACAK','BERWAKTU','FOKUS_KELEMAHAN'));
ALTER TABLE sesi_cbt_berwaktu ALTER COLUMN berakhir_at DROP NOT NULL;
ALTER TABLE sesi_cbt_berwaktu ADD CONSTRAINT ck_cbt_mode_deadline CHECK ((mode='BERWAKTU') = (berakhir_at IS NOT NULL));
CREATE INDEX idx_cbt_selesai_owner ON sesi_cbt_berwaktu(siswa_id,selesai_at DESC,id) WHERE selesai_at IS NOT NULL;
