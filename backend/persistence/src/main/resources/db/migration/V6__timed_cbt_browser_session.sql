SET LOCAL lock_timeout = '3s';

CREATE TABLE sesi_cbt_berwaktu (
    siswa_id BIGINT NOT NULL REFERENCES pengguna(id),
    id UUID NOT NULL,
    tingkat VARCHAR(3) NOT NULL CHECK (tingkat IN ('SD', 'SMP', 'SMA')),
    mapel VARCHAR(150) NOT NULL CHECK (btrim(mapel) <> ''),
    subjek VARCHAR(255) NOT NULL CHECK (btrim(subjek) <> ''),
    daftar_soal JSONB NOT NULL CHECK (jsonb_array_length(daftar_soal) BETWEEN 1 AND 50),
    jawaban JSONB NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(jawaban) = 'object'),
    created_at TIMESTAMPTZ NOT NULL,
    berakhir_at TIMESTAMPTZ NOT NULL CHECK (berakhir_at > created_at),
    selesai_at TIMESTAMPTZ CHECK (selesai_at >= created_at),
    total_pelanggaran INTEGER NOT NULL DEFAULT 0 CHECK (total_pelanggaran BETWEEN 0 AND 3),
    auto_submit_pelanggaran BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (siswa_id, id)
);

CREATE UNIQUE INDEX uq_sesi_cbt_berwaktu_aktif
    ON sesi_cbt_berwaktu(siswa_id) WHERE selesai_at IS NULL;
