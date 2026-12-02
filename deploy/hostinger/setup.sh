#!/usr/bin/env bash
# Hostinger VPS, Ubuntu 24.04, Standort möglichst EU.
# Legt Node, Postgres, Caddy und den Dienst an. Kauft nichts und schreibt kein Passwort ins Repo.
set -euo pipefail
APP_DIR="${APP_DIR:-/opt/powernexx-ausschreibung}"
ENV_FILE="${ENV_FILE:-/etc/powernexx-ausschreibung.env}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Bitte mit sudo ausführen."
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl git postgresql postgresql-contrib debian-keyring debian-archive-keyring apt-transport-https
if ! command -v node >/dev/null || [[ "$(node -p process.versions.node | cut -d. -f1)" -lt 22 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list
  apt-get update
  apt-get install -y caddy
fi

id powernexx >/dev/null 2>&1 || useradd --system --create-home --home-dir "$APP_DIR" --shell /usr/sbin/nologin powernexx
sudo -u postgres psql -tc "SELECT 1 FROM pg_roles WHERE rolname='powernexx'" | grep -q 1 || sudo -u postgres psql -c "CREATE USER powernexx WITH PASSWORD 'bitte-aendern'"
sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='powernexx'" | grep -q 1 || sudo -u postgres psql -c "CREATE DATABASE powernexx OWNER powernexx"

if [[ ! -f "$ENV_FILE" ]]; then
  cp "$APP_DIR/.env.example" "$ENV_FILE"
  echo "Bitte $ENV_FILE füllen. FEG_PASSWORD nur dort eintragen, nie ins Git."
fi
chown root:powernexx "$ENV_FILE"
chmod 640 "$ENV_FILE"

cd "$APP_DIR"
sudo -u powernexx npm ci
sudo -u powernexx npx playwright install --with-deps chromium || true
sudo -u powernexx bash -c "set -a; source '$ENV_FILE'; set +a; cd '$APP_DIR'; npm run setup; npm run build"

cp "$APP_DIR/deploy/hostinger/powernexx-web.service" /etc/systemd/system/powernexx-web.service
systemctl daemon-reload
systemctl enable --now powernexx-web
echo "Dienst läuft. Caddy-Beispiel: deploy/hostinger/Caddyfile. FEG_PASSWORD bleibt nur in $ENV_FILE."
