#!/usr/bin/env bash
# Explicit maintenance window only: DB and Storage snapshots cannot be atomic across services.
set -euo pipefail
umask 077
: "${SOALKU_BACKUP_DIR:?Private existing directory outside repository}"
: "${SOALKU_BACKUP_AGE_RECIPIENT:?Public age recipient}"
: "${SOALKU_BACKUP_STORAGE_URL:?Hosted Supabase URL}"
: "${SOALKU_BACKUP_STORAGE_BUCKET:?Private material bucket}"
: "${SOALKU_BACKUP_STORAGE_KEY:?Server-only key supplied securely}"
[[ "${SOALKU_BACKUP_WRITERS_PAUSED:-}" == yes ]] || { echo 'Pause API, uploads and workers before taking both snapshots.' >&2; exit 2; }
[[ "$SOALKU_BACKUP_AGE_RECIPIENT" == age1* ]] || exit 2
for bin in pg_dump python3 age; do command -v "$bin" >/dev/null || exit 2; done
root="$(cd "$(dirname "$0")/../.." && pwd -P)"
dest="$(cd "$SOALKU_BACKUP_DIR" && pwd -P)"
case "$dest/" in "$root/"*) echo 'Refusing backup inside repository' >&2; exit 2;; esac
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
final="$dest/soalku-complete-$stamp"
tmp="$(mktemp -d "$dest/.soalku-complete-XXXXXXXX")"
trap 'rm -rf -- "$tmp"' EXIT
pg_dump --dbname='service=soalku_backup' --format=custom --schema=soalku --no-owner --no-acl --lock-wait-timeout=5s |
  age -r "$SOALKU_BACKUP_AGE_RECIPIENT" -o "$tmp/database.dump.age"
python3 "$root/backend/scripts/storage-backup.py" --cloud |
  age -r "$SOALKU_BACKUP_AGE_RECIPIENT" -o "$tmp/storage.tar.age"
test -s "$tmp/database.dump.age" && test -s "$tmp/storage.tar.age"
(cd "$tmp" && shasum -a 256 database.dump.age storage.tar.age > SHA256SUMS)
test ! -e "$final"
mv "$tmp" "$final"
printf 'Encrypted DB + Storage backup created: %s\n' "$final"
