-- Run after V7 with a database operator account and verified school records.
-- Pass email and jenjang using psql -v. A previously recorded level is left intact.
\set ON_ERROR_STOP on

UPDATE soalku.pengguna
   SET jenjang_siswa = UPPER(BTRIM(:'jenjang'))
 WHERE LOWER(email) = LOWER(BTRIM(:'email'))
   AND role = 'SISWA'
   AND jenjang_siswa IS NULL
RETURNING id, jenjang_siswa;
