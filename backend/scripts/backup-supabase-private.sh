#!/usr/bin/env bash
# Database-only backup. No data or credentials are staged or uploaded to GitHub.
set -euo pipefail
umask 077
: "${SOALKU_BACKUP_DIR:?Set SOALKU_BACKUP_DIR to an existing private folder OUTSIDE the repo}"
: "${SOALKU_BACKUP_AGE_RECIPIENT:?Set the public age recipient (age1...)}"
case "$SOALKU_BACKUP_AGE_RECIPIENT" in age1*) ;; *) echo 'Use an age X25519 public recipient' >&2; exit 2;; esac
for executable in pg_dump age; do command -v "$executable" >/dev/null || { echo "Missing $executable" >&2; exit 2; }; done
root="$(cd "$(dirname "$0")/../.." && pwd -P)"
dest="$(cd "$SOALKU_BACKUP_DIR" && pwd -P)"
case "$dest/" in "$root/"*) echo 'Refusing to write backups into Git repository' >&2; exit 2;; esac
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
final="$dest/soalku-${stamp}.dump.age"
tmp="$(mktemp "$dest/.soalku-backup-XXXXXXXX")"
trap 'rm -f -- "$tmp"' EXIT
# Store DB host, user and sslmode=verify-full in ~/.pg_service.conf and credentials in ~/.pgpass (0600).
# Use a session pooler or direct connection, not a transaction pooler. No plain-text dump is written.
pg_dump --dbname='service=soalku_backup' --format=custom --schema=soalku --no-owner --no-acl --lock-wait-timeout=5s | age -r "$SOALKU_BACKUP_AGE_RECIPIENT" -o "$tmp"
test -s "$tmp"
# Do not silently overwrite an earlier successful archive.
if [ -e "$final" ]; then echo 'Backup already exists for this timestamp' >&2; exit 1; fi
mv "$tmp" "$final"
printf 'Encrypted backup created: %s\n' "$final"
