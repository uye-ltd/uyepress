#!/bin/sh
# Provision the uyepress tenant on first start of the local Postgres container, mirroring
# infra-postgres postgres/tenant.sql: database `uyepress` owned by `uyepress_owner` (migrations),
# runtime role `uyepress_app` limited to row access in tables the owner creates.
# The postgres image runs this once, when the data volume is empty.
set -eu

psql --set ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  --set owner_password="$UYEPRESS_OWNER_PASSWORD" \
  --set app_password="$UYEPRESS_APP_PASSWORD" <<'SQL'
CREATE ROLE uyepress_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'owner_password';
CREATE ROLE uyepress_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'app_password';
CREATE DATABASE uyepress OWNER uyepress_owner;
ALTER DATABASE uyepress CONNECTION LIMIT 20;
REVOKE ALL ON DATABASE uyepress FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE uyepress TO uyepress_app;

\connect uyepress
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO uyepress_app;
ALTER DEFAULT PRIVILEGES FOR ROLE uyepress_owner
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO uyepress_app;
ALTER DEFAULT PRIVILEGES FOR ROLE uyepress_owner
  GRANT USAGE, SELECT ON SEQUENCES TO uyepress_app;
ALTER DEFAULT PRIVILEGES FOR ROLE uyepress_owner
  GRANT EXECUTE ON FUNCTIONS TO uyepress_app;
SQL
