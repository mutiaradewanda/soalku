SET LOCAL lock_timeout = '3s';

ALTER TABLE pengguna
    ADD COLUMN jenjang_siswa VARCHAR(3),
    ADD CONSTRAINT ck_pengguna_jenjang_siswa
        CHECK (jenjang_siswa IS NULL OR (role = 'SISWA' AND jenjang_siswa IN ('SD', 'SMP', 'SMA')));

-- Backfill only student relationships supported by non-revoked, grade-specific teacher tickets.
WITH known_levels AS (
    SELECT r.siswa_id, MIN(t.tingkat) AS jenjang
      FROM relasi_bimbingan r
      JOIN tiket_bimbingan t ON t.id = r.tiket_id
     WHERE NOT t.dicabut AND t.tingkat = r.tingkat
     GROUP BY r.siswa_id
    HAVING COUNT(DISTINCT t.tingkat) = 1
)
UPDATE pengguna p
   SET jenjang_siswa = k.jenjang
  FROM known_levels k
 WHERE p.id = k.siswa_id AND p.role = 'SISWA' AND p.jenjang_siswa IS NULL;
