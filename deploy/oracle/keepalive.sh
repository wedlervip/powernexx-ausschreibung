#!/usr/bin/env bash
# Kleiner ausgehender Verkehr, damit eine Always-Free-Instanz nicht wochenlang still liegt.
# Oracle kann eine Instanz trotzdem zurücknehmen. Das ist keine Garantie.
set -euo pipefail
LOG=/var/lib/powernexx/keepalive.log
install -d -m 0755 /var/lib/powernexx
curl -fsS --max-time 20 http://127.0.0.1:3000/api/health -o /dev/null || true
curl -fsS --max-time 20 -o /dev/null https://cloudflare.com/cdn-cgi/trace || true
date -u +%Y-%m-%dT%H:%M:%SZ >> "$LOG"
tail -n 200 "$LOG" > "${LOG}.tmp"
mv "${LOG}.tmp" "$LOG"
