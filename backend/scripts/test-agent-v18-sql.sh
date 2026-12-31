#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL="${PSQL:-/usr/local/opt/libpq/bin/psql}"
if [ ! -x "$PSQL" ]; then PSQL="$(command -v psql)"; fi
export PGPASSWORD=local_ci_fixture_only
args=(-X -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 55433 -U soalku_test -d soalku_ci_test)
schema="soalku_agent_v18_$(date +%s)_$$"
"$PSQL" "${args[@]}" -c "CREATE SCHEMA $schema"
cleanup(){ "$PSQL" "${args[@]}" -c "DROP SCHEMA IF EXISTS $schema CASCADE" >/dev/null 2>&1 || true; }
trap cleanup EXIT
export PGOPTIONS="-c search_path=$schema"
for n in $(seq 1 17); do
  f=(persistence/src/main/resources/db/migration/V${n}__*.sql)
  if [ -f "${f[0]}.conf" ]; then "$PSQL" "${args[@]}" -f "${f[0]}" >/dev/null
  else "$PSQL" "${args[@]}" -1 -f "${f[0]}" >/dev/null; fi
done
"$PSQL" "${args[@]}" -f persistence/src/test/resources/agent/v17-invariants.sql
"$PSQL" "${args[@]}" -c "INSERT INTO ujian_privat(id,guru_id,tingkat,mapel,topik,judul,daftar_soal,durasi_menit,mulai_at,tutup_at) VALUES ('00000000-0000-0000-0000-000000000600',900001,'SMA','Biologi','Sel','Legacy manual exam','[{}]',15,clock_timestamp(),clock_timestamp()+interval '30 minutes')"
migration=persistence/src/main/resources/db/migration/V18__agent_exam_provenance.sql
rollback=persistence/src/main/resources/db/rollback/U18__agent_exam_provenance.sql
"$PSQL" "${args[@]}" -1 -f "$migration"
"$PSQL" "${args[@]}" -c "CREATE TABLE flyway_schema_history(version varchar(50)); INSERT INTO flyway_schema_history VALUES ('18')"
"$PSQL" "${args[@]}" -1 -f "$rollback"
"$PSQL" "${args[@]}" -c "DO \$\$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='ujian_privat' AND column_name='agent_draft_id') OR NOT EXISTS(SELECT 1 FROM ujian_privat WHERE id='00000000-0000-0000-0000-000000000600') THEN RAISE EXCEPTION 'Rollback did not preserve legacy exam'; END IF; END \$\$;"
echo "empty provenance rollback passed; legacy exam retained"
"$PSQL" "${args[@]}" -1 -f "$migration"
"$PSQL" "${args[@]}" -c "INSERT INTO flyway_schema_history VALUES ('18')"
"$PSQL" "${args[@]}" -f persistence/src/test/resources/agent/v18-invariants.sql
if "$PSQL" "${args[@]}" -1 -f "$rollback" > "/tmp/$schema-rollback.log" 2>&1; then
    echo "FAIL: rollback removed recorded provenance"; exit 1
fi
grep -q 'Exam provenance exists' "/tmp/$schema-rollback.log"
rm -f "/tmp/$schema-rollback.log"
echo "nonempty provenance rollback refused"
