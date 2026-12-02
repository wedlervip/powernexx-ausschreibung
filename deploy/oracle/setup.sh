#!/usr/bin/env bash
# Oracle Cloud Free Tier (Ampere oder VM.Standard.E2.1.Micro), Ubuntu.
# In der Security-List und in iptables die Ports 80 und 443 öffnen, sonst bleibt Caddy von außen unsichtbar.
# Das Skript selbst ist dasselbe wie auf dem Hostinger-VPS.
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)"
exec bash "$DIR/hostinger/setup.sh"
