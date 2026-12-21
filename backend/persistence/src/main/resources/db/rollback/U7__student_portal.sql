-- Export account levels before rollback if they need to be retained.
ALTER TABLE pengguna DROP COLUMN IF EXISTS jenjang_siswa;
