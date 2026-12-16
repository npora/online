#!/bin/sh
set -eu
cd "$(dirname "$0")"
case "${1:-node}" in
  node|go) export BACKEND="${1:-node}" ;;
  *) echo 'Usage: sh local.sh [node|go] [up|down]' >&2; exit 2 ;;
esac
export TEMPLATE_SQL="${TEMPLATE_SQL:-$PWD/../../admin-template/database/mysql}"
test -f "$TEMPLATE_SQL/01-schema.sql" || { echo 'Set TEMPLATE_SQL to an absolute template database/mysql directory.' >&2; exit 1; }
command -v docker >/dev/null || { echo 'Docker Compose v2 is required.' >&2; exit 1; }
umask 077
keys=".local-$BACKEND.env"
if [ ! -f "$keys" ]; then
  temp=$(mktemp .local-XXXXXX)
  for key in DB_PASSWORD PEPPER TOTP_KEY; do
    value=$(openssl rand -hex 32)
    printf '%s=%s\n' "$key" "$value" >> "$temp"
  done
  mv "$temp" "$keys"
fi
case "${2:-up}" in
  up) set -- up --build -d ;;
  down) set -- down ;;
  *) exit 2 ;;
esac
exec docker compose --env-file "$keys" -p "npora-example-$BACKEND" "$@"
