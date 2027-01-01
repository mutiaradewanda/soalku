#!/usr/bin/env bash
# Upgrade regression: only an isolated local *_test DB, with a unique disposable schema.
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL="${PSQL:-psql}"
export PGHOST="${PGHOST:-127.0.0.1}" PGPORT="${PGPORT:-55433}"
export PGDATABASE="${PGDATABASE:-soalku_ci_test}" PGUSER="${PGUSER:-soalku_test}"
: "${PGPASSWORD:?Supply local test database password}"
[[ "$PGHOST" == 127.0.0.1 || "$PGHOST" == localhost ]] || { echo 'Only loopback is allowed' >&2; exit 2; }
[[ "$PGDATABASE" =~ ^soalku(_[a-z0-9]+)*_test$ ]] || { echo 'Only isolated SoalKu *_test DB is allowed' >&2; exit 2; }
[[ "$PGPORT" =~ ^[0-9]+$ ]] || exit 2
schema="soalku_agent_v19_v22_$(date +%s)_$$"
args=(-X -q -v ON_ERROR_STOP=1)
"$PSQL" "${args[@]}" -c "CREATE SCHEMA $schema"
cleanup(){ "$PSQL" "${args[@]}" -c "DROP SCHEMA IF EXISTS $schema CASCADE" >/dev/null 2>&1 || true; }
trap cleanup EXIT
export PGOPTIONS="-c search_path=$schema"
for n in $(seq 1 18); do
  f=(persistence/src/main/resources/db/migration/V${n}__*.sql)
  if [ -f "${f[0]}.conf" ]; then "$PSQL" "${args[@]}" -f "${f[0]}" >/dev/null
  else "$PSQL" "${args[@]}" -1 -f "${f[0]}" >/dev/null; fi
  if [[ "$n" == 17 ]]; then
    "$PSQL" "${args[@]}" -f persistence/src/test/resources/agent/v17-invariants.sql
    "$PSQL" "${args[@]}" -c "INSERT INTO ujian_privat(id,guru_id,tingkat,mapel,topik,judul,daftar_soal,durasi_menit,mulai_at,tutup_at) VALUES ('00000000-0000-0000-0000-000000000600',900001,'SMA','Biologi','Sel','Legacy manual exam','[{}]',15,clock_timestamp(),clock_timestamp()+interval '30 minutes')"
  fi
  if [[ "$n" == 18 ]]; then "$PSQL" "${args[@]}" -f persistence/src/test/resources/agent/v18-invariants.sql; fi
done
"$PSQL" "${args[@]}" -f persistence/src/test/resources/agent/v19-v22-legacy-fixture.sql
for n in $(seq 19 22); do
  f=(persistence/src/main/resources/db/migration/V${n}__*.sql)
  if [[ "$n" == 21 ]]; then
    # Exercise the Supabase-role branch even on vanilla PostgreSQL.
    # All synthetic NOLOGIN roles, schema-local default grants and the trial
    # migration are rolled back together; no cluster-role changes survive.
    "$PSQL" "${args[@]}" <<SQL
BEGIN;
DO \$\$ DECLARE api_role text; BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN',api_role);
    END IF;
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO %I',current_schema(),api_role);
  END LOOP;
END \$\$;
\i ${f[0]}
DO \$\$ DECLARE api_role text; BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF has_table_privilege(api_role,'email_verification','SELECT,INSERT,UPDATE,DELETE') THEN
      RAISE EXCEPTION 'V21 failed to revoke schema-default grants: %',api_role;
    END IF;
  END LOOP;
END \$\$;
ROLLBACK;
SELECT 'V21 API-role default-grant revocation passed' AS result;
SQL
  fi
  "$PSQL" "${args[@]}" -1 -f "${f[0]}"
done
"$PSQL" "${args[@]}" -f persistence/src/test/resources/agent/v19-v22-invariants.sql
