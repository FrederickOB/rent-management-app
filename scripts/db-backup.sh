#!/usr/bin/env bash
# Local backup of the rent database (NFR backup, docs/plans/M1.md section 4.19), encrypted by
# default (M12, plan section 4.9).
#
#   pnpm db:backup                          writes backups/<UTC timestamp>.dump.enc
#   bash scripts/db-backup.sh FILE          writes FILE instead (encrypted, whatever its name)
#   bash scripts/db-backup.sh --plain FILE  an unencrypted dump, for a copy that never leaves you
#
# A pg_dump custom-format archive, taken through the Compose postgres container as the
# superuser: the tables force row level security, so only a role that bypasses it can read
# every company's rows. It is checked with pg_restore --list, then encrypted with AES-256-GCM
# under the backup key (scripts/backup-crypt.mjs; ~/.config/rent-platform/backup.key, or
# BACKUP_KEY_FILE), and the plaintext is removed. BACKUP_SOURCE_DB names another database on the
# Compose server (a scratch copy); it defaults to rent. Production relies on RDS backups
# (docs/runbooks/backup-restore.md).
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
compose() { docker compose --file "$root/docker-compose.yml" "$@"; }

plain=false
if [[ "${1:-}" == "--plain" ]]; then
  plain=true
  shift
fi
source_db="${BACKUP_SOURCE_DB:-rent}"
if [[ ! "$source_db" =~ ^[a-z_][a-z0-9_]{0,62}$ ]]; then
  echo "BACKUP_SOURCE_DB must be a plain lower-case database name: $source_db" >&2
  exit 2
fi
if $plain; then
  out="${1:-$root/backups/$(date -u +%Y%m%dT%H%M%SZ).dump}"
else
  out="${1:-$root/backups/$(date -u +%Y%m%dT%H%M%SZ).dump.enc}"
fi
mkdir -p "$(dirname "$out")"
# Dumps hold personal data: readable by this user only.
umask 077
# The plaintext dump, beside the output and removed whatever happens.
partial="$(mktemp "$(dirname "$out")/.db-backup.XXXXXX")"
trap 'rm -f "$partial"' EXIT

compose exec -T postgres pg_dump --username=postgres --dbname="$source_db" --format=custom >"$partial"
# A dump that pg_restore cannot list is not a backup.
compose exec -T postgres pg_restore --list >/dev/null <"$partial"
if $plain; then
  mv "$partial" "$out"
  echo "Backed up $source_db to $out ($(wc -c <"$out" | tr -d ' ') bytes, NOT encrypted)"
else
  node "$root/scripts/backup-crypt.mjs" encrypt "$partial" "$out"
  echo "Backed up $source_db to $out ($(wc -c <"$out" | tr -d ' ') bytes, encrypted with $(node "$root/scripts/backup-crypt.mjs" key-path))"
fi
