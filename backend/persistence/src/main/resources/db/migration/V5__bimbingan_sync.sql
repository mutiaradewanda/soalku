SET LOCAL lock_timeout = '3s';

-- Class invitations are independent of invitations that grant mentor registration.
CREATE TABLE tiket_bimbingan (
    id UUID PRIMARY KEY,
    kode VARCHAR(50) NOT NULL UNIQUE,
    guru_id BIGINT NOT NULL REFERENCES pengguna(id),
    tingkat VARCHAR(5) NOT NULL CHECK (tingkat IN ('SD','SMP','SMA','SEMUA')),
    tipe VARCHAR(12) NOT NULL CHECK (tipe IN ('WALI_KELAS','GURU_MAPEL')),
    mapel VARCHAR(150),
    kelas VARCHAR(80),
    bab VARCHAR(255),
    dicabut BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expired_at TIMESTAMPTZ NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '7 days'),
    CHECK (expired_at > created_at),
    CHECK (tipe <> 'GURU_MAPEL' OR (mapel IS NOT NULL AND btrim(mapel) <> ''))
);
CREATE INDEX idx_tiket_bimbingan_guru ON tiket_bimbingan(guru_id, created_at DESC, id);

CREATE TABLE relasi_bimbingan (
    tiket_id UUID PRIMARY KEY REFERENCES tiket_bimbingan(id),
    siswa_id BIGINT NOT NULL REFERENCES pengguna(id),
    tingkat VARCHAR(3) NOT NULL CHECK (tingkat IN ('SD','SMP','SMA')),
    kelas VARCHAR(80) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_relasi_bimbingan_siswa ON relasi_bimbingan(siswa_id, created_at DESC, tiket_id);

CREATE TABLE hasil_cbt_browser (
    siswa_id BIGINT NOT NULL REFERENCES pengguna(id),
    id_sesi VARCHAR(90) NOT NULL,
    tingkat VARCHAR(3) NOT NULL CHECK (tingkat IN ('SD','SMP','SMA')),
    mode VARCHAR(20) NOT NULL CHECK (mode IN ('ACAK','BERWAKTU','FOKUS_KELEMAHAN')),
    mapel VARCHAR(150) NOT NULL CHECK (btrim(mapel) <> ''),
    topik VARCHAR(255) NOT NULL CHECK (btrim(topik) <> ''),
    total_soal INTEGER NOT NULL CHECK (total_soal BETWEEN 1 AND 1000),
    total_benar INTEGER NOT NULL CHECK (total_benar BETWEEN 0 AND total_soal),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (siswa_id, id_sesi)
);
CREATE INDEX idx_hasil_cbt_browser_siswa_waktu ON hasil_cbt_browser(siswa_id, created_at DESC, id_sesi);
