#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL="${PSQL:-/usr/local/opt/libpq/bin/psql}"
if [ ! -x "$PSQL" ]; then PSQL="$(command -v psql)"; fi
export PGPASSWORD=local_ci_fixture_only
# Fixed, previously designated local fixture database. No database URL/env from production.
args=(-X -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 55433 -U soalku_test -d soalku_ci_test)
schema="soalku_agent_v17_$(date +%s)_$$"
"$PSQL" "${args[@]}" -c "CREATE SCHEMA $schema"
cleanup(){ "$PSQL" "${args[@]}" -c "DROP SCHEMA IF EXISTS $schema CASCADE" >/dev/null 2>&1 || true; }
trap cleanup EXIT
export PGOPTIONS="-c search_path=$schema"
for n in $(seq 1 16); do
  f=(persistence/src/main/resources/db/migration/V${n}__*.sql)
  if [ -f "${f[0]}.conf" ]; then "$PSQL" "${args[@]}" -f "${f[0]}" >/dev/null
  else "$PSQL" "${args[@]}" -1 -f "${f[0]}" >/dev/null; fi
done
"$PSQL" "${args[@]}" -c "INSERT INTO pengguna(id,nama,email,password_hash,role) VALUES (900000,'Existing teacher','existing@example.test','fixture','MENTOR')"
migration=persistence/src/main/resources/db/migration/V17__agent_assessment.sql
"$PSQL" "${args[@]}" -1 -f "$migration"
rollback=persistence/src/main/resources/db/rollback/U17__agent_assessment.sql
"$PSQL" "${args[@]}" -c "CREATE TABLE flyway_schema_history(version varchar(50)); INSERT INTO flyway_schema_history VALUES ('17')"
"$PSQL" "${args[@]}" -1 -f "$rollback"
"$PSQL" "${args[@]}" -Atc "SELECT CASE WHEN to_regclass('agent_run') IS NULL THEN 'empty rollback passed' ELSE 'FAIL' END"
"$PSQL" "${args[@]}" -1 -f "$migration"
"$PSQL" "${args[@]}" -c "INSERT INTO flyway_schema_history VALUES ('17')"
"$PSQL" "${args[@]}" -f persistence/src/test/resources/agent/v17-invariants.sql
if "$PSQL" "${args[@]}" -1 -f "$rollback" > "/tmp/$schema-rollback.log" 2>&1; then
  echo "FAIL: rollback removed live agent data"; exit 1
fi
grep -q 'Agent data exists' "/tmp/$schema-rollback.log"
rm -f "/tmp/$schema-rollback.log"
echo "nonempty rollback refused"
"$PSQL" "${args[@]}" -Atc "SELECT CASE WHEN count(*)=1 THEN 'existing teacher preserved' ELSE 'FAIL' END FROM pengguna WHERE id=900000"
