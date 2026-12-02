#!/usr/bin/env bash
# pg_dump aus der Env-Datei. Die URL wird nicht ausgegeben. Aufbewahrung 14 Tage.
set -euo pipefail
ENV_FILE="${ENV_FILE:-/etc/powernexx-ausschreibung.env}"
DEST="${DEST:-/var/backups/powernexx}"
install -d -m 0700 "$DEST"
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
pg_dump "$DATABASE_URL" -Fc -f "$DEST/powernexx-${stamp}.dump"
find "$DEST" -name 'powernexx-*.dump' -mtime +14 -delete
echo "Sicherung $stamp geschrieben."
