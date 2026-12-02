#!/usr/bin/env bash
# Öffnet 22, 80 und 443 in der lokalen OCI-iptables, vor der REJECT-Regel.
# Die Security List in der Oracle-Konsole muss dieselben Ports zusätzlich erlauben.
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Bitte mit sudo ausführen."
  exit 1
fi

open_port() {
  local bin="$1"
  local port="$2"
  if ! "$bin" -C INPUT -p tcp --dport "$port" -j ACCEPT 2>/dev/null; then
    "$bin" -I INPUT 1 -p tcp --dport "$port" -j ACCEPT
  fi
}

for port in 22 80 443; do
  open_port iptables "$port"
  if command -v ip6tables >/dev/null 2>&1; then
    open_port ip6tables "$port"
  fi
done

if command -v netfilter-persistent >/dev/null 2>&1; then
  netfilter-persistent save
fi
echo "Lokale Firewall erlaubt TCP 22, 80 und 443."
