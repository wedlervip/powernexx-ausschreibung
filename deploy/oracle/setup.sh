#!/usr/bin/env bash
# Ubuntu 24.04 auf Oracle Ampere A1 (ARM64). Idempotent. Schreibt keine Secrets auf die Konsole.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/powernexx-ausschreibung}"
ENV_FILE="${ENV_FILE:-/etc/powernexx-ausschreibung.env}"
REPO_URL="${REPO_URL:-https://github.com/wedlervip/powernexx-ausschreibung.git}"
PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$APP_DIR/.playwright}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Bitte mit sudo ausführen."
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
export PLAYWRIGHT_BROWSERS_PATH

echo "Architektur: $(uname -m). Erwartet wird aarch64 (Ampere A1)."

install -d -m 0755 /var/lib/powernexx /var/backups/powernexx

if ! swapon --show | grep -q '/swapfile'; then
  fallocate -l 4G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=4096 status=none
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
fi
grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
echo 'vm.swappiness=10' > /etc/sysctl.d/99-powernexx-swappiness.conf
sysctl -p /etc/sysctl.d/99-powernexx-swappiness.conf >/dev/null

apt-get update
apt-get install -y ca-certificates curl git gnupg postgresql postgresql-contrib debian-keyring debian-archive-keyring apt-transport-https iptables debconf-utils
echo 'iptables-persistent iptables-persistent/autosave_v4 boolean true' | debconf-set-selections
echo 'iptables-persistent iptables-persistent/autosave_v6 boolean true' | debconf-set-selections
apt-get install -y iptables-persistent

if ! command -v node >/dev/null 2>&1 || [[ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

if ! command -v caddy >/dev/null 2>&1; then
  rm -f /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --batch --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update
  apt-get install -y caddy
fi

if ! id powernexx >/dev/null 2>&1; then
  useradd --system --no-create-home --home-dir "$APP_DIR" --shell /usr/sbin/nologin powernexx
fi

if [[ ! -d "$APP_DIR/.git" ]]; then
  git clone --depth 1 "$REPO_URL" "$APP_DIR"
fi
chown -R powernexx:powernexx "$APP_DIR"
bash "$APP_DIR/deploy/oracle/firewall.sh"

if [[ ! -f "$ENV_FILE" ]]; then
  db_pass="$(openssl rand -hex 24)"
  app_pass="$(openssl rand -hex 18)"
  cred_key="$(openssl rand -hex 32)"
  sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'powernexx') THEN
    CREATE ROLE powernexx LOGIN PASSWORD '${db_pass}';
  ELSE
    ALTER ROLE powernexx WITH PASSWORD '${db_pass}';
  END IF;
END
\$\$;
SQL
  sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='powernexx'" | grep -q 1 || sudo -u postgres psql -c "CREATE DATABASE powernexx OWNER powernexx"
  umask 077
  cat > "$ENV_FILE" <<EOF
DATABASE_URL=postgresql://powernexx:${db_pass}@127.0.0.1:5432/powernexx?schema=public
CREDENTIALS_KEY=${cred_key}
APP_USER=powernexx
APP_PASSWORD=${app_pass}
APP_BASE_URL=http://127.0.0.1:3000
FEG_BASE_URL=https://feg.tools/
FEG_USERNAME=info@powernexx.de
FEG_PASSWORD=
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASSWORD=
SMTP_FROM="PowerNexx <sven@wedler.vip>"
NOTIFY_EMAIL=sven@wedler.vip
CADDY_DOMAIN=
ACME_EMAIL=sven@wedler.vip
PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH}
EOF
  chown root:powernexx "$ENV_FILE"
  chmod 640 "$ENV_FILE"
  echo "Env-Datei angelegt: $ENV_FILE"
  echo "Trag dort FEG_PASSWORD, SMTP_HOST, SMTP_USER, SMTP_PASSWORD und bei eigener Domain CADDY_DOMAIN ein. Werte stehen nicht in dieser Ausgabe."
else
  # shellcheck disable=SC1090
  set -a
  source "$ENV_FILE"
  set +a
  sudo -u postgres psql -tc "SELECT 1 FROM pg_roles WHERE rolname='powernexx'" | grep -q 1 || sudo -u postgres psql -c "CREATE ROLE powernexx LOGIN"
  sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='powernexx'" | grep -q 1 || sudo -u postgres psql -c "CREATE DATABASE powernexx OWNER powernexx"
fi

install -d -m 0755 -o powernexx -g powernexx "$PLAYWRIGHT_BROWSERS_PATH"
cd "$APP_DIR"
sudo -u powernexx npm ci --include=dev
cd "$APP_DIR"
npx playwright install-deps chromium
sudo -u powernexx env PLAYWRIGHT_BROWSERS_PATH="$PLAYWRIGHT_BROWSERS_PATH" npx playwright install chromium
sudo -u powernexx bash -c "set -a; source '$ENV_FILE'; set +a; cd '$APP_DIR'; npm run setup; npm run build"

install -m 0644 "$APP_DIR/deploy/oracle/powernexx-web.service" /etc/systemd/system/powernexx-web.service
install -m 0644 "$APP_DIR/deploy/oracle/powernexx-scheduler.service" /etc/systemd/system/powernexx-scheduler.service
install -m 0644 "$APP_DIR/deploy/oracle/powernexx-scheduler.timer" /etc/systemd/system/powernexx-scheduler.timer
install -m 0644 "$APP_DIR/deploy/oracle/powernexx-backup.service" /etc/systemd/system/powernexx-backup.service
install -m 0644 "$APP_DIR/deploy/oracle/powernexx-backup.timer" /etc/systemd/system/powernexx-backup.timer
install -m 0644 "$APP_DIR/deploy/oracle/powernexx-keepalive.service" /etc/systemd/system/powernexx-keepalive.service
install -m 0644 "$APP_DIR/deploy/oracle/powernexx-keepalive.timer" /etc/systemd/system/powernexx-keepalive.timer
install -m 0755 "$APP_DIR/deploy/oracle/backup.sh" /usr/local/sbin/powernexx-backup
install -m 0755 "$APP_DIR/deploy/oracle/keepalive.sh" /usr/local/sbin/powernexx-keepalive

# shellcheck disable=SC1090
domain="$(grep -E '^CADDY_DOMAIN=' "$ENV_FILE" | head -1 | cut -d= -f2- | tr -d '"')"
if [[ -n "$domain" ]]; then
  sed "s/AUSSCHREIBUNG_DOMAIN/${domain}/" "$APP_DIR/deploy/oracle/Caddyfile" > /etc/caddy/Caddyfile
else
  cp "$APP_DIR/deploy/oracle/Caddyfile.http" /etc/caddy/Caddyfile
fi

systemctl daemon-reload
systemctl enable --now powernexx-web.service
systemctl enable --now powernexx-scheduler.timer
systemctl enable --now powernexx-backup.timer
systemctl enable --now powernexx-keepalive.timer
systemctl reload caddy || systemctl restart caddy

echo "Fertig. Web nur auf 127.0.0.1:3000, davor Caddy. Login und Secrets stehen in $ENV_FILE."
