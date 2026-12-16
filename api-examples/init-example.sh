#!/bin/sh
set -eu
for migration in /docker-entrypoint-initdb.d/10-template/[0-9]*.sql /docker-entrypoint-initdb.d/20-runtime/[0-9]*.sql; do
  MYSQL_PWD="$MYSQL_PASSWORD" mysql -u "$MYSQL_USER" "$MYSQL_DATABASE" < "$migration"
done
